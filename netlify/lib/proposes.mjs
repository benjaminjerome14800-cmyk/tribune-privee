import { getStore } from "@netlify/blobs";
import { meta, FINISHED } from "./football.mjs";
import { loadIndex, getDetails } from "./sync.mjs";
import { loadAtp } from "./bdl-atp.mjs";
import { candidates, tennisCandidates, wins } from "./picks.mjs";
import { analyse, aiEnabled } from "./ai.mjs";
import { matchAi } from "./tennis-ai.mjs";
import { statsStart } from "./core.mjs";

/* « Nos paris proposés » : les paris qui passent sur le papier, cherchés dans TOUS les marchés que nos modèles savent calculer,
   en évitant les petites cotes (au moins 1,50) :
   - Foot : résultat, double chance, buts, les deux marquent, équipe qui marque 2 buts ou plus, clean sheet, victoire par 2 buts ou plus,
     et buteurs (modèle joueur : buts et tirs par 90 min, temps de jeu, attaque de l'équipe, défense adverse).
   - Tennis : vainqueur, 1er set, au moins un set, score en sets, total de jeux, handicap jeux, tie-break,
     et nombre d'aces de chaque joueur (moyenne d'aces sur 12 mois rapportée à la durée attendue du match).
   Avec une cote bookmaker connue : seulement si la cote paie au moins nos chances. Sans cote connue : on affiche la cote juste,
   à jouer seulement si le bookmaker propose au moins cette cote. Au plus 8 par jour, 2 par match au plus. Réglés tout seuls. */

const store = () => getStore("proposes");
const MIN_ODD = 1.5, MAX_ODD = 4.5, MAX_DAY = 8;
const CAPS = { foot: 3, buteur: 2, tennis: 3, aces: 2 };
const MIN_PROB = { foot: 58, buteur: 33, tennis: 58, aces: 58 };
export async function getProposes(date) { return (await store().get(date, { type: "json" })) || { date, list: [] }; }

const SYS = `Tu es l'analyste de Jeu Décisif. Tu expliques pourquoi un pari est probable d'après les chiffres fournis (JSON), sans rien inventer.
Format : français, 70 à 120 mots, 3 puces "- " maximum avec les raisons chiffrées, puis une ligne "**Risque :** …" avec le principal point qui pourrait faire perdre le pari. Pas de promesse de gain, pas de montant.`;

