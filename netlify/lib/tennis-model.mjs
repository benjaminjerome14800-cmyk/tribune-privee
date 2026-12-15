import { buildTour, eloProb } from "./espn-tennis.mjs";
import { loadAtp, syncAtp, roundIndex } from "./bdl-atp.mjs";
import { cachedOdds, findOdds } from "./tennis-odds.mjs";
import { readLive } from "./bdl-atp.mjs";

/* Moteur d'analyse ATP.
   1. Classement Elo général et par surface, recalculé match par match sur deux saisons.
   2. Modèle « point par point » : à partir des points gagnés au service et au retour de chaque joueur
      (sur la surface, matchs récents pondérés, corrigés du niveau des adversaires affrontés),
      on calcule la probabilité de gagner un point sur son service face à CET adversaire (méthode Barnett-Clarke),
      puis exactement : jeu, tie-break, set, match, score en sets, nombre total de jeux, probabilité d'un tie-break.
   3. Probabilité finale = moitié Elo, moitié modèle point par point (Elo seul si pas assez de stats),
      avec une petite correction de fatigue (temps passé sur le court dans le tournoi en cours).
   4. Comparaison aux cotes (marge retirée) pour repérer les values. */

const HALF_LIFE_DAYS = 240, K = 4;
const GS = /australian open|roland|french open|wimbledon|us open/i;
const pct = (v) => (v == null ? null : v > 1 ? v / 100 : v);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r1 = (v) => Math.round(v * 10) / 10;

/* ----- Probabilités exactes jeu / tie-break / set / match ----- */
export function holdProb(p) {
  const q = 1 - p;
  return Math.pow(p, 4) * (1 + 4 * q + 10 * q * q) + 20 * Math.pow(p, 3) * Math.pow(q, 3) * (p * p) / (1 - 2 * p * q);
}
/** Tie-break : pa = A gagne un point sur son service, pb = B gagne un point sur son service. A sert le 1er point. */
export function tiebreakProb(pa, pb) {
  const memo = new Map();
  const serverA = (n) => (n === 0 ? true : Math.floor((n - 1) / 2) % 2 === 1);
  const deuce = (pa * (1 - pb)) / (pa * (1 - pb) + (1 - pa) * pb);
  const f = (i, j) => {
    if (i === 7 && j <= 5) return 1;
    if (j === 7 && i <= 5) return 0;
    if (i === 6 && j === 6) return deuce;
    const k = i * 10 + j;
    if (memo.has(k)) return memo.get(k);
    const p = serverA(i + j) ? pa : 1 - pb;
    const v = p * f(i + 1, j) + (1 - p) * f(i, j + 1);
    memo.set(k, v);
    return v;
  };
  return f(0, 0);
}
/** Distribution des scores d'un set (programmation dynamique, sans approximation). aFirst : A sert le premier jeu. */
function setDist(pa, pb, aFirst) {
  const ha = holdProb(pa), hb = holdProb(pb);
  const tbA = aFirst ? tiebreakProb(pa, pb) : 1 - tiebreakProb(pb, pa);
  const P = Array.from({ length: 8 }, () => new Float64Array(8));
  P[0][0] = 1;
  const out = [];
  for (let n = 0; n <= 12; n++) {
    for (let i = 0; i <= Math.min(n, 7); i++) {
      const j = n - i; if (j < 0 || j > 7) continue;
      const pr = P[i][j]; if (!pr) continue;
      if ((i === 6 && j <= 4) || (i === 7 && j === 5)) { out.push({ ga: i, gb: j, a: true, tb: false, pr }); continue; }
      if ((j === 6 && i <= 4) || (j === 7 && i === 5)) { out.push({ ga: i, gb: j, a: false, tb: false, pr }); continue; }
      if (i === 6 && j === 6) { out.push({ ga: 7, gb: 6, a: true, tb: true, pr: pr * tbA }); out.push({ ga: 6, gb: 7, a: false, tb: true, pr: pr * (1 - tbA) }); continue; }
      const aServes = ((i + j) % 2 === 0) === aFirst;
      const pw = aServes ? ha : 1 - hb;
      P[i + 1][j] += pr * pw; P[i][j + 1] += pr * (1 - pw);
    }
  }
  return out;
}
/** Projection complète d'un match : victoire, score en sets, nombre total de jeux, tie-break. */
export function projectMatch(pa, pb, bestOf = 3) {
  const need = bestOf === 5 ? 3 : 2;
  const sd = { 1: setDist(pa, pb, true), 0: setDist(pa, pb, false) };
  // États : (sets A, sets B, A sert en premier, au moins un tie-break) → distribution du nombre de jeux joués
  let states = new Map([["0,0,1,0", new Map([["0|0", 0.5]])], ["0,0,0,0", new Map([["0|0", 0.5]])]]);
  const res = { win: 0, sets: {}, games: new Map(), diff: new Map(), tb: 0, firstSet: 0 };
  for (const af of [1, 0]) for (const x of sd[af]) if (x.a) res.firstSet += 0.5 * x.pr;
  for (let played = 0; played < 2 * need - 1; played++) {
    const next = new Map();
    for (const [key, dist] of states) {
      const [sa, sb, af, tb] = key.split(",").map(Number);
      for (const s of sd[af]) {
        const nsa = sa + (s.a ? 1 : 0), nsb = sb + (s.a ? 0 : 1), g = s.ga + s.gb;
        const naf = g % 2 === 0 ? af : 1 - af, ntb = tb || s.tb ? 1 : 0;
        const dd = s.ga - s.gb;
        if (nsa === need || nsb === need) {
          for (const [gk, pr] of dist) {
            const [games, diff] = gk.split("|").map(Number);
            const p = pr * s.pr, tg = games + g, td = diff + dd;
            if (nsa === need) res.win += p;
            res.sets[`${nsa}-${nsb}`] = (res.sets[`${nsa}-${nsb}`] || 0) + p;
            res.games.set(tg, (res.games.get(tg) || 0) + p);
            res.diff.set(td, (res.diff.get(td) || 0) + p);
            if (ntb) res.tb += p;
          }
        } else {
          const nk = `${nsa},${nsb},${naf},${ntb}`;
          const nd = next.get(nk) || new Map();
          for (const [gk, pr] of dist) { const [games, diff] = gk.split("|").map(Number); const k2 = `${games + g}|${diff + dd}`; nd.set(k2, (nd.get(k2) || 0) + pr * s.pr); }
          next.set(nk, nd);
        }
      }
    }
    states = next;
  }
  let exp = 0; for (const [g, p] of res.games) exp += g * p;
  const lines = bestOf === 5 ? [34.5, 36.5, 38.5, 40.5] : [20.5, 21.5, 22.5, 23.5];
  const over = Object.fromEntries(lines.map((l) => [l, Math.round([...res.games].filter(([g]) => g > l).reduce((s, [, p]) => s + p, 0) * 100)]));
  return {
    win: res.win, holdA: holdProb(pa), holdB: holdProb(pb), firstSet: res.firstSet,
    sets: Object.fromEntries(Object.entries(res.sets).map(([k, v]) => [k, Math.round(v * 100)])),
    setsExact: res.sets, gamesDist: Object.fromEntries(res.games), diffDist: Object.fromEntries(res.diff),
    expectedGames: r1(exp), overGames: over, tiebreak: Math.round(res.tb * 100), tiebreakExact: res.tb,
  };
}

