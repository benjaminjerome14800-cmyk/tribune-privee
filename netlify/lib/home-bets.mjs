/* Paris NBA offerts sur l'accueil (25/12/2026) : au plus un pari de match et un pari joueur par nuit, avec environ 75 % de chances
   d'après nos chiffres ET une vraie cote d'au moins 1,50 (règle HOME dans player-rungs.mjs). Aucun candidat : aucun pari, on n'arrange pas les chiffres.
   - Match : cote d'un bookmaker français (The Odds API).
   - Joueur : cote relevée chez des bookmakers américains (BALLDONTLIE, abonnement GOAT NBA) ; le pari affiche « cote mini 1,50 » à exiger en France. */
import { getStore } from "@netlify/blobs";
import { nbaCandidates } from "./nba.mjs";
import { playersDay } from "./nba-players.mjs";
import { playable, playerBet } from "./player-bets.mjs";
import { HOME, KEYS, LABEL } from "./player-rungs.mjs";
import { activeBet, frBook } from "./proposes.mjs";

const store = () => getStore({ name: "proposes", consistency: "strong" });
const fr = (x) => Number(x).toFixed(2).replace(".", ",");
const near = (a, b) => Math.abs(a.prob - HOME.prob) - Math.abs(b.prob - HOME.prob);
const RISK = "nous sommes plus confiants que le bookmaker, et c'est souvent lui qui a raison. Petite mise.";

/** Meilleur pari de match : `prob` est la moyenne de notre modèle et du marché, l'écart modèle-marché en est donc le double. */
export function homeMatch(cards, usedGames = new Set(), now = Date.now()) {
  const l = nbaCandidates(cards, frBook)
    .filter((x) => x.odd >= HOME.odd && x.prob >= HOME.min && x.prob <= HOME.max && 2 * (x.prob - x.market_pct) <= HOME.gap && !usedGames.has(x.fid) && Date.parse(x.kickoff) - now > 30 * 60e3)
    .sort((a, b) => near(a, b) || b.odd - a.odd)[0];
  if (!l) return null;
  const market = Math.round(l.market_pct), book = frBook(l.book);
  return { modelVersion: "jd-accueil-20261225", id: `${l.fid}:${l.key}`, ladder: false, legs: [{ ...l, market_pct: market, book, fair: Math.round(1e4 / l.prob) / 100, status: "pending" }],
    prob: l.prob, odd: l.odd, fair: l.odd, ev: Math.round(l.prob * l.odd) / 100, stake: 0.5, confiance: "chiffres",
    pourquoi: `Nos chiffres donnent ${l.prob} % de chances à ce pari, le marché ${market} %. La cote de ${fr(l.odd)} est relevée chez ${book}.`,
    analysis: `- ${l.match} : ${l.market}, cote ${fr(l.odd)} chez ${book}.\n- Nos chances estimées : ${l.prob} % (moyenne de notre projection et du marché). Marché seul : ${market} % (${l.nbooks} bookmaker${l.nbooks > 1 ? "s" : ""}, marge retirée).\n**Risque :** ${RISK}`,
    status: "pending", at: now };
}

/** Meilleur pari joueur. */
export function homePlayer(d, date, usDate, taken = new Set(), now = Date.now()) {
  if (!d?.players?.length || d.loading) return null;
  const games = Object.fromEntries((d.games || []).map((g) => [g.id, g])), cands = [];
  for (const p of d.players) {
    const g = games[p.game];
    if (taken.has(p.id) || !playable(p, g, now) || !/T\d/.test(String(g.date))) continue;
    for (const k of KEYS) { const st = p.stats[k]; if (st?.home && st.score >= 55) cands.push({ p, g, k, score: st.score, ...st.home }); }
  }
  const c = cands.sort((a, b) => near(a, b) || b.score - a.score)[0];
  if (!c) return null;
  const bet = playerBet(c, date, usDate, now), lab = LABEL[c.k];
  bet.modelVersion = "jd-accueil-20261225";
  bet.fair = bet.legs[0].fair = HOME.odd;
  bet.refOdd = c.odd;
  bet.pourquoi = `${c.p.name} a atteint ${c.n} ${lab} dans ${c.l10} de ses 10 derniers matchs (${c.l20} % sur 20 matchs, ${c.season} % sur la saison). Cote relevée aux États-Unis : ${fr(c.odd)}. Ne le joue que si ta cote atteint ${fr(HOME.odd)}.`;
  bet.analysis = `- ${c.p.name} (${c.p.team}) ${c.p.home ? "contre" : "à"} ${c.p.oppName} : ${String(c.avg10).replace(".", ",")} ${lab} de moyenne sur ses 10 derniers matchs, ${String(c.p.min).replace(".", ",")} minutes de jeu en moyenne.\n- « Au moins ${c.n} » atteint ${c.l10}/10 sur les 10 derniers matchs, ${c.l20} % sur 20, ${c.season} % sur la saison.\n- Nos chances estimées : ${c.prob} %. La cote relevée aux États-Unis (${fr(c.odd)}) correspond à ${Math.round(100 / c.odd)} %, marge comprise.\n**Risque :** ${RISK}`;
  return bet;
}

/** Ajoute les paris offerts qui manquent pour la nuit `date` (matchs du jour US `usDate`). Renvoie le nombre de paris ajoutés. */
export async function addHomeBets(date, usDate, cards, now = Date.now()) {
  const day = (await store().get(date, { type: "json" })) || { date, list: [] };
  const list = day.list.filter(activeBet), has = (player) => list.some((p) => p.offert && (p.legs[0].fam === "player") === player), out = [];
  if (!has(false)) out.push(homeMatch(cards, new Set(list.flatMap((p) => p.legs.map((l) => l.fid))), now));
  if (!has(true)) out.push(homePlayer(await playersDay(usDate).catch(() => null), date, usDate, new Set(list.map((p) => p.legs[0].pid)), now));
  const bets = out.filter(Boolean).map((p) => ({ ...p, offert: true }));
  if (!bets.length) return 0;
  day.list.push(...bets);
  await store().setJSON(date, day);
  return bets.length;
}
