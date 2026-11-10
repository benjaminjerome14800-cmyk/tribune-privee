import { getStore } from "@netlify/blobs";
import { meta, FINISHED } from "./football.mjs";
import { loadIndex, getDetails } from "./sync.mjs";
import { loadAtp } from "./bdl-atp.mjs";
import { candidates, tennisCandidates, wins } from "./picks.mjs";
import { analyse, aiEnabled } from "./ai.mjs";
import { matchAi, pickPlayer } from "./tennis-ai.mjs";
import { statsStart } from "./core.mjs";

/* « Nos paris proposés » : des paris qui passent sur le papier, en simple ou en combiné de 2 ou 3 sélections.
   - Sélections cherchées dans tous les marchés calculés : foot (résultat, double chance, buts, les deux marquent, clean sheet, victoire large,
     équipe qui marque 2 buts, buteurs) et tennis (vainqueur, 1er set, au moins un set, score en sets, jeux, handicap, tie-break, aces).
   - Simples : au moins 70 % de chances ; combinés : chaque sélection à 75 % au moins, un match différent par sélection, au moins 50 % au total.
   - Avant publication, l'IA reçoit TOUTES les données de chaque match et vérifie chaque sélection ; elle ne publie que si elle est très confiante.
   - Au plus 6 par jour ; réglés tout seuls, sélection par sélection. */

