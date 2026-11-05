import { getStore } from "@netlify/blobs";
import { api, apiPaged, canSpend, meta } from "./football.mjs";
import { teamProfile } from "./stats.mjs";

/* Cotes avant-match (API-Football, même clé) et modèle de probabilités (loi de Poisson sur les buts). */

const store = () => getStore("odds");
const PREF = ["Betclic", "Winamax", "Unibet", "Bet365", "Pinnacle", "1xBet", "Bwin"];
const num = (v) => (v == null ? null : Number(v));

function parse(entry) {
  const books = entry?.bookmakers || [];
  if (!books.length) return null;
  const book = PREF.map((n) => books.find((b) => b.name === n)).find(Boolean) || books.find((b) => b.bets?.some((x) => x.name === "Match Winner")) || books[0];
  const bet = (name) => book.bets?.find((b) => b.name === name)?.values || [];
  const v = (vals, label) => num(vals.find((x) => String(x.value) === label)?.odd);
  const mw = bet("Match Winner"), ou = bet("Goals Over/Under"), bt = bet("Both Teams Score"), dc = bet("Double Chance");
  const scorers = (bet("Anytime Goal Scorer").length ? bet("Anytime Goal Scorer") : []).map((x) => ({ name: String(x.value), odd: num(x.odd) })).filter((x) => x.odd);
  return {
    bookmaker: book.name, updated: entry.update || null,
    home: v(mw, "Home"), draw: v(mw, "Draw"), away: v(mw, "Away"),
    over25: v(ou, "Over 2.5"), under25: v(ou, "Under 2.5"), bttsYes: v(bt, "Yes"), bttsNo: v(bt, "No"),
    over15: v(ou, "Over 1.5"), under15: v(ou, "Under 1.5"), over35: v(ou, "Over 3.5"), under35: v(ou, "Under 3.5"),
    dc1X: v(dc, "Home/Draw"), dcX2: v(dc, "Draw/Away"), dc12: v(dc, "Home/Away"),
    scorers: scorers.slice(0, 40),
  };
}

/** Cotes de tous les matchs d'un jour en quelques requêtes (10 matchs par page), toutes les 30 minutes au plus. */
export async function fetchDayOdds(date, ids, budgetMs = 8000) {
  const t0 = Date.now();
  const last = await meta().get("oddsDay", { type: "json" });
  if (last && last.date === date && last.t + 30 * 60e3 > Date.now()) return last;
  const want = new Set(ids.map(String));
  const out = { date, t: Date.now(), pages: 0, total: 0, stored: 0, err: null };
  try {
    for (let p = 1; p <= 40 && Date.now() - t0 < budgetMs && (await canSpend("sync")); p++) {
      const { response, paging } = await apiPaged(`/odds?date=${date}&timezone=Europe/Paris&page=${p}`);
      out.pages = p; out.total = paging.total || 1;
      for (const e of response) {
        const id = String(e.fixture?.id || "");
        if (!want.has(id)) continue;
        const v = parse(e);
        if (v) { await store().setJSON(id, { t: Date.now(), v }); out.stored++; }
      }
      if (p >= (paging.total || 1)) break;
    }
  } catch (e) { out.err = e.message; }
  await meta().setJSON("oddsDay", out);
  return out;
}

/** Cotes d'un match (cache 3 h). fetch=false : lecture du cache seulement. */
export async function getOdds(fixtureId, fetch = true, maxAge = 3 * 3600e3) {
  const key = String(fixtureId);
  const hit = await store().get(key, { type: "json" });
  if (hit && (hit.t + (hit.v ? maxAge : Math.min(maxAge, 30 * 60e3)) > Date.now() || !fetch)) return hit.v;
  if (!fetch || !(await canSpend("sync"))) return hit?.v ?? null;
  try {
    const res = await api(`/odds?fixture=${fixtureId}`);
    const v = parse(res[0]);
    await store().setJSON(key, { t: Date.now(), v });
    return v;
  } catch {
    await store().setJSON(key, { t: Date.now(), v: hit?.v ?? null });
    return hit?.v ?? null;
  }
}