/* ----- Probabilité en direct, recalculée à partir du score exact ----- */
/** Probabilité que le serveur gagne le jeu à partir du score en points (a = points du serveur, b = du relanceur). */
function gameFrom(p, a, b) {
  const q = 1 - p, deuce = (p * p) / (p * p + q * q);
  const memo = new Map();
  const f = (x, y) => {
    if (x >= 4 && x - y >= 2) return 1;
    if (y >= 4 && y - x >= 2) return 0;
    if (x >= 3 && y >= 3) { if (x === y) return deuce; return x > y ? p + q * deuce : p * deuce; }
    const k = x * 10 + y; if (memo.has(k)) return memo.get(k);
    const v = p * f(x + 1, y) + q * f(x, y + 1); memo.set(k, v); return v;
  };
  return f(a, b);
}
/** Probabilité que A gagne le set depuis (jeux A, jeux B), A servant le prochain jeu ou non, avec la probabilité de gagner le jeu en cours. */
function setFrom(pa, pb, gA, gB, aServes, pCurA) {
  const ha = holdProb(pa), hb = holdProb(pb);
  const memo = new Map();
  const f = (i, j, aSrv, first) => {
    if ((i >= 6 && i - j >= 2) || i === 7) return 1;
    if ((j >= 6 && j - i >= 2) || j === 7) return 0;
    if (i === 6 && j === 6) return aSrv ? tiebreakProb(pa, pb) : 1 - tiebreakProb(pb, pa);
    const k = `${i},${j},${aSrv}`;
    if (!first && memo.has(k)) return memo.get(k);
    const pw = first && pCurA != null ? pCurA : aSrv ? ha : 1 - hb;
    const v = pw * f(i + 1, j, !aSrv, false) + (1 - pw) * f(i, j + 1, !aSrv, false);
    if (!first) memo.set(k, v);
    return v;
  };
  return f(gA, gB, aServes, true);
}
const PTS = { "0": 0, "15": 1, "30": 2, "40": 3, "A": 4, "AD": 4 };
/** state : { setsA, setsB, gamesA, gamesB, ptsA, ptsB ("0","15","30","40","AD"), aServing, bestOf } */
export function liveWinProb(pa, pb, st) {
  const need = st.bestOf === 5 ? 3 : 2;
  const a = PTS[String(st.ptsA ?? "0").toUpperCase()] ?? 0, b = PTS[String(st.ptsB ?? "0").toUpperCase()] ?? 0;
  const inTb = st.gamesA === 6 && st.gamesB === 6;
  let pSet;
  if (inTb) pSet = st.aServing ? tiebreakProb(pa, pb) : 1 - tiebreakProb(pb, pa); // approximation : tie-break pris depuis le début
  else {
    const pCur = st.aServing ? gameFrom(pa, a, b) : 1 - gameFrom(pb, b, a);
    pSet = setFrom(pa, pb, st.gamesA, st.gamesB, st.aServing, pCur);
  }
  const pSetFresh = 0.5 * (setDist(pa, pb, true).filter((x) => x.a).reduce((s, x) => s + x.pr, 0) + setDist(pa, pb, false).filter((x) => x.a).reduce((s, x) => s + x.pr, 0));
  const memo = new Map();
  const m = (sa, sb) => {
    if (sa === need) return 1; if (sb === need) return 0;
    const k = sa * 10 + sb; if (memo.has(k)) return memo.get(k);
    const v = pSetFresh * m(sa + 1, sb) + (1 - pSetFresh) * m(sa, sb + 1); memo.set(k, v); return v;
  };
  return pSet * m(st.setsA + 1, st.setsB) + (1 - pSet) * m(st.setsA, st.setsB + 1);
}

