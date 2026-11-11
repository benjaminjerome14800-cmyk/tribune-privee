import { getStore } from "@netlify/blobs";
import { api, canSpend, compact, leagueIds, marketLeagueIds, meta, parisDate, FINISHED, LIVE, isPaid } from "./football.mjs";
import { loadIndex } from "./sync.mjs";
import { fdEnabled, fdIndex } from "./fd.mjs";
import { scorerPicks, findSeasonTeam } from "./scorers.mjs";
import { getOdds, matchModel, valueSpots } from "./odds.mjs";
import { modelWeight } from "./calibration.mjs";
import { aiEnabled, analyse } from "./ai.mjs";
import { getAvailability, availabilityImpact } from "./availability.mjs";
import { getTeamPlayers } from "./sync.mjs";
import { squad } from "./stats.mjs";

/* Rapport du jour : cotes, probabilités du modèle, écarts de cotes, buteurs, tennis, puis analyses rédigées par l'IA. */

const rstore = () => getStore("report");
const normLast = (n) => String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[\s.]+/).filter((w) => w.length > 2).pop() || "";

export async function seasonIdx() {
  // Formule payante : l'index API-Football est complet (championnats + coupes d'Europe) ; football-data ne couvre pas les coupes
  if (await isPaid()) { const i = await loadIndex(); if (Object.keys(i.fixtures).length) return i; }
  if (fdEnabled()) { try { const fi = await fdIndex([...new Set([...leagueIds(), 94, 88, 40])]); if (Object.keys(fi.fixtures).length) return { ...fi, source: "fd" }; } catch {} }
  return loadIndex();
}

export async function todayFixtures(date, allowFetch) {
  const m = meta();
  let hit = await m.get(`day:${date}`, { type: "json" });
  const sig = [...leagueIds(), ...marketLeagueIds()].sort().join(",");
  if ((!hit || hit.t + 3 * 3600e3 < Date.now() || hit.lg !== sig) && allowFetch && (await canSpend("live"))) {
    try {
      const res = await api(`/fixtures?date=${date}&timezone=Europe/Paris`);
      const ids = leagueIds(), mk = marketLeagueIds();
      hit = { t: Date.now(), lg: sig, fixtures: res.filter((x) => ids.has(x.league?.id) || mk.has(x.league?.id)).map(compact) };
      await m.setJSON(`day:${date}`, hit);
    } catch {}
  }
  return (hit?.fixtures || []).sort((a, b) => a.ts - b.ts);
}

const words = (n) => String(n || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[\s.\-]+/).filter(Boolean);
/** Même joueur : nom de famille identique et même initiale de prénom ("K. Mbappé" = "Kylian Mbappé"). */
function sameName(a, b) {
  const A = words(a), B = words(b);
  if (!A.length || !B.length) return false;
  if (A.join(" ") === B.join(" ")) return true;
  if (normLast(a) !== normLast(b)) return false;
  return A[0][0] === B[0][0];
}

/** xG moyens d'une équipe (pondérés vers les matchs récents), à partir des matchs détaillés. */
async function teamXg(teamId) {
  const d = await getStore("xg").get(String(teamId), { type: "json" }).catch(() => null);
  if (!d?.m?.length) return null;
  const now = Date.now() / 1000;
  let w = 0, f = 0, a = 0;
  for (const x of d.m) { const k = Math.pow(0.5, Math.max(0, now - x.ts) / 86400 / 90); w += k; f += k * x.xgf; a += k * x.xga; }
  return { xgf: f / w, xga: a / w, n: d.m.length };
}
function restDays(idx, team, ts) {
  if (!team) return null;
  let last = 0;
  for (const f of Object.values(idx.fixtures)) if ((f.home.id === team.id || f.away.id === team.id) && f.ts < ts - 3600 && FINISHED.has(f.status) && f.ts > last) last = f.ts;
  return last ? Math.round((ts - last) / 86400) : null;
}