const store = () => getStore("proposes");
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
    for (const x of candidates([c], w)) out.push({ ...base, fam: "foot", key: x.key, market: x.market, odd: x.odd, prob: x.prob, book: c.odds?.bookmaker || null, data: "modele+cote" });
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
    // Uniquement les matchs programmés aujourd'hui (heure de Paris) ; sans horaire connu, on garde le match
    if (m.day && m.day !== new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date())) continue;
    const a = m.n1, b = m.n2, base = { fid: "t" + m.id, sport: "Tennis", match: `${a} – ${b}`, league: `${m.t} · ${m.r}`, kickoff: m.d || null, p1: m.p1, p2: m.p2 };
    const add = (key, market, p, fam = "tennis", extra = {}) => { if (p > 0 && p < 1) out.push({ ...base, fam, key, market, prob: Math.round(p * 100), odd: null, data: "modele", ...extra }); };
    // Vainqueur : modèle + cote si connue
    for (const s of [1, 2]) {
      const x = withOdds[`t${m.id}:t${s}`];
      if (x) out.push({ ...base, fam: "tennis", key: "t" + s, market: x.market, odd: x.odd, prob: x.prob, book: (s === 1 ? m.odds?.best1?.book : m.odds?.best2?.book) || m.odds?.book || null, data: "modele+cote" });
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
    // Cotes françaises des jeux et handicaps (si disponibles) : on remplace la cote juste par la vraie cote
    const tot = m.odds?.totals?.list || [], spr = m.odds?.spreads?.list || [];
    for (const x of out) {
      if (x.fid !== base.fid || x.odd) continue;
      const k = x.key, n = Number(k.split(":")[1]);
      let o = null;
      if (k.startsWith("go:")) o = tot.find((t) => /over/i.test(t.side) && t.line === n);
      else if (k.startsWith("gu:")) o = tot.find((t) => /under/i.test(t.side) && t.line === n);
      else if (k.startsWith("h1:")) o = spr.find((t) => t.who === 1 && t.line === n);
      else if (k.startsWith("h2:")) o = spr.find((t) => t.who === 2 && t.line === n);
      if (o?.odd) { x.odd = o.odd; x.book = m.odds.totals?.book || m.odds.spreads?.book || m.odds.book; x.data = "modele+cote"; }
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

const VERIFY = `Tu es l'analyste en chef de Jeu Décisif. On te soumet un pari (simple ou combiné de 2 ou 3 sélections) et toutes les données statistiques de chaque match.
Vérifie chaque sélection une par une : les chiffres la soutiennent-ils nettement ? Cherche activement ce qui pourrait la faire perdre : forme récente, échantillon trop petit, absences, styles de jeu, fatigue, confrontations, données manquantes ou contradictoires.
Refuse si les données CONTREDISENT une sélection (forme, niveau, échantillon trop petit, données manquantes sur le point clé) : un seul point faible net suffit à refuser. En revanche, le simple aléa normal du sport n'est pas une raison de refuser : tous les paris en ont. Juge si, sur le papier, la sélection a nettement plus de chances de passer que d'échouer. N'invente aucune donnée.
Réponds UNIQUEMENT avec un objet JSON : {"verdict":"publier" ou "refuser","confiance":"élevée" ou "moyenne" ou "faible","analyse":"en français, 100 à 180 mots : une puce '- ' par sélection avec les chiffres décisifs, puis une ligne '**Risque :** …'","pourquoi":"2 ou 3 phrases simples, sans jargon, qui disent pourquoi ça doit passer (comme un parieur expert l'expliquerait à un ami)","raison_refus":"une phrase si refus"}
Pour une ÉCHELLE (plusieurs paliers sur le même joueur ou le même match, chacun étant un pari séparé avec une mise décroissante) : juge UNIQUEMENT le premier palier ; les paliers suivants sont volontairement risqués (mise faible) et ne sont pas une raison de refuser.`;

/* Licences françaises (ANJ) : on n'affiche que ces bookmakers */
const FR_BOOKS = /betclic|winamax|unibet|pmu|parions|zebet|bwin|pokerstars|genybet|netbet|feelingbet|vbet|olybet|barri/i;
export const frBook = (b) => (b && FR_BOOKS.test(b) ? b : null);
/* Mise conseillée (% de la bankroll) selon nos chances */
const stakeFor = (prob) => (prob >= 80 ? 1.5 : prob >= 70 ? 1 : prob >= 60 ? 0.75 : 0.5);
const LADDER_STAKES = [1, 0.4, 0.2];

const MAX_PUB = 6, LEG_MIN = 75, SINGLE_MIN = 70;
const sig = (legs) => legs.map((l) => `${l.fid}:${l.key}`).sort().join("+");
const r2 = (x) => Math.round(x * 100) / 100;

/** Construit les propositions (simples et combinés), les fait vérifier par l'IA avec toutes les données, et ne publie que celles validées. */
export async function generateProposes(date, cards, atpRows, w = 0.5, slimCard = null, budgetMs = 8000, players = []) {
  const t0 = Date.now(), left = () => budgetMs - (Date.now() - t0);
  const day = await getProposes(date);
  let dirty = false;
  const before = day.list.length;
  day.list = day.list.filter((p) => p.legs || p.status !== "pending"); // anciens formats encore en attente : retirés
  if (day.list.length !== before) dirty = true;
  day.rejected ||= [];
  const published = day.list.filter((p) => p.legs);
  if (published.length >= MAX_PUB || !aiEnabled()) { if (dirty) await store().setJSON(date, day); return day.list.length; }
  const okTime = (k) => !k || !/T\d{2}:/.test(String(k)) || new Date(k).getTime() - Date.now() > 20 * 60e3;
  const raw = [...footCands(cards, w), ...tennisCands(atpRows, players, w)].map((x) => ({ ...x, fair: r2(100 / x.prob) })).filter((x) => okTime(x.kickoff));
  const legs = raw
    .filter((x) => okTime(x.kickoff) && x.prob >= SINGLE_MIN && (!x.odd || (x.prob / 100) * x.odd >= 0.97) && (x.odd || x.fair) >= 1.08)
    .sort((a, b) => b.prob - a.prob);
  // Une seule sélection par match dans un même pari ; les plus sûres d'abord
  const bestPerFix = [];
  const seenFix = new Set();
  for (const l of legs) if (l.prob >= LEG_MIN && !seenFix.has(l.fid)) { seenFix.add(l.fid); bestPerFix.push(l); }
  const pool = bestPerFix.slice(0, 14);
  const make = (ls) => ({ legs: ls, prob: ls.reduce((s, l) => s * (l.prob / 100), 1), odd: ls.every((l) => l.odd) ? ls.reduce((s, l) => s * l.odd, 1) : null, fair: ls.reduce((s, l) => s * (l.odd || l.fair), 1) });
  const props = [];
  for (const l of legs) if ((l.odd || l.fair) >= 1.35) props.push(make([l]));
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    props.push(make([pool[i], pool[j]]));
    for (let k = j + 1; k < pool.length; k++) props.push(make([pool[i], pool[j], pool[k]]));
  }
  // Échelles : aces d'un joueur, ou total de jeux d'un match — 1er palier sûr, puis paliers plus risqués à petite mise
  const groups = {};
  for (const x of raw) {
    const g = x.key.startsWith("ace") ? `${x.fid}:${x.key.slice(0, 4)}` : x.key.startsWith("go:") ? `${x.fid}:go` : null;
    if (g) (groups[g] ||= []).push(x);
  }
  // Échelles désactivées : leurs paliers 2 et 3 sont risqués par construction, ce qui contredit « sûr sur le papier » (LADDERS=1 pour les réactiver)
  if (process.env.LADDERS === "1") for (const list of Object.values(groups)) {
    const by = list.sort((a, b) => Number(a.key.split(":")[1]) - Number(b.key.split(":")[1]));
    const r1 = [...by].reverse().find((x) => x.prob >= 72);
    if (!r1) continue;
    const n1 = Number(r1.key.split(":")[1]);
    const r2_ = [...by].reverse().find((x) => x.prob >= 42 && Number(x.key.split(":")[1]) > n1);
    if (!r2_) continue;
    const r3 = [...by].reverse().find((x) => x.prob >= 20 && Number(x.key.split(":")[1]) > Number(r2_.key.split(":")[1]));
    const rungs = [r1, r2_, r3].filter(Boolean);
    props.push({ ladder: true, legs: rungs, prob: r1.prob / 100, odd: null, fair: r1.fair });
  }
  const usedLeg = new Set(published.flatMap((p) => p.legs.map((l) => `${l.fid}:${l.key}`)));
  const fixCount = {};
  for (const p of published) for (const l of p.legs) fixCount[l.fid] = (fixCount[l.fid] || 0) + 1;
  const queue = props
    .filter((p) => p.ladder || (p.prob >= 0.5 && p.fair >= 1.35 && p.fair <= 3.5))
    .filter((p) => !p.ladder || day.list.filter((x) => x.ladder).length < 2)
    .filter((p) => !day.rejected.includes(sig(p.legs)) && !p.legs.some((l) => usedLeg.has(`${l.fid}:${l.key}`) || (fixCount[l.fid] || 0) >= 2))
    .sort((a, b) => b.prob - a.prob || b.fair - a.fair);
  const byId = Object.fromEntries((players || []).map((p) => [p.id, p]));
  let tries = 0;
  for (const p of queue) {
    if (left() < 6000 || tries >= 3 || day.list.filter((x) => x.legs).length >= MAX_PUB) break;
    if (p.legs.some((l) => usedLeg.has(`${l.fid}:${l.key}`))) continue;
    tries++;
    const data = [];
    for (const l of p.legs) data.push(await legData(l, cards, atpRows, byId, slimCard));
    let v = null;
    try {
      const { text } = await analyse(null, 0, `Pari proposé (${p.ladder ? "ÉCHELLE : chaque palier est un pari séparé, mises " + LADDER_STAKES.slice(0, p.legs.length).join(" % / ") + " %" : p.legs.length > 1 ? "combiné" : "simple"}) — chances estimées par nos modèles : ${Math.round(p.prob * 100)} %, cote ${r2(p.odd || p.fair)}${p.odd ? "" : " (cote juste)"}.\nSélections :\n${p.legs.map((l, i) => `${i + 1}. ${l.match} — ${l.market} (nos chances ${l.prob} %)`).join("\n")}\n\nDonnées complètes (JSON) :\n${JSON.stringify(data).slice(0, 15000)}`, "standard", VERIFY);
      const a = text.indexOf("{"), b = text.lastIndexOf("}");
      v = JSON.parse(text.slice(a, b + 1));
    } catch { break; } // budget IA atteint ou réponse illisible : on réessaie au prochain passage
    dirty = true;
    if (v?.verdict === "publier" && v.confiance !== "faible" && v.analyse) {
      day.list.push({ id: sig(p.legs), ladder: !!p.ladder, legs: p.legs.map(({ reasons, ...l }, i) => ({ ...l, book: frBook(l.book), stake: p.ladder ? LADDER_STAKES[i] : undefined, status: "pending" })), prob: Math.round(p.prob * 100), odd: p.odd ? r2(p.odd) : null, fair: r2(p.fair), stake: p.ladder ? null : stakeFor(Math.round(p.prob * 100)), confiance: v.confiance, pourquoi: v.pourquoi || null, analysis: v.analyse, status: "pending", at: Date.now() });
      for (const l of p.legs) { usedLeg.add(`${l.fid}:${l.key}`); fixCount[l.fid] = (fixCount[l.fid] || 0) + 1; }
    } else { day.rejected.push(sig(p.legs)); (day.why ||= []).unshift({ pari: p.legs.map((l) => `${l.match} : ${l.market} (${l.prob} %)`).join(" + "), verdict: v?.verdict, confiance: v?.confiance, raison: v?.raison_refus || null }); day.why = day.why.slice(0, 15); }
  }
  day.rejected = day.rejected.slice(-300);
  if (dirty) await store().setJSON(date, day);
  return day.list.filter((x) => x.legs).length;
}

async function legData(l, cards, atpRows, byId, slimCard) {
  if (l.sport === "Tennis") {
    const m = (atpRows || []).find((r) => "t" + r.id === l.fid);
    const a = l.p1 ? await matchAi(l.p1, l.p2).catch(() => null) : null;
    const pa = byId[l.p1], pb = byId[l.p2];
    return {
      selection: l.market, nos_chances_pct: l.prob, tournoi: m ? `${m.t} · ${m.r} · ${m.s}` : null,
      projection: m?.model ? { victoire_pct: { [m.n1]: m.prob, [m.n2]: m.prob != null ? 100 - m.prob : null }, elo_pct: m.model.elo, point_par_point_pct: m.model.point, jeux_attendus: m.model.proj?.expectedGames, tie_break_pct: m.model.proj?.tiebreak, points_au_service_pct: { [m.n1]: m.model.proj?.pointA, [m.n2]: m.model.proj?.pointB } } : null,
      fatigue: m?.fatigue || null, cotes: m?.odds ? { [m.n1]: m.odds.o1, [m.n2]: m.odds.o2 } : null, aces: l.info || undefined,
      joueurs: [pa, pb].filter(Boolean).map((p) => pickPlayer(p, m?.s)),
      analyse_du_match: a?.text?.slice(0, 2000) || null,
    };
  }
  const card = (cards || []).find((c) => String(c.fixture.id) === l.fid);
  return { selection: l.market, nos_chances_pct: l.prob, cote: l.odd || null, match: card && slimCard ? slimCard(card) : null, buteur: l.reasons ? { joueur: l.player, raisons: l.reasons } : undefined };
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

async function settleLeg(l, date, idx, getAtp, old) {
  if (l.fid.startsWith("t")) {
    const atp = await getAtp();
    const id = l.fid.slice(1), m = atp.matches?.[id];
    if (m?.st === "W") return { status: "void" };
    if (!m || !(m.st === "F" || m.st === "R") || !m.w) return null;
    return settleTennis(l, m, atp.stats?.[id]) || (old ? { status: "void" } : null);
  }
  let f = idx.fixtures[l.fid];
  if (!f || !FINISHED.has(f.status)) f = ((await meta().get(`day:${date}`, { type: "json" }))?.fixtures || []).find((x) => String(x.id) === l.fid) || f;
  if (f && ["PST", "CANC", "ABD"].includes(f.status)) return { status: "void" };
  if (!f || !FINISHED.has(f.status) || f.gh == null) return null;
  const w = await settleFoot(l, f);
  if (w == null) return old ? { status: "void" } : null;
  return { status: w ? "won" : "lost", result: `${f.gh}-${f.ga}` };
}

export async function settleProposes(dates) {
  const idx = await loadIndex();
  let atp = null, changed = false;
  const getAtp = async () => (atp ||= await loadAtp());
  for (const date of dates) {
    const day = await getProposes(date);
    let dirty = false;
    const old = date < new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10);
    for (const p of day.list) {
      if (p.status !== "pending" || !p.legs) continue;
      for (const l of p.legs) {
        if (l.status !== "pending") continue;
        const r = await settleLeg(l, date, idx, getAtp, old);
        if (r) { Object.assign(l, r); dirty = true; }
      }
      const st = p.legs.map((l) => l.status);
      if (p.ladder) { if (!st.includes("pending")) p.status = st.includes("won") ? "won" : st.every((x) => x === "void") ? "void" : "lost"; }
      else if (st.includes("lost")) p.status = "lost";
      else if (st.every((x) => x === "void")) p.status = "void";
      else if (st.every((x) => x === "won" || x === "void")) {
        p.status = "won";
        const live = p.legs.filter((l) => l.status === "won");
        if (p.odd) p.odd = r2(live.reduce((s, l) => s * (l.odd || l.fair), 1));
        p.fair = r2(live.reduce((s, l) => s * (l.odd || l.fair), 1));
      }
      if (p.status !== "pending") dirty = true;
    }
    if (dirty) { await store().setJSON(date, day); changed = true; }
  }
  if (changed) await refreshProposesSummary();
}

export async function refreshProposesSummary() {
  const { blobs } = await store().list();
  // Chaque pari compte avec sa mise conseillée (% de bankroll) ; les paliers d'une échelle comptent comme des paris séparés.
  let n = 0, w = 0, staked = 0, profit = 0;
  const hist = [];
  for (const { key } of blobs) {
    if (key === "summary" || key < statsStart()) continue;
    const day = await store().get(key, { type: "json" });
    for (const p of day?.list || []) {
      if (!p.legs) continue;
      const bets = p.ladder ? p.legs.map((l) => ({ st: l.status, odd: l.odd || l.fair, stake: l.stake || 0.5, label: l.market, match: l.match })) : [{ st: p.status, odd: p.odd || p.fair, stake: p.stake || 1, label: p.legs.map((l) => l.market).join(" + "), match: p.legs.map((l) => l.match).join(" + ") }];
      for (const b of bets) {
        if (b.st !== "won" && b.st !== "lost") continue;
        n++; staked += b.stake;
        if (b.st === "won") { w++; profit += b.stake * (b.odd - 1); } else profit -= b.stake;
        hist.push({ date: key, match: b.match, market: b.label, odd: b.odd, stake: b.stake, status: b.st });
      }
    }
  }
  hist.sort((a, b) => b.date.localeCompare(a.date));
  await store().setJSON("summary", { t: Date.now(), since: statsStart(), paris: n, gagnes: w, reussite: n ? Math.round((w / n) * 100) : 0, roi: staked ? Math.round((profit / staked) * 1000) / 10 : 0, bankroll: Math.round(profit * 100) / 100, derniers: hist.slice(0, 30) });
}
export async function proposesSummary() { return (await store().get("summary", { type: "json" })) || null; }
