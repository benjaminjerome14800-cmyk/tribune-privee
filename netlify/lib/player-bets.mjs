/* Paris joueurs NBA (points, rebonds, passes, 3 points et combinaisons), publiés sur les seuls chiffres.
   Règle (18/12/2026) : un palier « au moins N » que les bookmakers proposent vraiment (paliers ronds : 10, 15, 20… points,
   2, 4, 6… rebonds ou passes, 1, 2, 3… paniers à 3 points) et dont la cote juste vaut au moins 1,50 (PLAYER_ODD_MIN) :
   nos chances prudentes entre 58 % (PLAYER_PROB_MIN) et 66 %, avec au moins 60 % de réussite sur 10 matchs, 20 matchs et la saison.
   Vrai temps de jeu, pas de blessure signalée, pas de match la veille. Pas de cote française récupérable automatiquement
   pour ces marchés : on affiche une « cote mini » (≥ 1,50) à exiger chez Winamax, Betclic, Unibet… */
import { getStore } from "@netlify/blobs";
import { playersDay, STATS } from "./nba-players.mjs";
import { addDays } from "./dates.mjs";

const proposes = () => getStore({ name: "proposes", consistency: "strong" });
const players = () => getStore({ name: "nba-players", consistency: "strong" });
export const PLAYER_MAX = Number(process.env.PLAYER_BETS_MAX || 4);
export const PLAYER_ODD_MIN = Number(process.env.PLAYER_ODD_MIN || 1.5);
const PROB_MIN = Number(process.env.PLAYER_PROB_MIN || 58);
const PROB_MAX = Math.floor(100 / PLAYER_ODD_MIN); // 66 % pour une cote mini de 1,50
const KEYS = ["pts", "reb", "ast", "fg3m", "pr", "pa", "ra"];
const LABEL = { pts: "points", reb: "rebonds", ast: "passes décisives", fg3m: "paniers à 3 points", pr: "points + rebonds", pa: "points + passes", ra: "rebonds + passes" };
// Paliers « X+ » proposés par les bookmakers français (Winamax, Betclic, Unibet…)
const RUNGS = {
  pts: [10, 15, 20, 25, 30, 35, 40, 45, 50], reb: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20], ast: [2, 4, 6, 8, 10, 12, 14, 16],
  fg3m: [1, 2, 3, 4, 5, 6, 7, 8], pr: [15, 20, 25, 30, 35, 40, 45, 50, 55, 60], pa: [15, 20, 25, 30, 35, 40, 45, 50, 55, 60], ra: [10, 15, 20, 25, 30],
};
export const fairOdd = (prob) => Math.ceil((100 / prob) * 100) / 100;
const share = (logs, f, n) => (logs.length ? logs.filter((g) => f(g) >= n).length / logs.length : 0);

/** Palier « au moins N » d'un joueur pour une stat : le plus sûr des paliers proposés par les bookmakers dont la cote juste atteint
    PLAYER_ODD_MIN (1,50), ou null. */
export function bestRung(logs, key) {
  const f = STATS[key][1], L10 = logs.slice(0, 10), L20 = logs.slice(0, 20);
  if (L10.length < 10 || logs.length < 15) return null;
  for (const n of RUNGS[key] || []) {
    const a = share(L10, f, n), b = share(L20, f, n), c = share(logs, f, n);
    // Estimation prudente : moyenne pondérée des réussites, moins 5 points pour l'aléa
    const prob = Math.min(88, Math.round((0.4 * a + 0.3 * b + 0.3 * c) * 100) - 5);
    if (prob > PROB_MAX || fairOdd(prob) < PLAYER_ODD_MIN) continue; // trop sûr : la cote ne paie pas 1,50
    if (prob < PROB_MIN || a < 0.6 || b < 0.6 || c < 0.6) return null; // palier suivant trop risqué
    return { n, prob, l10: Math.round(a * 10), l20: Math.round(b * 100), season: Math.round(c * 100), avg10: Math.round((L10.reduce((s, g) => s + f(g), 0) / 10) * 10) / 10 };
  }
  return null;
}