/** Toutes les cotes « justes » (sans marge) d'un match de tennis, à partir de la projection. */
export function tennisFairMarkets(proj, nA, nB, bestOf = 3) {
  if (!proj) return [];
  const out = [];
  const add = (group, label, p) => { if (p > 0.001 && p < 0.999) out.push({ group, label, prob: Math.round(p * 1000) / 10, fair: Math.round((1 / p) * 100) / 100 }); };
  add("Vainqueur", nA, proj.win); add("Vainqueur", nB, 1 - proj.win);
  add("1er set", nA, proj.firstSet); add("1er set", nB, 1 - proj.firstSet);
  const need = bestOf === 5 ? 3 : 2;
  for (const [k, v] of Object.entries(proj.setsExact).sort((x, y) => y[1] - x[1])) { const [x, y] = k.split("-").map(Number); add("Score en sets", `${x > y ? nA : nB} ${Math.max(x, y)}-${Math.min(x, y)}`, v); }
  const setsA = Object.entries(proj.setsExact).filter(([k]) => Number(k.split("-")[0]) >= 1).reduce((s, [, v]) => s + v, 0);
  const setsB = Object.entries(proj.setsExact).filter(([k]) => Number(k.split("-")[1]) >= 1).reduce((s, [, v]) => s + v, 0);
  add("Gagne au moins un set", nA, setsA); add("Gagne au moins un set", nB, setsB);
  add("Tie-break dans le match", "Oui", proj.tiebreakExact); add("Tie-break dans le match", "Non", 1 - proj.tiebreakExact);
  const gd = Object.entries(proj.gamesDist).map(([g, p]) => [Number(g), p]);
  const lines = bestOf === 5 ? [32.5, 34.5, 36.5, 38.5, 40.5, 42.5] : [18.5, 19.5, 20.5, 21.5, 22.5, 23.5, 24.5];
  for (const l of lines) { const o = gd.filter(([g]) => g > l).reduce((s, [, p]) => s + p, 0); add("Total de jeux", `Plus de ${String(l).replace(".", ",")}`, o); add("Total de jeux", `Moins de ${String(l).replace(".", ",")}`, 1 - o); }
  const dd = Object.entries(proj.diffDist).map(([d, p]) => [Number(d), p]);
  for (const h of [1.5, 2.5, 3.5, 4.5, 5.5]) {
    add("Handicap jeux", `${nA} −${String(h).replace(".", ",")}`, dd.filter(([d]) => d > h).reduce((s, [, p]) => s + p, 0));
    add("Handicap jeux", `${nB} −${String(h).replace(".", ",")}`, dd.filter(([d]) => -d > h).reduce((s, [, p]) => s + p, 0));
    add("Handicap jeux", `${nA} +${String(h).replace(".", ",")}`, dd.filter(([d]) => d > -h).reduce((s, [, p]) => s + p, 0));
    add("Handicap jeux", `${nB} +${String(h).replace(".", ",")}`, dd.filter(([d]) => -d > -h).reduce((s, [, p]) => s + p, 0));
  }
  return out;
}

