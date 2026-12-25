/* Paris joueurs NBA (points, rebonds, passes, 3 points et combinaisons), publiés sur les seuls chiffres.
   Règle (18/12/2026) : un palier « au moins N » que les bookmakers proposent vraiment (paliers ronds : 10, 15, 20… points,
   2, 4, 6… rebonds ou passes, 1, 2, 3… paniers à 3 points) et dont la cote juste vaut au moins 1,50 (PLAYER_ODD_MIN) :
   nos chances prudentes entre 58 % (PLAYER_PROB_MIN) et 66 %, avec au moins 60 % de réussite sur 10 matchs, 20 matchs et la saison.
   Vrai temps de jeu, pas de blessure signalée, pas de match la veille. Pas de cote française récupérable automatiquement
   pour ces marchés : on affiche une « cote mini » (≥ 1,50) à exiger chez Winamax, Betclic, Unibet… */
import { getStore } from "@netlify/blobs";
import { playersDay, STATS } from "./nba-players.mjs";
import { bestRung, fairOdd, PLAYER_ODD_MIN, KEYS, LABEL } from "./player-rungs.mjs";
export { bestRung, fairOdd, PLAYER_ODD_MIN };
import { addDays } from "./dates.mjs";

const proposes = () => getStore({ name: "proposes", consistency: "strong" });
const players = () => getStore({ name: "nba-players", consistency: "strong" });
export const PLAYER_MAX = Number(process.env.PLAYER_BETS_MAX || 4);

/** Match pas encore commencé (au moins 30 min avant), joueur disponible, reposé et avec un vrai temps de jeu. */
export const playable = (p, g, now) => !!g && !(/T\d/.test(String(g.date)) ? Date.parse(g.date) - now < 30 * 60e3 : /final|qtr|half/i.test(String(g.status)))
  && !p.injury && (p.min || 0) >= 26 && !p.b2b;

/** Pari joueur prêt à publier. */
export function playerBet(c, date, usDate, now) {
  const fair = fairOdd(c.prob), lab = LABEL[c.k];
  const match = `${c.g.homeName} – ${c.g.awayName}`, opp = c.p.home ? `contre ${c.p.oppName}` : `à ${c.p.oppName}`;
  const market = `${c.p.name} : au moins ${c.n} ${lab}`;
  return { modelVersion: "jd-joueurs-20261218", id: `pp:${c.p.id}:${c.k}:${c.n}:${date}`, ladder: false,
    legs: [{ key: `pp:${c.k}:${c.n}`, market, prob: c.prob, fair, fid: `pp-${c.g.id}-${c.p.id}`, mk: `joueur:${c.p.id}`, sport: "NBA", fam: "player", league: "NBA · pari joueur", match, kickoff: c.g.date, pid: c.p.id, game: c.g.id, stat: c.k, need: c.n, gd: usDate, status: "pending" }],
    prob: c.prob, odd: null, fair, ev: 1, stake: 0.5, confiance: "chiffres",
    pourquoi: `${c.p.name} a atteint ${c.n} ${lab} dans ${c.l10} de ses 10 derniers matchs (${c.l20} % sur 20 matchs, ${c.season} % sur la saison). Ne le joue que si ta cote atteint la cote mini (${fair.toFixed(2)}).`,
    analysis: `- ${c.p.name} (${c.p.team}) ${opp} : ${c.avg10} ${lab} de moyenne sur ses 10 derniers matchs, ${c.p.min} minutes de jeu en moyenne.\n- Palier « au moins ${c.n} » atteint ${c.l10}/10 sur les 10 derniers matchs, ${c.l20} % sur 20, ${c.season} % sur la saison.\n- Pas de blessure signalée, pas de match la veille, défense adverse pas défavorable sur ce poste.\n- Nos chances estimées (prudentes) : ${c.prob} %, soit une cote mini de ${fair.toFixed(2)}.\n**Risque :** pari publié sur les chiffres, sans cote française relevée automatiquement. Un temps de jeu réduit (écart au score, gêne de dernière minute) suffit à le faire perdre. Petite mise.`,
    status: "pending", at: now };
}

/** Choisit les paris joueurs de la nuit (stats du jour US `usDate`) et les range à la date `date` (date de Paris du match). */
export async function addPlayerBets(date, usDate, now = Date.now()) {
  const day = (await proposes().get(date, { type: "json" })) || { date, list: [] };
  const already = day.list.filter((p) => p.legs?.[0]?.fam === "player" && !p.offert); // les paris offerts sur l'accueil s'ajoutent à ceux des membres
  if (already.length >= PLAYER_MAX) return 0;
  const d = await playersDay(usDate).catch(() => null);
  if (!d?.players?.length || d.loading) return 0;
  const games = Object.fromEntries((d.games || []).map((g) => [g.id, g]));
  const cands = [];
  for (const p of d.players) {
    const g = games[p.game];
    if (!playable(p, g, now)) continue;
    let best = null;
    for (const k of KEYS) {
      if ((p.stats[k]?.score ?? 0) < 55) continue;
      const r = bestRung(p.logs, k);
      if (r && (!best || r.prob > best.prob || (r.prob === best.prob && r.n > best.n))) best = { ...r, k };
    }
    if (best) cands.push({ p, g, ...best });
  }
  cands.sort((a, b) => b.prob - a.prob || b.n / (b.avg10 || 1) - a.n / (a.avg10 || 1));
  const perGame = {}, out = [];
  for (const x of already) perGame[x.legs[0].game] = (perGame[x.legs[0].game] || 0) + 1;
  const taken = (c) => day.list.some((x) => x.legs?.[0]?.pid === c.p.id);
  for (const c of cands) {
    if (already.length + out.length >= PLAYER_MAX) break;
    if (taken(c) || (perGame[c.g.id] || 0) >= 1) continue;
    if (fairOdd(c.prob) < PLAYER_ODD_MIN) continue;
    perGame[c.g.id] = (perGame[c.g.id] || 0) + 1;
    out.push(playerBet(c, date, usDate, now));
  }
  if (!out.length) return 0;
  day.list.push(...out);
  await proposes().setJSON(date, day);
  return out.length;
}

const usDay = (t) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/New_York" }).format(new Date(t));
/** Règlement d'un pari joueur depuis les feuilles de match stockées. */
export async function settlePlayer(l, today) {
  // Jour US du match (les anciens paris ont gardé la date UTC, un jour trop tard pour les matchs du soir)
  const day = /T\d/.test(String(l.kickoff)) ? usDay(l.kickoff) : l.gd;
  const agg = await players().get("agg", { type: "json" });
  if (!agg?.players || !(agg.done >= day)) return null; // journée pas encore terminée ou pas encore chargée
  const log = agg.players?.[l.pid]?.logs?.find((x) => (x.g && l.game ? x.g === l.game : x.d === day));
  if (log) return (log.min || 0) > 0 ? { status: STATS[l.stat][1](log) >= l.need ? "won" : "lost", result: String(STATS[l.stat][1](log)) } : { status: "void" };
  return day < addDays(today, -2) ? { status: "void" } : null; // n'a pas joué
}
