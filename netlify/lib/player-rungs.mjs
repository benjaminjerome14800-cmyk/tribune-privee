/* Paliers « au moins N » des paris joueurs NBA : seulement ceux que proposent les bookmakers et dont la cote juste atteint 1,50.
   Utilisé par les paris joueurs (player-bets.mjs) et par la page Joueurs NBA (nba-players.mjs). */
const F = { pts: (g) => g.pts, reb: (g) => g.reb, ast: (g) => g.ast, fg3m: (g) => g.fg3m, pr: (g) => g.pts + g.reb, pa: (g) => g.pts + g.ast, ra: (g) => g.reb + g.ast, stl: (g) => g.stl, blk: (g) => g.blk };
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

/** Chances prudentes d'atteindre « au moins n » : moyenne pondérée des réussites (10 matchs, 20 matchs, saison), moins 5 points pour l'aléa. */
function chances(logs, f, n) {
  const a = share(logs.slice(0, 10), f, n), b = share(logs.slice(0, 20), f, n), c = share(logs, f, n);
  return { a, b, c, low: Math.min(a, b, c), prob: Math.min(88, Math.round((0.4 * a + 0.3 * b + 0.3 * c) * 100) - 5) };
}
const enough = (logs) => logs.length >= 15;
const rung = (logs, f, n, x) => ({ n, prob: x.prob, l10: Math.round(x.a * 10), l20: Math.round(x.b * 100), season: Math.round(x.c * 100), avg10: Math.round((logs.slice(0, 10).reduce((s, g) => s + f(g), 0) / 10) * 10) / 10 });

/** Palier « au moins N » d'un joueur pour une stat : le plus sûr des paliers proposés par les bookmakers dont la cote juste atteint
    PLAYER_ODD_MIN (1,50), ou null. */
export function bestRung(logs, key) {
  const f = F[key];
  if (!enough(logs)) return null;
  for (const n of RUNGS[key] || []) {
    const x = chances(logs, f, n);
    if (x.prob > PROB_MAX || fairOdd(x.prob) < PLAYER_ODD_MIN) continue; // trop sûr : la cote ne paie pas 1,50
    if (x.prob < PROB_MIN || x.low < 0.6) return null; // palier suivant trop risqué
    return rung(logs, f, n, x);
  }
  return null;
}

/* Paris offerts sur l'accueil (25/12/2026) : environ 75 % de chances d'après nos chiffres (72 à 80 %) ET une vraie cote relevée d'au moins 1,50.
   À 75 %, une cote de 1,50 suppose que le bookmaker est moins confiant que nous. Au-delà de 25 points d'écart entre
   nos chances et celles de la cote, le chiffre est jugé suspect (même garde-fou que pour le tennis) et le pari est écarté. */
export const HOME = { prob: 75, min: 72, max: 80, odd: 1.5, gap: 25 };
/** `offers` : { n: cote réelle la plus basse relevée pour « au moins n » }. */
export function homeRung(logs, key, offers) {
  const f = F[key];
  if (!offers || !RUNGS[key] || !enough(logs)) return null;
  const ok = Object.entries(offers).map(([n, odd]) => ({ n: Number(n), odd, x: chances(logs, f, Number(n)) }))
    .filter(({ odd, x }) => odd >= HOME.odd && x.prob >= HOME.min && x.prob <= HOME.max && x.low >= 0.7 && x.prob - 100 / odd <= HOME.gap)
    .sort((p, q) => Math.abs(p.x.prob - HOME.prob) - Math.abs(q.x.prob - HOME.prob) || q.odd - p.odd);
  return ok.length ? { ...rung(logs, f, ok[0].n, ok[0].x), odd: ok[0].odd } : null;
}

/* Page Joueurs NBA (25/12/2026) : une ligne à cote mini de 1,50 à 2,00 (50 à 66 % de chances prudentes), pour toutes les stats.
   D'abord les paliers ronds des bookmakers ; si aucun ne tombe dans la fourchette, la ligne « plus de N,5 » la plus sûre qui y tombe. */
const PAGE_ODD_MAX = 2;
const PAGE_RUNGS = { ...RUNGS, stl: [1, 2, 3, 4], blk: [1, 2, 3, 4, 5] };
/** Ligne conseillée : { n, prob, fair, line } ou null (`line` : ligne « plus de N,5 » au lieu d'un palier rond). */
export function rungPick(logs, key) {
  const f = F[key];
  if (!f || !enough(logs)) return null;
  const first = (ns, line) => {
    for (const n of ns) {
      const x = chances(logs, f, n), fair = fairOdd(x.prob);
      if (x.prob > 0 && fair >= PLAYER_ODD_MIN && fair <= PAGE_ODD_MAX && x.low >= 0.5) return { n, prob: x.prob, fair, line };
    }
    return null;
  };
  const max = Math.max(...logs.map((g) => f(g) || 0));
  return first(PAGE_RUNGS[key], false) || first(Array.from({ length: max }, (_, i) => i + 1), true);
}