/* ----- Construction des profils joueurs ----- */
const toEspnLike = (st) => {
  const out = { atp: {}, wta: {}, players: {}, fetched: {}, ranks: {}, rankAt: 0 };
  for (const m of Object.values(st.matches)) {
    if (!m.a || !m.b) continue;
    const d = `${m.t.start || `${m.season}-01-01`}T${String(m.ri).padStart(2, "0")}:00:00Z`;
    out.atp[m.id] = { id: m.id, d, ev: m.t.name, evId: m.t.id, s: ["Hard", "Clay", "Grass"].includes(m.t.surface) ? m.t.surface : /clay/i.test(m.t.surface) ? "Clay" : /grass/i.test(m.t.surface) ? "Grass" : "Hard", r: m.round, bo: GS.test(m.t.name) ? 5 : 3, st: m.st === "W" ? "W" : m.st, a: String(m.a), b: String(m.b), w: m.w, sets: m.sets, court: "" };
    out.players[m.a] = { n: m.na, f: m.ca }; out.players[m.b] = { n: m.nb, f: m.cb };
  }
  return out;
};

/** Points gagnés au service / au retour par joueur et par surface, pondérés et corrigés du niveau des adversaires. */
function serveReturn(st, espnLike) {
  const now = Date.now();
  const rows = [];
  for (const m of Object.values(st.matches)) {
    const s = st.stats[m.id]; if (!s || !s[m.a] || !s[m.b]) continue;
    const surf = espnLike.atp[m.id]?.s || "Hard";
    const age = m.t.start ? (now - new Date(m.t.start).getTime()) / 864e5 : 365;
    for (const [me, op] of [[m.a, m.b], [m.b, m.a]]) {
      const x = s[me], o = s[op];
      const spw = pct(x.spw), rpw = pct(x.rpw);
      if (spw == null || rpw == null) continue;
      rows.push({ me, op, surf, w: Math.pow(0.5, Math.max(0, age) / HALF_LIFE_DAYS), spw, rpw, x, o });
    }
  }
  // Moyennes du circuit par surface
  const avg = {};
  for (const sf of ["Hard", "Clay", "Grass"]) {
    const r = rows.filter((x) => x.surf === sf);
    avg[sf] = r.length >= 30 ? r.reduce((a, x) => a + x.spw, 0) / r.length : { Hard: 0.635, Clay: 0.6, Grass: 0.66 }[sf];
  }
  // 1er passage : moyennes brutes ; 2e passage : correction selon le niveau des adversaires affrontés
  const agg = (adj) => {
    const P = {};
    for (const r of rows) {
      const p = (P[r.me] ||= {});
      for (const sf of ["Hard", "Clay", "Grass"]) {
        const sw = r.surf === sf ? 1 : 0.4;
        const w = r.w * sw;
        const t = (p[sf] ||= { w: 0, s: 0, r: 0, n: 0 });
        const oppRet = adj ? adj[r.op]?.[r.surf]?.ret : null, oppSrv = adj ? adj[r.op]?.[r.surf]?.srv : null;
        const sAdj = oppRet != null ? r.spw + (oppRet - (1 - avg[r.surf])) : r.spw;
        const rAdj = oppSrv != null ? r.rpw + (oppSrv - avg[r.surf]) : r.rpw;
        t.w += w; t.s += w * (sAdj - avg[r.surf] + avg[sf]); t.r += w * (rAdj - (1 - avg[r.surf]) + (1 - avg[sf])); if (r.surf === sf) t.n++;
      }
    }
    const out = {};
    for (const [id, p] of Object.entries(P)) {
      out[id] = {};
      for (const [sf, t] of Object.entries(p)) out[id][sf] = { srv: (t.s + K * avg[sf]) / (t.w + K), ret: (t.r + K * (1 - avg[sf])) / (t.w + K), n: t.n };
    }
    return out;
  };
  const first = agg(null);
  const second = agg(first);
  // Détails (aces, 1res balles, balles de break) : moyennes simples sur les 52 dernières semaines
  const det = {};
  for (const r of rows) {
    if (r.w < 0.35) continue;
    const d = (det[r.me] ||= { n: 0, ace: 0, df: 0, f1: 0, w1: 0, w2: 0, bps: 0, bpc: 0, r1: 0, r2: 0, nbps: 0, nbpc: 0 });
    d.n++; d.ace += r.x.ace || 0; d.df += r.x.df || 0; d.f1 += pct(r.x.f1) || 0; d.w1 += pct(r.x.w1) || 0; d.w2 += pct(r.x.w2) || 0;
    d.r1 += pct(r.x.r1) || 0; d.r2 += pct(r.x.r2) || 0;
    if (r.x.bps != null) { d.bps += pct(r.x.bps); d.nbps++; }
    if (r.x.bpc != null) { d.bpc += pct(r.x.bpc); d.nbpc++; }
  }
  return { sr: second, avg, det };
}