const fmt = (x) => String(x).replace(".", ",");
const words = (n) => String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[\s.\-']+/).filter((w) => w.length > 1);
const sameName = (a, b) => { const A = words(a), B = words(b); return !!A.length && !!B.length && A[A.length - 1] === B[B.length - 1] && (A[0][0] === B[0][0] || A.length === 1 || B.length === 1); };

/* ---------- Foot ---------- */
function footCands(cards, w) {
  const out = [];
  for (const c of cards || []) {
    const f = c.fixture;
    if (f.status !== "NS" || !c.model || c.model.sample < 5) continue;
    const H = f.home.name, A = f.away.name, base = { fid: String(f.id), sport: "Foot", match: `${H} – ${A}`, league: f.leagueName, kickoff: f.date };
    // Marchés avec cote bookmaker (modèle et marché réunis)
    for (const x of candidates([c], w)) out.push({ ...base, fam: "foot", key: x.key, market: x.market, odd: x.odd, prob: x.prob, data: "modele+cote" });
    // Marchés calculés par le modèle (cote juste affichée)
    const e = c.model.extra || {};
    const extra = [["h2p", `${H} gagne par 2 buts ou plus`, e.victoire_domicile_par_2_buts_ou_plus], ["a2p", `${A} gagne par 2 buts ou plus`, e.victoire_exterieur_par_2_buts_ou_plus],
      ["csH", `${H} ne prend pas de but`, e.domicile_ne_prend_pas_de_but], ["csA", `${A} ne prend pas de but`, e.exterieur_ne_prend_pas_de_but],
      ["ho15", `${H} marque 2 buts ou plus`, e.domicile_marque_2_buts_ou_plus], ["ao15", `${A} marque 2 buts ou plus`, e.exterieur_marque_2_buts_ou_plus]];
    for (const [key, market, p] of extra) if (p != null) out.push({ ...base, fam: "foot", key, market, odd: null, prob: p, data: "modele" });
    // Buteurs
    for (const s of c.picks || []) {
      if (s.level === "faible") continue;
      out.push({ ...base, fam: "buteur", key: "sc:" + s.name, market: `${s.name} buteur (${s.team?.name || ""})`, odd: s.odd || null, prob: s.prob, player: s.name, reasons: s.reasons, data: s.odd ? "modele+cote" : "modele" });
    }
  }
  return out;
}

/* ---------- Tennis ---------- */
const nbTail = (lam, k, r = 6) => { // P(X ≥ k), loi binomiale négative (les aces varient plus qu'une loi de Poisson)
  const p = r / (r + lam); let cdf = 0, pk = Math.pow(p, r);
  for (let i = 0; i < k; i++) { cdf += pk; pk = pk * ((i + r) / (i + 1)) * (1 - p); }
  return 1 - cdf;
};
function tennisCands(rows, players, w) {
  const out = [], byId = Object.fromEntries((players || []).map((p) => [p.id, p]));
  const withOdds = Object.fromEntries(tennisCandidates(rows, w).map((x) => [`${x.fixtureId}:${x.key}`, x]));
  for (const m of rows || []) {
    const proj = m.model?.proj;
    if (m.st !== "scheduled" || !proj) continue;
    const a = m.n1, b = m.n2, base = { fid: "t" + m.id, sport: "Tennis", match: `${a} – ${b}`, league: `${m.t} · ${m.r}`, kickoff: null, p1: m.p1, p2: m.p2 };
    const add = (key, market, p, fam = "tennis", extra = {}) => { if (p > 0 && p < 1) out.push({ ...base, fam, key, market, prob: Math.round(p * 100), odd: null, data: "modele", ...extra }); };
    // Vainqueur : modèle + cote si connue
    for (const s of [1, 2]) {
      const x = withOdds[`t${m.id}:t${s}`];
      if (x) out.push({ ...base, fam: "tennis", key: "t" + s, market: x.market, odd: x.odd, prob: x.prob, data: "modele+cote" });
      else if (m.prob != null) add("t" + s, `Victoire ${s === 1 ? a : b}`, (s === 1 ? m.prob : 100 - m.prob) / 100);
    }
    add("fs1", `${a} gagne le 1er set`, proj.firstSet); add("fs2", `${b} gagne le 1er set`, 1 - proj.firstSet);
    const se = Object.entries(proj.setsExact || {}).map(([k, p]) => [k.split("-").map(Number), p]);
    add("set1", `${a} gagne au moins un set`, se.filter(([[x]]) => x >= 1).reduce((s, [, p]) => s + p, 0));
    add("set2", `${b} gagne au moins un set`, se.filter(([[, y]]) => y >= 1).reduce((s, [, p]) => s + p, 0));
    for (const [[x, y], p] of se) add(`ss:${x}-${y}`, `Score en sets : ${x > y ? a : b} ${Math.max(x, y)}-${Math.min(x, y)}`, p);
    add("tb:1", "Au moins un tie-break dans le match", proj.tiebreakExact); add("tb:0", "Aucun tie-break dans le match", 1 - proj.tiebreakExact);
    const gd = Object.entries(proj.gamesDist || {}).map(([g, p]) => [Number(g), p]);
    const lines = m.bestOf === 5 ? [33.5, 35.5, 37.5, 39.5, 41.5] : [19.5, 20.5, 21.5, 22.5, 23.5, 24.5];
    for (const l of lines) { const o = gd.filter(([g]) => g > l).reduce((s, [, p]) => s + p, 0); add(`go:${l}`, `Plus de ${fmt(l)} jeux`, o); add(`gu:${l}`, `Moins de ${fmt(l)} jeux`, 1 - o); }
    const dd = Object.entries(proj.diffDist || {}).map(([d, p]) => [Number(d), p]);
    for (const h of [2.5, 3.5, 4.5, 5.5]) {
      add(`h1:-${h}`, `Handicap jeux ${a} −${fmt(h)}`, dd.filter(([d]) => d > h).reduce((s, [, p]) => s + p, 0));
      add(`h2:-${h}`, `Handicap jeux ${b} −${fmt(h)}`, dd.filter(([d]) => -d > h).reduce((s, [, p]) => s + p, 0));
      add(`h1:+${h}`, `Handicap jeux ${a} +${fmt(h)}`, dd.filter(([d]) => d > -h).reduce((s, [, p]) => s + p, 0));
      add(`h2:+${h}`, `Handicap jeux ${b} +${fmt(h)}`, dd.filter(([d]) => -d > -h).reduce((s, [, p]) => s + p, 0));
    }
    // Aces : moyenne par match (12 mois) × durée attendue du match (environ 23 jeux en 2 sets gagnants)
    const ref = m.bestOf === 5 ? 36 : 23;
    for (const [s, pid, name] of [[1, m.p1, a], [2, m.p2, b]]) {
      const sv = byId[pid]?.serve;
      if (!sv?.acesPerMatch || sv.matches < 8) continue;
      const lam = sv.acesPerMatch * (proj.expectedGames || ref) / ref * (m.bestOf === 5 ? 1 : 1);
      for (const k of [3, 4, 5, 6, 7, 8, 9, 10, 12, 14]) add(`ace${s}:${k}`, `${name} : ${k} aces ou plus`, Math.min(0.85, nbTail(lam, k)), "aces", { info: `${fmt(sv.acesPerMatch)} aces par match en moyenne (${sv.matches} matchs)` });
    }
  }
  return out;
}

/** Choisit et publie les paris du jour, puis rédige leurs analyses. */
export async function generateProposes(date, cards, atpRows, w = 0.5, slimCard = null, budgetMs = 8000, players = []) {
  const t0 = Date.now();
  const day = await getProposes(date);
  let added = 0;
  // Anciens paris « 72 % » (petites cotes) encore en attente : retirés au profit des nouveaux marchés
  const before = day.list.length;
  day.list = day.list.filter((p) => p.fam || p.status !== "pending");
  if (day.list.length !== before) added++;
  if (day.list.length < MAX_DAY) {
    const okTime = (k) => !k || !/T\d{2}:/.test(String(k)) || new Date(k).getTime() - Date.now() > 10 * 60e3;
    const all = [...footCands(cards, w), ...tennisCands(atpRows, players, w)].map((x) => ({ ...x, fair: Math.round((100 / x.prob) * 100) / 100 }))
      .filter((x) => okTime(x.kickoff) && x.prob >= MIN_PROB[x.fam])
      .filter((x) => { const o = x.odd || x.fair; return o >= MIN_ODD && o <= MAX_ODD; })
      .filter((x) => !x.odd || (x.prob / 100) * x.odd >= 1.0) // cote connue : elle doit payer au moins nos chances
      .sort((a, b) => b.prob - a.prob || (b.odd ? (b.prob / 100) * b.odd : 1) - (a.odd ? (a.prob / 100) * a.odd : 1));
    const perFam = {}, perFix = {};
    for (const p of day.list) { perFam[p.fam] = (perFam[p.fam] || 0) + 1; perFix[p.fid] = (perFix[p.fid] || 0) + 1; }
    const taken = new Set(day.list.map((p) => `${p.fid}:${p.fam}`));
    for (const x of all) {
      if (day.list.length >= MAX_DAY) break;
      if ((perFam[x.fam] || 0) >= CAPS[x.fam] || (perFix[x.fid] || 0) >= 2 || taken.has(`${x.fid}:${x.fam}`)) continue;
      taken.add(`${x.fid}:${x.fam}`); perFam[x.fam] = (perFam[x.fam] || 0) + 1; perFix[x.fid] = (perFix[x.fid] || 0) + 1;
      day.list.push({ ...x, value: x.odd ? (x.prob / 100) * x.odd >= 1.03 : false, status: "pending", at: Date.now(), analysis: null });
      added++;
    }
  }
  if (aiEnabled()) {
    for (const p of day.list) {
      if (p.analysis || p.status !== "pending" || Date.now() - t0 > budgetMs) continue;
      try {
        let data;
        if (p.sport === "Tennis") {
          const a = p.p1 ? await matchAi(p.p1, p.p2) : null;
          const m = (atpRows || []).find((r) => "t" + r.id === p.fid);
          data = { analyse_du_match_deja_redigee: a?.text?.slice(0, 3500) || null, projection: m?.model?.proj ? { jeux_attendus: m.model.proj.expectedGames, tie_break_pct: m.model.proj.tiebreak, points_au_service_pct: { [m.n1]: m.model.proj.pointA, [m.n2]: m.model.proj.pointB } } : null, aces: p.info || undefined };
        } else {
          const card = (cards || []).find((c) => String(c.fixture.id) === p.fid);
          if (!card || !slimCard) continue;
          data = { ...slimCard(card), buteur: p.reasons ? { joueur: p.player, raisons: p.reasons } : undefined };
        }
        const { text } = await analyse(null, 0, `Pari : ${p.match} — ${p.market}. Nos chances : ${p.prob} %${p.odd ? `, cote ${p.odd}` : `, cote juste ${p.fair}`}.\n\nDonnées (JSON) :\n${JSON.stringify(data).slice(0, 9000)}`, "standard", SYS);
        p.analysis = text; added++;
      } catch { break; }
    }
  }
  if (added) await store().setJSON(date, day);
  return day.list.length;
}

/* ---------- Règlement ---------- */
function settleTennis(p, m, stats) {
  if (m.st === "R") return { status: "void" };
  const sets = m.sets || [], A = sets.reduce((s, x) => s + x[0], 0), B = sets.reduce((s, x) => s + x[1], 0);
  const sa = sets.filter((x) => x[0] > x[1]).length, sb = sets.filter((x) => x[1] > x[0]).length;
  const k = p.key, num = (s) => Number(s.split(":")[1]);
  let won = null;
  if (k === "t1" || k === "t2") won = (k === "t1") === (m.w === "a");
  else if (k === "fs1" || k === "fs2") won = sets[0] ? (k === "fs1") === (sets[0][0] > sets[0][1]) : null;
  else if (k === "set1") won = sa >= 1; else if (k === "set2") won = sb >= 1;
  else if (k.startsWith("ss:")) { const [x, y] = k.slice(3).split("-").map(Number); won = sa === x && sb === y; }
  else if (k === "tb:1" || k === "tb:0") { const tb = sets.some((x) => (x[0] === 7 && x[1] === 6) || (x[0] === 6 && x[1] === 7)); won = k === "tb:1" ? tb : !tb; }
  else if (k.startsWith("go:")) won = A + B > num(k); else if (k.startsWith("gu:")) won = A + B < num(k);
  else if (k.startsWith("h1:")) won = A - B + num(k) > 0; else if (k.startsWith("h2:")) won = B - A + num(k) > 0;
  else if (k.startsWith("ace")) {
    const side = k[3], need = num(k), pid = side === "1" ? m.a : m.b;
    const ace = stats?.[pid]?.ace;
    if (ace == null) return null; // statistiques du match pas encore reçues
    won = ace >= need;
  }
  return won == null ? null : { status: won ? "won" : "lost", result: m.score || sets.map((s) => s.join("-")).join(" ") };
}
async function settleFoot(p, f) {
  const gh = f.gh, ga = f.ga;
  const extra = { h2p: gh - ga >= 2, a2p: ga - gh >= 2, csH: ga === 0, csA: gh === 0, ho15: gh >= 2, ao15: ga >= 2 };
  if (p.key in extra) return extra[p.key];
  if (p.key.startsWith("sc:")) {
    const d = await getDetails(f.id).catch(() => null);
    if (!d) return null;
    const goals = (d.events || []).filter((e) => e.type === "Goal" && !/own/i.test(e.detail || "") && !/missed/i.test(e.detail || "")).map((e) => e.player);
    const names = goals.length ? goals : (d.scorers || []).map((s) => s.player);
    if (!d.events?.length && !d.scorers) return null;
    return names.some((n) => sameName(n, p.player));
  }
  return wins(p.key, gh, ga);
}

export async function settleProposes(dates) {
  const idx = await loadIndex();
  let atp = null, changed = false;
  for (const date of dates) {
    const day = await getProposes(date);
    let dirty = false;
    const old = date < new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10);
    for (const p of day.list) {
      if (p.status !== "pending") continue;
      if (p.fid.startsWith("t")) {
        atp ||= await loadAtp();
        const id = p.fid.slice(1), m = atp.matches?.[id];
        if (m?.st === "W") { p.status = "void"; dirty = true; continue; }
        if (!m || !(m.st === "F" || m.st === "R") || !m.w) continue;
        const r = settleTennis(p, m, atp.stats?.[id]);
        if (!r) { if (old) { p.status = "void"; dirty = true; } continue; }
        Object.assign(p, r); dirty = true;
        continue;
      }
      let f = idx.fixtures[p.fid];
      if (!f || !FINISHED.has(f.status)) f = ((await meta().get(`day:${date}`, { type: "json" }))?.fixtures || []).find((x) => String(x.id) === p.fid) || f;
      if (f && ["PST", "CANC", "ABD"].includes(f.status)) { p.status = "void"; dirty = true; continue; }
      if (!f || !FINISHED.has(f.status) || f.gh == null) continue;
      const w = await settleFoot(p, f);
      if (w == null) { if (old) { p.status = "void"; dirty = true; } continue; }
      p.status = w ? "won" : "lost"; p.result = `${f.gh}-${f.ga}`; dirty = true;
    }
    if (dirty) { await store().setJSON(date, day); changed = true; }
  }
  if (changed) await refreshProposesSummary();
}