/** Fiches de match du jour. maxOddsFetch : nombre de cotes à aller chercher (0 = cache seulement). */
export async function buildCards(date, { maxOddsFetch = 0 } = {}) {
  const fixtures = await todayFixtures(date, maxOddsFetch > 0);
  const season = await seasonIdx();
  const w = await modelWeight().catch(() => 0.5);
  const cards = [];
  let fetched = 0, avFetched = 0;
  for (const f of fixtures) {
    const sh = season.source === "fd" ? findSeasonTeam(f.home, season, f.league) : f.home;
    const sa = season.source === "fd" ? findSeasonTeam(f.away, season, f.league) : f.away;
    // Absences et compositions (formule payante) : jusqu'à 4 relevés par passage
    let avail = null;
    if (f.status === "NS" && (maxOddsFetch > 0 ? avFetched < 4 : true)) {
      const av = maxOddsFetch > 0 ? await getAvailability(f).catch(() => null) : null;
      if (maxOddsFetch > 0) avFetched++;
      const cached = av || (await meta().get("av:" + f.id, { type: "json" }));
      if (cached) {
        const [hp, ap] = await Promise.all([getTeamPlayers(f.home.id), getTeamPlayers(f.away.id)]);
        avail = { home: availabilityImpact(cached, f.home.id, squad(hp)), away: availabilityImpact(cached, f.away.id, squad(ap)) };
      }
    }
    // xG de la saison (formule payante, matchs détaillés) et jours de repos depuis le dernier match
    const [xh, xa] = await Promise.all([teamXg(f.home.id), teamXg(f.away.id)]);
    const xg = xh && xa ? { home: xh, away: xa } : null;
    const restH = restDays(season, sh, f.ts), restA = restDays(season, sa, f.ts);
    const adj = { home: avail ? avail.home.factor : 1, away: avail ? avail.away.factor : 1 };
    // Fatigue (estimation) : 3 jours de repos ou moins face à un adversaire reposé (5 jours ou plus) → −4 % de buts attendus
    if (restH != null && restA != null) { if (restH <= 3 && restA >= 5) adj.home *= 0.96; if (restA <= 3 && restH >= 5) adj.away *= 0.96; }
    const model = matchModel(season, sh, sa, f.league, adj, xg);
    if (model) model.rest = { domicile: restH, exterieur: restA };
    const canFetch = f.status === "NS" && fetched < maxOddsFetch;
    const odds = await getOdds(f.id, canFetch);
    if (canFetch) fetched++;
    const values = valueSpots(model, odds, { home: f.home.name, away: f.away.name }, w);
    let picks = [];
    if (!FINISHED.has(f.status)) {
      const [r] = await scorerPicks([f], season, avail ? { [f.id]: avail } : {});
      picks = (r?.picks || []).slice(0, 4).map((p) => {
        const o = odds?.scorers?.find((x) => sameName(x.name, p.name));
        const edge = o ? Math.round(((p.prob / 100) * o.odd - 1) * 100) : null;
        return { ...p, odd: o?.odd || null, edge, value: edge != null && edge >= 10 && edge <= 40 && p.level === "solide" && o.odd <= 4.5 };
      });
    }
    cards.push({ fixture: f, model, odds: odds ? { ...odds, scorers: undefined } : null, values, picks, avail: avail && { home: { absents: avail.home.absent, remplacants: avail.home.benched, effet_attaque: avail.home.factor }, away: { absents: avail.away.absent, remplacants: avail.away.benched, effet_attaque: avail.away.factor }, compos_connues: avail.home.lineupKnown && avail.away.lineupKnown } });
  }
  return cards;
}

/* ----- Tennis : chances de chaque joueur sur les matchs du jour (si les matchs sont disponibles) ----- */
export function tennisPicks(t) {
  if (!t?.matchesTier || !t.today?.length) return [];
  const byId = Object.fromEntries((t.players || []).map((p) => [p.id, p]));
  return t.today.filter((m) => m.st === "scheduled" || m.st === "in_progress" || m.live).slice(0, 12).map((m) => {
    const a = byId[m.p1], b = byId[m.p2];
    const surfPct = (p) => { const s = p?.surf?.[m.s]; return s && s.w + s.l >= 3 ? s.pct : p?.winPct ?? 50; };
    const sa = surfPct(a), sb = surfPct(b);
    const ra = a?.rank || 300, rb = b?.rank || 300;
    const pRank = Math.pow(rb, 0.85) / (Math.pow(ra, 0.85) + Math.pow(rb, 0.85));
    const pSurf = (sa + 5) / (sa + sb + 10);
    const p = m.prob ?? Math.round((0.55 * pRank + 0.45 * pSurf) * 100);
    const why = (x, s, r) => [x?.rank ? `n° ${x.rank} mondial` : "hors classement disponible", x?.surf?.[m.s] ? `${s} % de victoires sur ${m.s === "Clay" ? "terre battue" : m.s === "Grass" ? "gazon" : "dur"} (${x.surf[m.s].w}-${x.surf[m.s].l})` : `${x?.winPct ?? "–"} % de victoires cette saison`, x?.form ? `forme récente ${x.form.slice(-5)}` : null, x?.elo ? `Elo ${x.eloS?.[m.s] && x.nS?.[m.s] >= 3 ? x.eloS[m.s] + " sur cette surface" : x.elo}` : null, x?.tb?.w + x?.tb?.l ? `tie-breaks ${x.tb.w}-${x.tb.l}` : null].filter(Boolean);
    return { match: m, p1: { name: m.n1, prob: p, reasons: why(a, sa, ra) }, p2: { name: m.n2, prob: 100 - p, reasons: why(b, sb, rb) } };
  });
}