/** Fatigue : minutes (ou sets) joués dans le tournoi en cours avant ce match. */
function fatigue(st, playerId, tournamentId, beforeRi, season = null) {
  let min = 0, sets = 0, n = 0;
  for (const m of Object.values(st.matches)) {
    if (m.t.id !== tournamentId || (season != null && m.season != null && m.season !== season) || (m.a !== playerId && m.b !== playerId) || m.ri >= beforeRi || !(m.st === "F" || m.st === "R")) continue;
    n++; sets += m.sets.length; min += m.min || m.sets.length * 42;
  }
  return { matches: n, sets, minutes: min };
}

export function predict(A, B, ctx) {
  const surface = ctx.surface || "Hard", bo = ctx.bestOf || 3;
  const eloA = (A.elo + (A.nS?.[surface] >= 3 ? A.eloS[surface] : A.elo)) / 2, eloB = (B.elo + (B.nS?.[surface] >= 3 ? B.eloS[surface] : B.elo)) / 2;
  const pElo = A.elo && B.elo ? eloProb(eloA, eloB) : null;
  let proj = null, pPoint = null;
  const sa = A.sr?.[surface], sb = B.sr?.[surface], avg = ctx.avg?.[surface];
  if (sa && sb && avg) {
    // Barnett-Clarke : service de A face au retour de B, et inversement
    const pa = clamp(sa.srv - (sb.ret - (1 - avg)), 0.4, 0.85);
    const pb = clamp(sb.srv - (sa.ret - (1 - avg)), 0.4, 0.85);
    proj = projectMatch(pa, pb, bo);
    proj.pointA = Math.round(pa * 1000) / 10; proj.pointB = Math.round(pb * 1000) / 10;
    pPoint = proj.win;
  }
  const enough = sa && sb && sa.n >= 5 && sb.n >= 5;
  let p = pElo != null && pPoint != null && enough ? 0.5 * pElo + 0.5 * pPoint : pElo ?? pPoint;
  if (p == null) return null;
  // Fatigue : environ −1,5 point de probabilité par heure de jeu en plus que l'adversaire dans le tournoi (plafonné) — estimation
  let fat = 0;
  if (ctx.fatA && ctx.fatB) {
    const diffH = (ctx.fatA.minutes - ctx.fatB.minutes) / 60;
    fat = clamp(-0.06 * diffH, -0.18, 0.18);
    const lg = Math.log(p / (1 - p)) + fat;
    p = 1 / (1 + Math.exp(-lg));
  }
  // Projection alignée sur la probabilité finale : on ajuste légèrement les points au service des deux joueurs
  // pour que tous les marchés (sets, jeux, handicap) restent cohérents avec l'estimation finale.
  if (proj && Math.abs(proj.win - p) > 0.005) {
    const pa0 = proj.pointA / 100, pb0 = proj.pointB / 100;
    let lo = -0.12, hi = 0.12, best = proj;
    for (let k = 0; k < 18; k++) {
      const d = (lo + hi) / 2;
      const t = projectMatch(clamp(pa0 + d, 0.35, 0.9), clamp(pb0 - d, 0.35, 0.9), bo);
      best = t; t.pointA = Math.round(clamp(pa0 + d, 0.35, 0.9) * 1000) / 10; t.pointB = Math.round(clamp(pb0 - d, 0.35, 0.9) * 1000) / 10;
      if (t.win < p) lo = d; else hi = d;
      if (Math.abs(t.win - p) < 0.003) break;
    }
    proj = best;
  }
  return { prob: Math.round(p * 100), elo: pElo != null ? Math.round(pElo * 100) : null, point: pPoint != null ? Math.round(pPoint * 100) : null, fatigueShift: Math.round(fat * 100) / 100, proj };
}

