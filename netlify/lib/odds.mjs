import { getStore } from "@netlify/blobs";
import { api, canSpend } from "./football.mjs";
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
  const mw = bet("Match Winner"), ou = bet("Goals Over/Under"), bt = bet("Both Teams Score");
  const scorers = (bet("Anytime Goal Scorer").length ? bet("Anytime Goal Scorer") : []).map((x) => ({ name: String(x.value), odd: num(x.odd) })).filter((x) => x.odd);
  return {
    bookmaker: book.name, updated: entry.update || null,
    home: v(mw, "Home"), draw: v(mw, "Draw"), away: v(mw, "Away"),
    over25: v(ou, "Over 2.5"), under25: v(ou, "Under 2.5"), bttsYes: v(bt, "Yes"), bttsNo: v(bt, "No"),
    scorers: scorers.slice(0, 40),
  };
}

/** Cotes d'un match (cache 3 h). fetch=false : lecture du cache seulement. */
export async function getOdds(fixtureId, fetch = true) {
  const key = String(fixtureId);
  const hit = await store().get(key, { type: "json" });
  if (hit && (hit.t + 3 * 3600e3 > Date.now() || !fetch)) return hit.v;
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

/** Buts attendus et probabilités 1N2 / +2,5 / les deux marquent, à partir des bilans domicile et extérieur de la saison. */
export function matchModel(idx, homeTeam, awayTeam, league) {
  if (!homeTeam || !awayTeam) return null;
  const H = teamProfile(idx, homeTeam.id), A = teamProfile(idx, awayTeam.id);
  if (H.all.p < 3 || A.all.p < 3) return null;
  const avg = leagueAvg(idx, league);
  const h = H.home.p >= 3 ? H.home : H.all, a = A.away.p >= 3 ? A.away : A.all;
  const lh = Math.max(0.2, Math.min(4, (h.gfAvg / avg) * (a.gaAvg / avg) * avg * 1.0));
  const la = Math.max(0.2, Math.min(4, (a.gfAvg / avg) * (h.gaAvg / avg) * avg * 1.0));
  let p1 = 0, pX = 0, p2 = 0, o25 = 0, btts = 0;
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const p = pois(i, lh) * pois(j, la);
    if (i > j) p1 += p; else if (i === j) pX += p; else p2 += p;
    if (i + j > 2.5) o25 += p;
    if (i > 0 && j > 0) btts += p;
  }
  const r = (x) => Math.round(x * 100);
  return { xgHome: Math.round(lh * 100) / 100, xgAway: Math.round(la * 100) / 100, home: r(p1), draw: r(pX), away: r(p2), over25: r(o25), under25: 100 - r(o25), bttsYes: r(btts), bttsNo: 100 - r(btts), sample: Math.min(H.all.p, A.all.p) };
}

/** Écarts entre notre estimation et la cote : là où le bookmaker paie plus que ce que nos chiffres suggèrent. */
export function valueSpots(model, odds, labels) {
  if (!model || !odds || model.sample < 6) return []; // pas d'écart signalé tant que l'échantillon est trop petit
  const out = [];
  const markets = [
    ["home", `Victoire ${labels.home}`], ["draw", "Match nul"], ["away", `Victoire ${labels.away}`],
    ["over25", "Plus de 2,5 buts"], ["under25", "Moins de 2,5 buts"], ["bttsYes", "Les deux équipes marquent"], ["bttsNo", "Une équipe ne marque pas"],
  ];
  for (const [k, label] of markets) {
    const odd = odds[k], p = model[k];
    if (!odd || p == null) continue;
    const edge = (p / 100) * odd - 1;
    if (edge >= 0.08 && p >= 20) out.push({ market: label, odd, prob: p, implied: Math.round(100 / odd), edge: Math.round(edge * 100), big: odd >= 3 });
  }
  return out.sort((a, b) => b.edge - a.edge);
}