export async function refreshProposesSummary() {
  const { blobs } = await store().list();
  let n = 0, w = 0, no = 0, profit = 0, fairProfit = 0;
  const hist = [];
  for (const { key } of blobs) {
    if (key === "summary" || key < statsStart()) continue;
    const day = await store().get(key, { type: "json" });
    for (const p of day?.list || []) {
      if (p.status !== "won" && p.status !== "lost") continue;
      n++; if (p.status === "won") w++;
      const o = p.odd || p.fair; // sans cote connue : rendement calculé à la cote juste (minimum à obtenir chez le bookmaker)
      fairProfit += p.status === "won" ? o - 1 : -1;
      if (p.odd) { no++; profit += p.status === "won" ? p.odd - 1 : -1; }
      hist.push({ date: key, match: p.match, market: p.market, odd: p.odd, fair: p.fair, prob: p.prob, status: p.status, result: p.result || "" });
    }
  }
  hist.sort((a, b) => b.date.localeCompare(a.date));
  await store().setJSON("summary", { t: Date.now(), since: statsStart(), paris: n, gagnes: w, reussite: n ? Math.round((w / n) * 100) : 0, roi: n ? Math.round((fairProfit / n) * 1000) / 10 : 0, roi_cotes_reelles: no ? Math.round((profit / no) * 1000) / 10 : null, avec_cote: no, derniers: hist.slice(0, 30) });
}
export async function proposesSummary() { return (await store().get("summary", { type: "json" })) || null; }