/* ----- Probabilités du modèle ----- */
const fact = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800];
const pois = (k, l) => (Math.exp(-l) * Math.pow(l, k)) / fact[k];

export function leagueAvg(idx, league) {
  let g = 0, n = 0;
  for (const f of Object.values(idx.fixtures)) {
    if (f.league !== league || f.gh == null || !["FT", "AET", "PEN"].includes(f.status)) continue;
    g += f.gh + f.ga; n += 2;
  }
  return n >= 20 ? g / n : 1.4;
}

/* Modèle de buts (Poisson corrigé) :
   - forces d'attaque et de défense calculées sur toute la saison, les matchs récents comptant davantage (demi-vie de 90 jours) ;
   - lissage vers la moyenne du championnat quand l'échantillon est petit (4 matchs fictifs « moyens ») ;
   - 65 % bilan au même lieu (domicile ou extérieur), 35 % bilan global ;
   - correction de Dixon-Coles sur les petits scores (0-0, 1-0, 0-1, 1-1), que le Poisson simple estime mal ;
   - ajustement optionnel pour les absences (adj.home, adj.away : multiplicateurs des buts attendus). */
const HALF_LIFE = 90, K_SHRINK = 4, RHO = -0.1;
function rates(idx, teamId, avg) {
  const now = Date.now() / 1000;
  const acc = { all: [0, 0, 0], home: [0, 0, 0], away: [0, 0, 0] }; // [poids, buts pour, buts contre]
  let n = 0;
  for (const f of Object.values(idx.fixtures)) {
    if (f.gh == null || !["FT", "AET", "PEN"].includes(f.status)) continue;
    const isH = f.home.id === teamId, isA = f.away.id === teamId;
    if (!isH && !isA) continue;
    n++;
    const w = Math.pow(0.5, Math.max(0, now - f.ts) / 86400 / HALF_LIFE);
    const gf = isH ? f.gh : f.ga, ga = isH ? f.ga : f.gh;
    for (const k of ["all", isH ? "home" : "away"]) { acc[k][0] += w; acc[k][1] += w * gf; acc[k][2] += w * ga; }
  }
  const sh = ([w, gf, ga]) => ({ gf: (gf + K_SHRINK * avg) / (w + K_SHRINK), ga: (ga + K_SHRINK * avg) / (w + K_SHRINK) });
  return { n, all: sh(acc.all), home: sh(acc.home), away: sh(acc.away) };
}
export function matchModel(idx, homeTeam, awayTeam, league, adj = {}, xg = null) {
  if (!homeTeam || !awayTeam) return null;
  const avg = leagueAvg(idx, league);
  const H = rates(idx, homeTeam.id, avg), A = rates(idx, awayTeam.id, avg);
  if (H.n < 3 || A.n < 3) return null;
  const mix = (venue, all, k) => 0.65 * venue[k] + 0.35 * all[k];
  const hAtt = mix(H.home, H.all, "gf") / avg, hDef = mix(H.home, H.all, "ga") / avg;
  const aAtt = mix(A.away, A.all, "gf") / avg, aDef = mix(A.away, A.all, "ga") / avg;
  let lh = hAtt * aDef * avg, la = aAtt * hDef * avg;
  // Buts attendus (xG) : meilleur indicateur de la qualité réelle que les buts marqués ; moitié-moitié quand on a au moins 5 matchs
  let xgUsed = false;
  if (xg?.home?.n >= 5 && xg?.away?.n >= 5) {
    const ax = xg.avg || avg;
    const lhx = (xg.home.xgf / ax) * (xg.away.xga / ax) * avg, lax = (xg.away.xgf / ax) * (xg.home.xga / ax) * avg;
    lh = 0.5 * lh + 0.5 * lhx; la = 0.5 * la + 0.5 * lax; xgUsed = true;
  }
  lh = Math.max(0.15, Math.min(4.5, lh * (adj.home || 1)));
  la = Math.max(0.15, Math.min(4.5, la * (adj.away || 1)));
  const tau = (i, j) => (i === 0 && j === 0 ? 1 - lh * la * RHO : i === 0 && j === 1 ? 1 + lh * RHO : i === 1 && j === 0 ? 1 + la * RHO : i === 1 && j === 1 ? 1 - RHO : 1);
  let p1 = 0, pX = 0, p2 = 0, o15 = 0, o25 = 0, o35 = 0, btts = 0, tot = 0, h2p = 0, a2p = 0, csH = 0, csA = 0, ho15 = 0, ao15 = 0;
  const scores = [], mat = [];
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const p = pois(i, lh) * pois(j, la) * tau(i, j);
    tot += p; (mat[i] ||= [])[j] = p;
    if (i > j) p1 += p; else if (i === j) pX += p; else p2 += p;
    if (i + j > 1.5) o15 += p; if (i + j > 2.5) o25 += p; if (i + j > 3.5) o35 += p;
    if (i > 0 && j > 0) btts += p;
    if (i - j >= 2) h2p += p; if (j - i >= 2) a2p += p;
    if (j === 0) csH += p; if (i === 0) csA += p;
    if (i >= 2) ho15 += p; if (j >= 2) ao15 += p;
    if (i <= 5 && j <= 5) scores.push([i, j, p]);
  }
  const r = (x) => Math.round((x / tot) * 100);
  return {
    xgHome: Math.round(lh * 100) / 100, xgAway: Math.round(la * 100) / 100, home: r(p1), draw: r(pX), away: r(p2),
    over15: r(o15), under15: 100 - r(o15), over25: r(o25), under25: 100 - r(o25), over35: r(o35), under35: 100 - r(o35),
    bttsYes: r(btts), bttsNo: 100 - r(btts), dc1X: r(p1 + pX), dcX2: r(pX + p2), dc12: r(p1 + p2),
    extra: {
      victoire_domicile_par_2_buts_ou_plus: r(h2p), victoire_exterieur_par_2_buts_ou_plus: r(a2p),
      domicile_ne_prend_pas_de_but: r(csH), exterieur_ne_prend_pas_de_but: r(csA),
      domicile_marque_2_buts_ou_plus: r(ho15), exterieur_marque_2_buts_ou_plus: r(ao15),
      scores_les_plus_probables: scores.sort((a, b) => b[2] - a[2]).slice(0, 5).map(([i, j, p]) => `${i}-${j} (${r(p)} %)`),
    },
    sample: Math.min(H.n, A.n), adjusted: !!(adj.home || adj.away), xgUsed,
    _m: mat.map((row) => row.map((x) => Math.round((x / tot) * 1e5) / 1e5)), // matrice des scores (usage interne : combinés)
  };
}

