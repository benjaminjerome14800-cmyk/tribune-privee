/* Paliers « au moins N » des paris joueurs NBA : seulement ceux que proposent les bookmakers et dont la cote juste atteint 1,50.
   Utilisé par les paris joueurs (player-bets.mjs) et par la page Joueurs NBA (nba-players.mjs). */
const F = { pts: (g) => g.pts, reb: (g) => g.reb, ast: (g) => g.ast, fg3m: (g) => g.fg3m, pr: (g) => g.pts + g.reb, pa: (g) => g.pts + g.ast, ra: (g) => g.reb + g.ast };
const share = (logs, f, n) => (logs.length ? logs.filter((g) => (f(g) || 0) >= n).length / logs.length : 0);
export const PLAYER_ODD_MIN = Number(process.env.PLAYER_ODD_MIN || 1.5);
const PROB_MIN = Number(process.env.PLAYER_PROB_MIN || 58);
const PROB_MAX = Math.floor(100 / PLAYER_ODD_MIN); // 66 % pour une cote mini de 1,50
export const KEYS = ["pts", "reb", "ast", "fg3m", "pr", "pa", "ra"];
export const LABEL = { pts: "points", reb: "rebonds", ast: "passes décisives", fg3m: "paniers à 3 points", pr: "points + rebonds", pa: "points + passes", ra: "rebonds + passes" };
// Paliers « X+ » proposés par les bookmakers français (Winamax, Betclic, Unibet…)
const RUNGS = {
  pts: [10, 15, 20, 25, 30, 35, 40, 45, 50], reb: [2, 4, 6, 8, 10, 12, 14, 16, 18, 20], ast: [2, 4, 6, 8, 10, 12, 14, 16],
  fg3m: [1, 2, 3, 4, 5, 6, 7, 8], pr: [15, 20, 25, 30, 35, 40, 45, 50, 55, 60], pa: [15, 20, 25, 30, 35, 40, 45, 50, 55, 60], ra: [10, 15, 20, 25, 30],
};
export const fairOdd = (prob) => Math.ceil((100 / prob) * 100) / 100;

/** Palier « au moins N » d'un joueur pour une stat : le plus sûr des paliers proposés par les bookmakers dont la cote juste atteint
    PLAYER_ODD_MIN (1,50), ou null. */
export function bestRung(logs, key) {
  const f = F[key], L10 = logs.slice(0, 10), L20 = logs.slice(0, 20);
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

/** Palier conseillé pour la page Joueurs NBA : { n, prob, fair } ou null. */
export const rungPick = (logs, key) => { const r = F[key] ? bestRung(logs, key) : null; return r ? { n: r.n, prob: r.prob, fair: fairOdd(r.prob) } : null; };