/** Style de jeu d'un joueur, déduit de ses statistiques réelles (service, retour, aces, balles de break, surfaces, tie-breaks). */
export function playStyle(p, allAces = []) {
  const sv = p.serve, s = p.idx?.service, r = p.idx?.retour;
  if (!sv || sv.matches < 5 || s == null || r == null) return null;
  const label = s >= 70 && r >= 70 ? "Joueur complet"
    : s >= 70 && r < 45 ? "Gros serveur"
    : s >= 60 && r < 60 ? "Serveur-attaquant"
    : r >= 70 && s < 45 ? "Relanceur, défenseur"
    : r >= 60 && s < 60 ? "Joueur de fond de court, bon retour"
    : s < 30 && r < 30 ? "En difficulté au service et au retour"
    : "Profil équilibré";
  const tags = [];
  const acePct = allAces.length ? Math.round((allAces.filter((x) => x < sv.acesPerMatch).length / allAces.length) * 100) : null;
  if (acePct != null && acePct >= 80) tags.push("Beaucoup d'aces");
  if (sv.bpSaved != null && sv.bpSaved >= 66) tags.push("Solide sur balles de break");
  if (sv.bpConv != null && sv.bpConv >= 45) tags.push("Efficace quand il a une balle de break");
  if (sv.dfPerMatch >= 4) tags.push("Doubles fautes fréquentes");
  if (p.tb?.w + p.tb?.l >= 6) { if (p.tb.pct >= 62) tags.push("Fort en tie-break"); else if (p.tb.pct <= 38) tags.push("Fragile en tie-break"); }
  if (p.comeback?.n >= 4 && p.comeback.pct >= 40) tags.push("Revient souvent après un 1er set perdu");
  const surfs = Object.entries(p.surf || {}).filter(([, x]) => x.w + x.l >= 5).sort((a, b) => b[1].pct - a[1].pct);
  const best = surfs[0] && surfs.length > 1 && surfs[0][1].pct - surfs[surfs.length - 1][1].pct >= 10 ? surfs[0][0] : null;
  const fr = { Hard: "dur", Clay: "terre battue", Grass: "gazon" };
  const desc = `${String(sv.spw ?? "–").replace(".", ",")} % de points gagnés au service (mieux que ${s} % du circuit), ${String(sv.rpw ?? "–").replace(".", ",")} % au retour (mieux que ${r} %). ${sv.acesPerMatch} aces et ${sv.dfPerMatch} doubles fautes par match.${best ? ` Plus à l'aise sur ${fr[best] || best} (${surfs[0][1].pct} % de victoires).` : ""}`;
  return { label, tags, desc, surface: best };
}