/** Écarts entre notre estimation et la cote : là où le bookmaker paie plus que ce que nos chiffres suggèrent. */
export function valueSpots(model, odds, labels) {
  if (!model || !odds || model.sample < 6) return []; // pas d'écart signalé tant que l'échantillon est trop petit
  const out = [];
  const markets = [
    ["home", `Victoire ${labels.home}`], ["draw", "Match nul"], ["away", `Victoire ${labels.away}`],
    ["over25", "Plus de 2,5 buts"], ["under25", "Moins de 2,5 buts"], ["bttsYes", "Les deux équipes marquent"], ["bttsNo", "Une équipe ne marque pas"],
    ["over15", "Plus de 1,5 but"], ["under15", "Moins de 1,5 but"], ["over35", "Plus de 3,5 buts"], ["under35", "Moins de 3,5 buts"],
    ["dc1X", `${labels.home} ou nul`], ["dcX2", `Nul ou ${labels.away}`], ["dc12", "Pas de match nul"],
  ];
  for (const [k, label] of markets) {
    const odd = odds[k], p = model[k];
    if (!odd || p == null) continue;
    const edge = (p / 100) * odd - 1;
    if (edge >= 0.08 && p >= 20) out.push({ market: label, odd, prob: p, implied: Math.round(100 / odd), edge: Math.round(edge * 100), big: odd >= 3 });
  }
  return out.sort((a, b) => b.edge - a.edge);
}
