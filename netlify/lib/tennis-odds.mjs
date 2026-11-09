import { getStore } from "@netlify/blobs";

/* Cotes tennis : The Odds API (formule gratuite « Starter », 500 crédits par mois, clé ODDS_API_KEY).
   La liste des sports est gratuite ; chaque relevé de cotes d'un tournoi coûte 1 crédit (marché vainqueur, région Europe).
   Pour tenir dans le quota : un relevé par tournoi actif toutes les 3 heures, de 7 h à 23 h, et arrêt sous 40 crédits restants. */

const BASE = "https://api.the-odds-api.com/v4";
const store = () => getStore("tennis-odds");
// Rafraîchissement : toutes les 3 h avec la formule gratuite (500 crédits/mois) ; réglable avec ODDS_TTL_MIN (ex. 30 avec une formule payante).
const TTL = Number(process.env.ODDS_TTL_MIN || 180) * 60e3;
// Bookmakers français (région « fr » : Winamax, Betclic, Unibet, PMU, NetBet) ; marchés réglables avec ODDS_MARKETS (ex. h2h,totals,spreads).
const REGIONS = process.env.ODDS_REGIONS || "fr";
const MARKETS = process.env.ODDS_MARKETS || "h2h";
export const oddsEnabled = () => !!(process.env.ODDS_API_KEY || "").trim();
const key = () => (process.env.ODDS_API_KEY || "").trim();
const BOOK_PREF = ["winamax_fr", "betclic_fr", "unibet_fr", "pmu_fr", "netbet_fr"];

async function get(path) {
  const r = await fetch(`${BASE}${path}${path.includes("?") ? "&" : "?"}apiKey=${encodeURIComponent(key())}`);
  const rem = Number(r.headers.get("x-requests-remaining"));
  if (Number.isFinite(rem)) await store().setJSON("quota", { remaining: rem, at: Date.now() });
  if (!r.ok) throw new Error(`The Odds API : ${r.status}`);
  return r.json();
}

const parisHour = () => Number(new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false }).format(new Date()));

/** Cotes de tous les matchs à venir des tournois de tennis en cours, pour un circuit. */
export async function tennisOdds(tour, { refresh = true } = {}) {
  if (!oddsEnabled()) return null;
  const st = store();
  const cache = (await st.get("odds-" + tour, { type: "json" })) || { at: 0, events: [] };
  if (!refresh || cache.at + TTL > Date.now() || parisHour() < 7) return cache;
  const q = await st.get("quota", { type: "json" });
  if (q && q.remaining < 40 && q.at + 24 * 3600e3 > Date.now()) return cache;
  try {
    const sports = await get("/sports"); // gratuit
    const keys = sports.filter((s) => s.active && s.key.startsWith(`tennis_${tour}_`)).map((s) => s.key).slice(0, 3);
    const events = [];
    for (const k of keys) {
      const list = await get(`/sports/${k}/odds?regions=${REGIONS}&markets=${MARKETS}&oddsFormat=decimal`);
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
    const data = { at: Date.now(), events };
    await st.setJSON("odds-" + tour, data);
    return data;
  } catch {
    cache.at = Date.now() - TTL + 30 * 60e3; // nouvel essai dans 30 min
    await st.setJSON("odds-" + tour, cache);
    return cache;
  }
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