/** Données ATP complètes au format de la page Tennis (comme la source précédente), enrichies. */
export async function atpEngine({ refresh = true, ranks = [] } = {}) {
  const st = refresh ? await syncAtp(3500) : await loadAtp();
  if (!st || !Object.keys(st.matches || {}).length) return null;
  // Scores les plus récents (relevé rapide du direct), s'il est plus frais que la base
  try { const L = await readLive(); if (L && L.at > (st.at?.live || 0)) for (const m of Object.values(L.matches || {})) st.matches[m.id] = m; } catch {}
  const E = toEspnLike(st);
  E.ranks.atp = ranks.map((r) => ({ id: String(r.bid), rank: r.rank, prev: r.movement != null ? r.rank + r.movement : null, points: r.points, name: r.name, flag: "", ioc: r.ioc, age: r.age, photo: null }));
  const { players } = buildTour(E, "atp");
  const { sr, avg, det } = serveReturn(st, E);
  const pctl = (vals, v) => (vals.length ? Math.round((vals.filter((x) => x < v).length / vals.length) * 100) : 50);
  const allSrv = Object.values(sr).map((x) => x.Hard?.srv).filter(Boolean), allRet = Object.values(sr).map((x) => x.Hard?.ret).filter(Boolean);
  for (const p of players) {
    p.photo = null; // pas de photos : droits des joueurs et des photographes
    p.id = "b" + p.espnId; p.bid = Number(p.espnId);
    p.sr = sr[p.espnId] || null;
    const d = det[p.espnId];
    if (d && d.n) {
      p.serve = {
        first: Math.round((d.f1 / d.n) * 100), firstWon: Math.round((d.w1 / d.n) * 100), secondWon: Math.round((d.w2 / d.n) * 100),
        bpSaved: d.nbps ? Math.round((d.bps / d.nbps) * 100) : null, bpConv: d.nbpc ? Math.round((d.bpc / d.nbpc) * 100) : null,
        ret1: Math.round((d.r1 / d.n) * 100), ret2: Math.round((d.r2 / d.n) * 100),
        acesPerMatch: r1(d.ace / d.n), dfPerMatch: r1(d.df / d.n), matches: d.n,
        spw: p.sr?.Hard ? Math.round(p.sr.Hard.srv * 1000) / 10 : null, rpw: p.sr?.Hard ? Math.round(p.sr.Hard.ret * 1000) / 10 : null,
      };
      p.idx = { ...p.idx, service: p.sr?.Hard ? pctl(allSrv, p.sr.Hard.srv) : null, retour: p.sr?.Hard ? pctl(allRet, p.sr.Hard.ret) : null };
    }
  }
  const allAces = players.filter((p) => p.serve?.matches >= 5).map((p) => p.serve.acesPerMatch);
  for (const p of players) p.style = playStyle(p, allAces);
  // Bilan face à chaque style d'adversaire (matchs terminés des 12 derniers mois)
  {
    const byBid = Object.fromEntries(players.map((p) => [Number(p.espnId), p]));
    const since = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
    for (const m of Object.values(st.matches)) {
      if (!(m.st === "F" || m.st === "R") || !m.w || (m.t.start || "") < since) continue;
      const A = byBid[m.a], B = byBid[m.b];
      if (!A || !B) continue;
      for (const [me, op, won] of [[A, B, m.w === "a"], [B, A, m.w === "b"]]) {
        const lab = op.style?.label; if (!lab) continue;
        const r = ((me.vsStyle ||= {})[lab] ||= { w: 0, l: 0 });
        won ? r.w++ : r.l++;
      }
    }
    for (const p of players) for (const r of Object.values(p.vsStyle || {})) r.pct = Math.round((r.w / (r.w + r.l)) * 100);
  }
  for (const p of players) for (const m of p.recent || []) if (m.opp?.startsWith("e")) m.opp = "b" + m.opp.slice(1);
  const byB = Object.fromEntries(players.map((p) => [p.bid, p]));
  // Matchs des tournois en cours : en direct, à venir (avec leur heure programmée) et derniers résultats
  const today = new Date().toISOString().slice(0, 10);
  const curT = new Set((st.tours || []).filter((t) => t.start <= today && (t.end || t.start) >= today).map((t) => t.id));
  // Même identifiant de tournoi d'une année sur l'autre : on ne garde que la saison en cours
  const cur = Object.values(st.matches).filter((m) => curT.has(m.t.id) && m.a && m.b && m.st !== "W" && (m.season == null || String(m.season) === today.slice(0, 4)));
  const maxDoneRi = {};
  for (const m of cur) if (m.st === "F" || m.st === "R") maxDoneRi[m.t.id] = Math.max(maxDoneRi[m.t.id] ?? -1, m.ri);
  const recent = (m) => m.at && Date.now() - new Date(m.at).getTime() < 30 * 3600e3;
  const show = cur.filter((m) => m.st === "L" || m.st === "P" || ((m.st === "F" || m.st === "R") && (m.ri >= (maxDoneRi[m.t.id] ?? 0) || recent(m))));
  const surfOf = (m) => E.atp[m.id]?.s || "Hard";
  // Cotes des bookmakers français et heure exacte des matchs (The Odds API, si la clé est configurée)
  const frOdds = await cachedOdds("atp").catch(() => null);
  const parisDay = (iso) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date(iso));
  const rows = show.map((m) => {
    const A = byB[m.a], B = byB[m.b];
    const surface = surfOf(m), bestOf = GS.test(m.t.name) ? 5 : 3;
    const fatA = fatigue(st, m.a, m.t.id, m.ri, m.season), fatB = fatigue(st, m.b, m.t.id, m.ri, m.season);
    const pr = A && B ? predict(A, B, { surface, bestOf, avg, fatA, fatB }) : null;
    const fr = frOdds ? findOdds(frOdds, m.na, m.nb) : null;
    const odds = fr || oddsFor(st.odds[m.id], m);
    const when = m.at || fr?.commence || null; // heure programmée (programme officiel), sinon heure donnée avec les cotes
    const row = {
      id: m.id, t: m.t.name, s: surface, r: m.round, d: when, day: when ? parisDay(when) : null, nb: m.nbt || "", court: "", bestOf, sets: m.sets, gs: m.gs, srv: m.srv,
      st: m.st === "L" ? "in_progress" : m.st === "P" ? "scheduled" : "final", live: m.st === "L",
      p1: "b" + m.a, p2: "b" + m.b, n1: m.na, n2: m.nb, ph1: null, ph2: null, r1: A?.rank || null, r2: B?.rank || null,
      w: m.w === "a" ? "b" + m.a : m.w === "b" ? "b" + m.b : null, sc: m.score || m.sets.map((s) => `${s[0]}-${s[1]}`).join(" "),
      sty1: A?.style?.label || null, sty2: B?.style?.label || null,
      prob: pr?.prob ?? null, model: pr, fatigue: { [m.na]: fatA, [m.nb]: fatB }, odds,
    };
    row.value = m.st === "P" ? tennisValueRow(row, A, B) : null;
    if (pr?.proj) {
      row.fair = tennisFairMarkets(pr.proj, m.na, m.nb, bestOf);
      if (m.st === "L" && m.sets.length && m.srv) {
        // Probabilité en direct : sets terminés, jeux du set en cours, points du jeu en cours, serveur
        const done = m.sets.slice(0, -1), curS = m.sets[m.sets.length - 1];
        const setsA = done.filter((x) => x[0] > x[1]).length, setsB = done.filter((x) => x[1] > x[0]).length;
        try {
          const lp = liveWinProb(pr.proj.pointA / 100, pr.proj.pointB / 100, { setsA, setsB, gamesA: curS[0] || 0, gamesB: curS[1] || 0, ptsA: m.gs[0] ?? "0", ptsB: m.gs[1] ?? "0", aServing: m.srv === 1, bestOf });
          row.liveProb = Math.round(lp * 100);
        } catch {}
      }
    }
    return row;
  }).sort((x, y) => {
    // En direct d'abord, puis à venir dans l'ordre des horaires, puis terminés (les plus récents en premier)
    const g = (r) => (r.live ? 0 : r.st === "scheduled" ? 1 : 2);
    if (g(x) !== g(y)) return g(x) - g(y);
    const tx = x.d ? new Date(x.d).getTime() : null, ty = y.d ? new Date(y.d).getTime() : null;
    if (tx != null && ty != null && tx !== ty) return g(x) === 2 ? ty - tx : tx - ty;
    if ((tx == null) !== (ty == null)) return tx == null ? 1 : -1;
    return (x.r1 || 999) - (y.r1 || 999);
  });
  const finished = Object.values(st.matches).filter((m) => (m.st === "F" || m.st === "R") && m.w);
  const tours = (st.tours || []).filter((t) => (t.end || t.start) >= addDays(today, -1)).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 12).map((t) => ({ id: t.id, name: t.name, surface: t.surface, start: t.start, end: t.end, category: t.cat }));
  return {
    tour: "atp", source: "balldontlie", engine: true, official: true, manual: false, matchesTier: true,
    seasonComplete: Object.values(st.seasons || {}).every((x) => x.done), matchesCount: finished.length, statsCount: Object.keys(st.stats || {}).length, goat: !!st.tier?.goat,
    lastMatch: null, rankingDate: null, tournaments: tours, players, today: rows, avg, oddsOn: !!frOdds || !!st.tier?.goat, oddsAt: frOdds?.at || st.at?.odds || null,
    values: rows.filter((r) => r.value).map((r) => ({ tour: "atp", id: r.id, t: r.t, s: r.s, r: r.r, d: r.d, p1: r.p1, p2: r.p2, ph1: null, ph2: null, n1: r.n1, n2: r.n2, ...r.value })).sort((a, b) => b.ev - a.ev),
    h2hMatches: finished.map((m) => [(m.t.start || "").replaceAll("-", ""), m.t.name, E.atp[m.id]?.s || "Hard", m.round, m.score || m.sets.map((s) => `${s[0]}-${s[1]}`).join(" "), "b" + (m.w === "a" ? m.a : m.b), "b" + (m.w === "a" ? m.b : m.a)]),
  };
}
function addDays(d, n) { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

/** Cotes du match : meilleure cote par joueur et probabilité « juste » du marché (moyenne des bookmakers, marge retirée). */
function oddsFor(list, m) {
  if (!list?.length) return null;
  const norm = list.map((o) => (o.p1 && o.p1 !== m.a ? { ...o, a: o.b, b: o.a } : o));
  const fair = norm.reduce((s, o) => { const i1 = 1 / o.a, i2 = 1 / o.b; return s + i1 / (i1 + i2); }, 0) / norm.length;
  const b1 = norm.reduce((x, o) => (o.a > x.a ? o : x)), b2 = norm.reduce((x, o) => (o.b > x.b ? o : x));
  const VN = { draftkings: "DraftKings", fanduel: "FanDuel" }, vn = (v) => VN[String(v || "").toLowerCase()] || v;
  for (const o of norm) o.v = vn(o.v);
  // Bookmakers américains : cotes de référence, pas celles d'un site français
  return { fr: false, book: b1.v, o1: Math.round(b1.a * 100) / 100, o2: Math.round(b2.b * 100) / 100, best1: { odd: Math.round(b1.a * 100) / 100, book: b1.v }, best2: { odd: Math.round(b2.b * 100) / 100, book: b2.v }, market1: Math.round(fair * 100), nBooks: norm.length };
}
/** Value : estimation (60 % modèle, 40 % marché) × cote − 1 entre 5 % et 30 %, au moins 35 % de chances, cote 4 au plus.
   On ne garde que les écarts nets sur des issues plausibles : une grosse cote « value » sur un outsider est rarement intéressante. */
function tennisValueRow(m, A, B) {
  if (!m.odds || m.prob == null || !A || !B || Math.min(A.w + A.l, B.w + B.l) < 8) return null;
  const out = [];
  for (const side of [1, 2]) {
    const model = side === 1 ? m.prob : 100 - m.prob, market = side === 1 ? m.odds.market1 : 100 - m.odds.market1;
    const p = Math.round(0.6 * model + 0.4 * market), odd = side === 1 ? m.odds.o1 : m.odds.o2;
    const ev = (p / 100) * odd - 1;
    if (ev >= 0.05 && ev <= 0.3 && p >= 35 && odd <= 4) out.push({ side, player: side === 1 ? m.n1 : m.n2, opp: side === 1 ? m.n2 : m.n1, odd, book: m.odds.book, best: side === 1 ? m.odds.best1 : m.odds.best2, model, market, prob: p, ev: Math.round(ev * 100), sample: Math.min(A.w + A.l, B.w + B.l) });
  }
  return out.sort((a, b) => b.ev - a.ev)[0] || null;
}

export { roundIndex };