/* ----- Rédaction par l'IA ----- */
export const slim = (c) => ({
  match: `${c.fixture.home.name} – ${c.fixture.away.name}`, competition: c.fixture.leagueName, heure: c.fixture.date,
  probabilites_modele_pct: c.model && { domicile: c.model.home, nul: c.model.draw, exterieur: c.model.away, plus_2_5: c.model.over25, les_deux_marquent: c.model.bttsYes, buts_attendus: `${c.model.xgHome} - ${c.model.xgAway}`, matchs_min_echantillon: c.model.sample },
  cotes: c.odds && { bookmaker: c.odds.bookmaker, domicile: c.odds.home, nul: c.odds.draw, exterieur: c.odds.away, plus_2_5: c.odds.over25, moins_2_5: c.odds.under25, btts_oui: c.odds.bttsYes },
  ecarts_de_cote: c.values.map((v) => ({ pari: v.market, cote: v.odd, proba_modele_pct: v.prob, proba_implicite_cote_pct: v.implied, ecart_pct: v.edge })),
  absences_et_compos: c.avail ? { [c.fixture.home.name]: c.avail.home, [c.fixture.away.name]: c.avail.away, compos_officielles_connues: c.avail.compos_connues } : "non disponible",
  methode: "modèle de buts Poisson corrigé (Dixon-Coles), saison pondérée vers les matchs récents, buts attendus (xG) quand disponibles, ajusté des absences et du repos quand ils sont connus",
  marches_derives_pct: c.model && { plus_1_5: c.model.over15, plus_3_5: c.model.over35, double_chance_1N: c.model.dc1X, double_chance_N2: c.model.dcX2, ...c.model.extra },
  repos_jours: c.model?.rest, xg_utilises: c.model?.xgUsed,
  buteurs_modele: c.picks.map((p) => ({ joueur: p.name, equipe: p.team.name, proba_pct: p.prob, fiabilite: p.level, cote: p.odd, raisons: p.reasons })),
});

export async function aiMatch(date, card) {
  const key = `am2:${date}:${card.fixture.id}`;
  const hit = await rstore().get(key, { type: "json" });
  if (hit) return hit.text;
  const r = await analyse(null, 0, `Rédige l'analyse d'expert de ce match pour la page du jour : lecture des probabilités du modèle et comparaison au marché, buts attendus et scores les plus probables, absences et compositions si connues, repos, tendance de buts (marchés dérivés), buteurs qui ont des chances ce soir et pourquoi (avec leurs chiffres), et les values seulement si elles sont vraiment intéressantes (sinon dis qu'il n'y a pas de value sur ce match), en rappelant qu'une value n'est pas une certitude.\n\nDonnées (JSON) :\n${JSON.stringify(slim(card))}`, "standard");
  await rstore().setJSON(key, { t: Date.now(), text: r.text });
  return r.text;
}

export async function aiSummary(date, cards, tennis, ready = 0) {
  const content = `Rédige le rapport du jour en 4 parties avec ces titres en gras : **Les buteurs de ce soir** (les 3 à 5 joueurs aux meilleures chances et pourquoi), **Les matchs à buts**, **Les values du jour** (seulement celles de la liste ecarts_de_cote, déjà filtrées : écart net sur une issue plausible ; s'il n'y en a pas, dis clairement qu'il n'y a rien d'intéressant aujourd'hui plutôt que d'en chercher), **Tennis** (qui a l'avantage et pourquoi ; si la liste est vide, dis que les matchs de tennis du jour ne sont pas disponibles).\n\nDonnées (JSON) :\n${JSON.stringify({ matchs: cards.filter((c) => c.fixture.status === "NS" && (c.model || c.odds)).sort((a, b) => (b.values?.length || 0) - (a.values?.length || 0)).slice(0, 8).map(slim).map((m) => ({ ...m, buteurs_modele: m.buteurs_modele.slice(0, 3).map((b) => ({ ...b, raisons: b.raisons.slice(0, 3) })) })), tennis: tennis.map((t) => ({ match: `${t.p1.name} – ${t.p2.name}`, tournoi: t.match.t, surface: t.match.s, [t.p1.name]: { chances_pct: t.p1.prob, raisons: t.p1.reasons }, [t.p2.name]: { chances_pct: t.p2.prob, raisons: t.p2.reasons } })) })}`;
  const r = await analyse(null, 0, content.slice(0, 16000), "premium");
  await rstore().setJSON(`sum:${date}`, { t: Date.now(), text: r.text, ready });
  return r.text;
}

export const getMatchAi = async (date, id) => (await rstore().get(`am2:${date}:${id}`, { type: "json" }))?.text || null;
export const getSummary = async (date) => rstore().get(`sum:${date}`, { type: "json" });
export { aiEnabled };
