import { getStore } from "@netlify/blobs";

/* Cotes tennis complètes : OddsPapi (oddspapi.io), 300+ bookmakers dont les français (Winamax, Unibet, NetBet, PokerStars, Bwin, ZEbet,
   Genybet, Feelingbet) et Pinnacle. Une requête /odds = TOUS les marchés de TOUS les bookmakers d'un match (vainqueur, jeux, handicaps,
   1er set, score en sets, tie-break…), soit des milliers de cotes.
   Formule gratuite : 250 requêtes par mois → au plus ODDSPAPI_DAILY requêtes par jour (7 par défaut) et arrêt à ODDSPAPI_MONTHLY (240).
   Clé : ODDSPAPI_KEY dans Netlify. */

const BASE = "https://api.oddspapi.io/v4";
const TENNIS = 12;
const key = () => (process.env.ODDSPAPI_KEY || "").trim();
export const papiEnabled = () => !!key();
const st = () => getStore("oddspapi");
const DAILY = () => Number(process.env.ODDSPAPI_DAILY || 7);
const MONTHLY = () => Number(process.env.ODDSPAPI_MONTHLY || 240);
const utcDay = () => new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastCall = 0;

async function usage() { return (await st().get("use", { type: "json" })) || {}; }
async function canCall() {
  const u = await usage(), d = utcDay(), m = d.slice(0, 7);
  const month = Object.entries(u).filter(([k]) => k.startsWith(m)).reduce((s, [, v]) => s + v, 0);
  return (u[d] || 0) < DAILY() && month < MONTHLY();
}
async function call(path, params = {}) {
  const u = new URL(BASE + path);
  for (const [k, v] of Object.entries({ ...params, apiKey: key() })) if (v != null) u.searchParams.set(k, String(v));
  const wait = 2100 - (Date.now() - lastCall);
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  const r = await fetch(u);
  const use = await usage(), d = utcDay();
  use[d] = (use[d] || 0) + 1;
  for (const k of Object.keys(use)) if (k < new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10)) delete use[k];
  await st().setJSON("use", use);
  if (!r.ok) { const t = await r.text().catch(() => ""); throw new Error(`OddsPapi ${r.status} ${t.slice(0, 160)}`); }
  return r.json();
}