/** Choisit les paris joueurs de la nuit (stats du jour US `usDate`) et les range à la date `date` (date de Paris du match). */
export async function addPlayerBets(date, usDate, now = Date.now()) {
  const day = (await proposes().get(date, { type: "json" })) || { date, list: [] };
  const already = day.list.filter((p) => p.legs?.[0]?.fam === "player");
  if (already.length >= PLAYER_MAX) return 0;
  const d = await playersDay(usDate).catch(() => null);
  if (!d?.players?.length || d.loading) return 0;
  const games = Object.fromEntries((d.games || []).map((g) => [g.id, g]));
  const cands = [];
  for (const p of d.players) {
    const g = games[p.game];
    if (!g || (/T\d/.test(String(g.date)) ? Date.parse(g.date) - now < 30 * 60e3 : /final|qtr|half/i.test(String(g.status)))) continue; // match pas encore commencé (au moins 30 min avant)
    if (p.injury || (p.min || 0) < 26 || p.b2b) continue;
    let best = null;
    for (const k of KEYS) {
      const r = bestRung(p.logs.map((x) => ({ ...x })), k);
      if (!r || (p.stats[k]?.score ?? 0) < 55) continue;
      if (!best || r.prob > best.prob || (r.prob === best.prob && r.n > best.n)) best = { ...r, k };
    }
    if (best) cands.push({ p, g, ...best });
  }
  cands.sort((a, b) => b.prob - a.prob || b.n / (b.avg10 || 1) - a.n / (a.avg10 || 1));
  const perGame = {}, out = [];
  for (const x of already) perGame[x.legs[0].game] = (perGame[x.legs[0].game] || 0) + 1;
  for (const c of cands) {
    if (already.length + out.length >= PLAYER_MAX) break;
    const id = `pp:${c.p.id}:${c.k}:${c.n}:${date}`;
    if (day.list.some((x) => x.legs?.[0]?.pid === c.p.id) || (perGame[c.g.id] || 0) >= 1) continue;
    if (fairOdd(c.prob) < PLAYER_ODD_MIN) continue;
    perGame[c.g.id] = (perGame[c.g.id] || 0) + 1;
    const fair = fairOdd(c.prob), lab = LABEL[c.k];
    const match = `${c.g.homeName} – ${c.g.awayName}`, opp = c.p.home ? `contre ${c.p.oppName}` : `à ${c.p.oppName}`;
    const market = `${c.p.name} : au moins ${c.n} ${lab}`;
    out.push({ modelVersion: "jd-joueurs-20261218", id, ladder: false,
      legs: [{ key: `pp:${c.k}:${c.n}`, market, prob: c.prob, fair, fid: `pp-${c.g.id}-${c.p.id}`, mk: `joueur:${c.p.id}`, sport: "NBA", fam: "player", league: "NBA · pari joueur", match, kickoff: c.g.date, pid: c.p.id, game: c.g.id, stat: c.k, need: c.n, gd: String(c.g.date).slice(0, 10), status: "pending" }],
      prob: c.prob, odd: null, fair, ev: 1, stake: 0.5, confiance: "chiffres",
      pourquoi: `${c.p.name} a atteint ${c.n} ${lab} dans ${c.l10} de ses 10 derniers matchs (${c.l20} % sur 20 matchs, ${c.season} % sur la saison). Ne le joue que si ta cote atteint la cote mini (${fair.toFixed(2)}).`,
      analysis: `- ${c.p.name} (${c.p.team}) ${opp} : ${c.avg10} ${lab} de moyenne sur ses 10 derniers matchs, ${c.p.min} minutes de jeu en moyenne.\n- Palier « au moins ${c.n} » atteint ${c.l10}/10 sur les 10 derniers matchs, ${c.l20} % sur 20, ${c.season} % sur la saison.\n- Pas de blessure signalée, pas de match la veille, défense adverse pas défavorable sur ce poste.\n- Nos chances estimées (prudentes) : ${c.prob} %, soit une cote mini de ${fair.toFixed(2)}.\n**Risque :** pari publié sur les chiffres, sans cote française relevée automatiquement. Un temps de jeu réduit (écart au score, gêne de dernière minute) suffit à le faire perdre. Petite mise.`,
      status: "pending", at: now });
  }
  if (!out.length) return 0;
  day.list.push(...out);
  await proposes().setJSON(date, day);
  return out.length;
}

/** Règlement d'un pari joueur depuis les feuilles de match stockées. */
export async function settlePlayer(l, today) {
  const agg = await players().get("agg", { type: "json" });
  const log = agg?.players?.[l.pid]?.logs?.find((x) => x.d === l.gd && (!x.g || !l.game || x.g === l.game));
  if (log) return (log.min || 0) > 0 ? { status: STATS[l.stat][1](log) >= l.need ? "won" : "lost", result: String(STATS[l.stat][1](log)) } : { status: "void" };
  return l.gd < addDays(today, -2) ? { status: "void" } : null; // n'a pas joué
}
