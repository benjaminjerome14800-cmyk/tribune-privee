import { bdlKey } from "./bdl-atp.mjs";
import { getStore } from "@netlify/blobs";


const BASE = "https://api.the-odds-api.com/v4";
const store = () => getStore({ name: "tennis-odds", consistency: "strong" });
export const oddsEnabled = () => !!(process.env.ODDS_API_KEY || "").trim();
const key = () => (process.env.ODDS_API_KEY || "").trim();
const BOOK_PREF = ["winamax_fr", "betclic_fr", "unibet_fr", "pmu_fr", "netbet_fr"];

async function get(path) {
  const r = await fetch(`${BASE}${path}${path.includes("?") ? "&" : "?"}apiKey=${encodeURIComponent(key())}`, { signal: AbortSignal.timeout(4000) });
  const rem = Number(r.headers.get("x-requests-remaining") ?? NaN);
  if (Number.isFinite(rem)) await store().setJSON("quota", { remaining: rem, at: Date.now() });
  if (!r.ok) throw new Error(`The Odds API : ${r.status}`);
  return r.json();
}

export async function cachedOdds(tour) {
  if (tour === "atp" && bdlKey()) return null;
  const data = oddsEnabled() && await store().get("odds-" + tour, {type:"json"});
  return data?.at > Date.now()-12*3600e3 ? data : null;
}

// Une seule tâche écrit les cotes. Le créneau est réservé avant tout appel facturé.
export async function refreshOdds(sport, now = new Date()) {
  if (!oddsEnabled()) return;
  const st = store(), slot = now.toISOString().slice(0,sport === "nba" ? 13 : 10);
  if (await st.get("slot-" + sport) === slot) return;
  await st.set("slot-" + sport, slot);
  const q = await oddsQuota();
  if (q?.remaining < 15 && q.at + 86400000 > Date.now()) return;
  if (sport === "nba") {
    const events = await get("/sports/basketball_nba/odds?regions=fr&markets=h2h,spreads,totals&oddsFormat=decimal");
    return st.setJSON("odds-nba", { at: Date.now(), events });
  }
  const sports = await get("/sports");
  const active = tour => sports.filter(s => s.active && s.key.startsWith("tennis_" + tour + "_"));
  const useBdl = !!bdlKey();
  const keys = [...(useBdl ? [] : active("atp").slice(0,2)), ...active("wta").slice(0,1)];
  const byTour = useBdl ? { wta: [] } : { atp: [], wta: [] };
  for (const {key:k} of keys) {
    const events = byTour[k.split("_")[1]];
    const list = await get(`/sports/${k}/odds?regions=fr&markets=h2h&oddsFormat=decimal`);
    for (const e of list) {
      const books = (e.bookmakers || []).map((b) => {
        const m = (b.markets || []).find((x) => x.key === "h2h");
        const o1 = m?.outcomes?.find((o) => o.name === e.home_team)?.price, o2 = m?.outcomes?.find((o) => o.name === e.away_team)?.price;
        const tot = (b.markets || []).find((x) => x.key === "totals"), spr = (b.markets || []).find((x) => x.key === "spreads");
        return o1 && o2 ? { key: b.key, title: b.title, o1, o2, totals: tot?.outcomes || null, spreads: spr?.outcomes || null } : null;
      }).filter(Boolean);
      if (books.length) events.push({ id: e.id, sport: k, home: e.home_team, away: e.away_team, commence: e.commence_time, books });
    }
  }
  for (const [tour, events] of Object.entries(byTour)) await st.setJSON("odds-" + tour, {at: Date.now(), events});
}

export async function oddsQuota() { return (await store().get("quota", { type: "json" })) || null; }

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length > 1);
function same(a, b) {
  const x = norm(a), y = norm(b);
  if (!x.length || !y.length) return false;
  const lx = x[x.length - 1], ly = y[y.length - 1];
  return (lx === ly || x.includes(ly) || y.includes(lx)) && (x[0][0] === y[0][0]);
}

/** Retrouve la cote d'un match (noms ESPN) dans le relevé. Renvoie la cote du bookmaker préféré et la meilleure cote. */
export function findOdds(data, n1, n2) {
  if (!data?.events?.length) return null;
  for (const e of data.events) {
    let flip;
    if (same(e.home, n1) && same(e.away, n2)) flip = false;
    else if (same(e.home, n2) && same(e.away, n1)) flip = true;
    else continue;
    const books = e.books.map((b) => ({ ...b, a: flip ? b.o2 : b.o1, b: flip ? b.o1 : b.o2 }));
    const pref = BOOK_PREF.map((k) => books.find((b) => b.key === k)).find(Boolean) || books[0];
    const best1 = books.reduce((m, b) => (b.a > m.a ? b : m), books[0]);
    const best2 = books.reduce((m, b) => (b.b > m.b ? b : m), books[0]);
    // Probabilité « juste » du marché : moyenne des bookmakers, marge retirée
    const fair = books.reduce((s, b) => { const i1 = 1 / b.a, i2 = 1 / b.b; return s + i1 / (i1 + i2); }, 0) / books.length;
    return { book: pref.title, o1: pref.a, o2: pref.b, best1: { odd: best1.a, book: best1.title }, best2: { odd: best2.b, book: best2.title }, market1: Math.round(fair * 100), nBooks: books.length, at: data.at, commence: e.commence, fr: true,
      totals: pref.totals ? { book: pref.title, list: pref.totals.map((o) => ({ side: o.name, line: o.point, odd: o.price })) } : null,
      spreads: pref.spreads ? { book: pref.title, list: pref.spreads.map((o) => ({ who: same(o.name, n1) ? 1 : 2, line: o.point, odd: o.price })) } : null };
  }
  return null;
}

/** Value : notre probabilité (Elo, mélangée à 40 % au marché pour rester réaliste) × cote − 1 ≥ 5 %. */
export function tennisValue(m, A, B) {
  if (!m.odds || m.prob == null || !A || !B) return null;
  const minSample = Math.min(A.w + A.l, B.w + B.l);
  if (minSample < 8) return null;
  const out = [];
  for (const side of [1, 2]) {
    const model = side === 1 ? m.prob : 100 - m.prob;
    const market = side === 1 ? m.odds.market1 : 100 - m.odds.market1;
    const p = Math.round(0.6 * model + 0.4 * market);
    const odd = side === 1 ? m.odds.o1 : m.odds.o2;
    const best = side === 1 ? m.odds.best1 : m.odds.best2;
    const ev = (p / 100) * odd - 1;
    if (ev >= 0.05 && ev <= 0.35 && p >= 25) out.push({ side, player: side === 1 ? m.n1 : m.n2, opp: side === 1 ? m.n2 : m.n1, odd, book: m.odds.book, best, model, market, prob: p, ev: Math.round(ev * 100), sample: minSample });
  }
  return out.sort((a, b) => b.ev - a.ev)[0] || null;
}