/* ---------- Noms ---------- */
const words = (n) => String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[\s.,\-'/]+/).filter((w) => w.length > 1);
const lastOf = (n) => { const s = String(n || ""); return s.includes(",") ? words(s.split(",")[0]).pop() : words(s).pop(); };
const has = (full, name) => { const ln = lastOf(name); return !!ln && words(full).includes(ln); };

/* ---------- Marchés ---------- */
async function marketDefs() {
  const c = await st().get("markets", { type: "json" });
  if (c && c.t + 30 * 864e5 > Date.now() && Object.keys(c.m || {}).length) return c.m;
  if (!(await canCall())) return c?.m || {};
  try {
    const all = await call("/markets", { language: "en" });
    const m = {};
    for (const x of Array.isArray(all) ? all : []) if (x.sportId === TENNIS) m[x.marketId] = { n: x.marketName, h: x.handicap ?? 0, p: x.period ?? "", t: x.marketType ?? "", pp: !!x.playerProp, o: Object.fromEntries((x.outcomes || []).map((o) => [o.outcomeId, o.outcomeName])) };
    await st().setJSON("markets", { t: Date.now(), m });
    return m;
  } catch (e) { await st().setJSON("lastError", { t: Date.now(), e: e.message }); return c?.m || {}; }
}
const fmtL = (x) => String(Math.abs(Number(x)));
/** Traduit un marché OddsPapi + une issue en clé de nos marchés (t1, go:21.5, h1:-3.5, fs1, ss:2-0, tb:1…) ; null si non utilisé. */
function ourKey(def, outName, p1, p2) {
  if (!def || def.pp) return null;
  const n = `${def.n} ${def.t}`.toLowerCase(), per = String(def.p).toLowerCase(), o = String(outName || "").toLowerCase().trim(), h = Number(def.h) || 0;
  const firstSet = /(^|\W)(p1|s1|set ?1|1st set|first set)(\W|$)/.test(per) || /1st set|first set|set 1/.test(n);
  const whole = !firstSet && (!per || /result|full|match|ft|^ot$|incl/.test(per));
  if (/player|ace|double fault|break point|odd|even|exact games|race/.test(n)) return null;
  const side = o === "1" || o === "home" || (p1 && has(outName, p1)) ? 1 : o === "2" || o === "away" || (p2 && has(outName, p2)) ? 2 : 0;
  // Score en sets
  if (/set/.test(n) && /(correct|exact|score|betting)/.test(n) && whole) {
    const sc = /^(\d)\s*[-:]\s*(\d)$/.exec(o);
    return sc ? `ss:${sc[1]}-${sc[2]}` : null;
  }
  // Tie-break dans le match
  if (/tie.?break/.test(n) && whole && !/total|number/.test(n)) return o === "yes" ? "tb:1" : o === "no" ? "tb:0" : null;
  // Total de jeux du match
  if (/total/.test(n) && /game/.test(n) && whole && !/set|player|home|away|participant|team/.test(n)) {
    if (!h) return null;
    return /^over|^o$|\+/.test(o) ? `go:${fmtL(h)}` : /^under|^u$|-/.test(o) ? `gu:${fmtL(h)}` : null;
  }
  // Handicap de jeux (ligne donnée pour le joueur 1)
  if (/handicap|spread/.test(n) && /game/.test(n) && whole) {
    if (!h || !side) return null;
    const line = side === 1 ? h : -h;
    return `h${side}:${line < 0 ? "-" : "+"}${fmtL(line)}`;
  }
  // Vainqueur du match / du 1er set (2 issues, sans handicap)
  if (/winner|moneyline|match result|to win|^1x2|result/.test(n) && !h && !/handicap|total|over|under|score|exact|tie/.test(n) && side) {
    if (firstSet) return `fs${side}`;
    if (whole) return `t${side}`;
  }
  return null;
}

/* ---------- Bookmakers ---------- */
const FR = /(winamax|betclic|unibet|pmu|parions|zebet|bwin|pokerstars|genybet|netbet|feelingbet|vbet|olybet|barriere)/i;
const isFr = (slug) => FR.test(slug) && /(^|[-._])fr($|[-._])/i.test(slug);
const nice = (slug) => { const b = String(slug).replace(/[-._]fr$/i, "").replace(/[-_.]/g, " "); return { winamax: "Winamax", betclic: "Betclic", unibet: "Unibet", pmu: "PMU", zebet: "ZEbet", bwin: "Bwin", pokerstars: "PokerStars", genybet: "Genybet", netbet: "NetBet", feelingbet: "Feelingbet", vbet: "Vbet", olybet: "Olybet" }[b.toLowerCase()] || b; };
const weight = (slug) => (/pinnacle/i.test(slug) ? 3 : /betfair|matchbook|sbobet|singbet/i.test(slug) ? 2 : 1);

/** Résumé d'un match : pour chaque marché, meilleure cote française et consensus de tous les bookmakers (marge retirée). */
function summarize(odds, defs, n1, n2) {
  const swap = odds.participant1Name && n1 && !has(odds.participant1Name, n1) && has(odds.participant1Name, n2);
  const p1 = swap ? n2 : n1, p2 = swap ? n1 : n2; // noms dans l'ordre d'OddsPapi
  const flip = (k) => (!swap ? k : k.replace(/^t(\d)/, (_, s) => "t" + (3 - s)).replace(/^fs(\d)/, (_, s) => "fs" + (3 - s)).replace(/^h(\d)/, (_, s) => "h" + (3 - s)).replace(/^ss:(\d)-(\d)/, "ss:$2-$1"));
  const acc = {}, best = {}, unknown = new Set();
  let books = 0, prices = 0;
  for (const [slug, b] of Object.entries(odds.bookmakerOdds || {})) {
    if (!b || b.suspended || b.bookmakerIsActive === false) continue;
    books++;
    for (const [mid, mk] of Object.entries(b.markets || {})) {
      const def = defs[mid];
      const legs = [];
      for (const [oid, oc] of Object.entries(mk.outcomes || {})) {
        const pl = oc.players?.["0"] || Object.values(oc.players || {})[0];
        if (!pl || pl.active === false || !(pl.price > 1)) continue;
        prices++;
        const k = def ? ourKey(def, def.o?.[oid] ?? pl.playerName ?? oid, p1, p2) : null;
        if (!def) unknown.add(mid);
        legs.push({ k: k && flip(k), price: pl.price });
      }
      if (legs.length < 2) continue;
      const s = legs.reduce((a, l) => a + 1 / l.price, 0);
      const okMargin = s > 0.97 && s < 1.2 && legs.length <= 6;
      for (const l of legs) {
        if (!l.k) continue;
        if (okMargin) { const w = weight(slug); (acc[l.k] ||= { p: 0, w: 0, n: 0 }); acc[l.k].p += (w * (100 / l.price)) / s; acc[l.k].w += w; acc[l.k].n++; }
        if (isFr(slug) && (!best[l.k] || l.price > best[l.k].odd)) best[l.k] = { odd: l.price, book: nice(slug) };
      }
    }
  }
  const out = {};
  for (const [k, a] of Object.entries(acc)) out[k] = { cons: Math.round((a.p / a.w) * 10) / 10, n: a.n, odd: best[k]?.odd || null, book: best[k]?.book || null };
  for (const [k, b] of Object.entries(best)) out[k] ||= { cons: null, n: 0, odd: b.odd, book: b.book };
  return { t: Date.now(), books, prices, markets: out, unknown: [...unknown].slice(0, 20) };
}

/** Ajoute aux matchs ATP du jour (programmés) toutes les cotes OddsPapi : m.papi = { markets: { clé: { odd, book, cons, n } } }.
    Économe : une liste de matchs par jour, puis un relevé par match (les plus proches d'abord), gardé 4 h. */
export async function attachPapi(rows, budgetMs = 9000) {
  if (!papiEnabled() || !rows?.length) return rows;
  const t0 = Date.now();
  const sched = rows.filter((m) => m.st === "scheduled" && m.n1 && m.n2);
  if (!sched.length) return rows;
  const day = utcDay();
  let fx = await st().get("fx:" + day, { type: "json" });
  const defs = await marketDefs();
  if ((!fx || (fx.t + 6 * 3600e3 < Date.now() && fx.refreshes < 2)) && (await canCall())) {
    try {
      const from = new Date(Date.now() - 2 * 3600e3).toISOString().slice(0, 19) + "Z", to = new Date(Date.now() + 40 * 3600e3).toISOString().slice(0, 19) + "Z";
      const list = await call("/fixtures", { sportId: TENNIS, from, to, hasOdds: true, language: "en" });
      fx = { t: Date.now(), refreshes: (fx?.refreshes || 0) + 1, list: (Array.isArray(list) ? list : []).filter((f) => !/double/i.test(`${f.tournamentName} ${f.categoryName}`) && !String(f.participant1Name).includes("/")).map((f) => ({ id: f.fixtureId, a: f.participant1Name, b: f.participant2Name, at: f.startTime, tn: f.tournamentName, st: f.statusId })) };
      await st().setJSON("fx:" + day, fx);
    } catch (e) { await st().setJSON("lastError", { t: Date.now(), e: e.message }); }
  }
  const list = fx?.list || [];
  const find = (m) => list.find((f) => (has(f.a, m.n1) && has(f.b, m.n2)) || (has(f.a, m.n2) && has(f.b, m.n1)));
  const targets = sched.map((m) => ({ m, f: find(m) })).filter((x) => x.f).sort((a, b) => String(a.m.d || a.f.at).localeCompare(String(b.m.d || b.f.at)));
  for (const { m, f } of targets) {
    let c = await st().get("o:" + f.id, { type: "json" });
    const fresh = c && c.t + 4 * 3600e3 > Date.now();
    if (!fresh && Date.now() - t0 < budgetMs - 3000 && (await canCall())) {
      try {
        const o = await call("/odds", { fixtureId: f.id, oddsFormat: "decimal", language: "en" });
        c = summarize(o, defs, m.n1, m.n2);
        await st().setJSON("o:" + f.id, c);
      } catch (e) { await st().setJSON("lastError", { t: Date.now(), e: e.message }); }
    }
    if (c?.markets) m.papi = c;
  }
  return rows;
}

/** État pour la page /api/health. */
export async function papiStatus() {
  if (!papiEnabled()) return { cle: false };
  const u = await usage(), d = utcDay();
  const month = Object.entries(u).filter(([k]) => k.startsWith(d.slice(0, 7))).reduce((s, [, v]) => s + v, 0);
  const fx = await st().get("fx:" + d, { type: "json" });
  const defs = await st().get("markets", { type: "json" });
  return { cle: true, requetes_aujourdhui: u[d] || 0, requetes_du_mois: month, limite_jour: DAILY(), limite_mois: MONTHLY(), matchs_avec_cotes: fx?.list?.length ?? null, marches_tennis_connus: defs ? Object.keys(defs.m || {}).length : 0, derniere_erreur: await st().get("lastError", { type: "json" }) };
}
export const _test = { ourKey, summarize };
