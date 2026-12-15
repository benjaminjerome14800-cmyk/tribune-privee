import { getStore } from "@netlify/blobs";
import { cachedOdds, findOdds, tennisValue, oddsEnabled } from "./tennis-odds.mjs";

/* Tennis gratuit : flux public d'ESPN (sans clé). Donne tous les matchs de la saison avec le score set par set
   (tie-breaks compris), les matchs du jour en direct, le classement ATP/WTA (top 150) et les photos des joueurs.
   Il ne donne PAS les stats au service (aces, % de 1re balle, balles de break) : on ne les invente pas.
   À partir des scores, on calcule : bilan par surface, % de jeux et de sets gagnés, tie-breaks, sets décisifs,
   retours après avoir perdu le 1er set, bilan selon le niveau de l'adversaire, forme, et un classement Elo
   (général et par surface) qui donne une probabilité de victoire pour chaque match. */

const API = "https://site.api.espn.com/apis/site/v2/sports/tennis";
const store = () => getStore("tennis-espn");
const KEY = "season-" + new Date().getUTCFullYear();
const GROUP = { atp: "mens-singles", wta: "womens-singles" };
export const espnAllowed = () => process.env.TENNIS_ESPN !== "off";
export const photoUrl = (id) => `https://a.espncdn.com/i/headshots/tennis/players/full/${id}.png`;

const parisDay = (d = new Date()) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(d);
const addDays = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/* ----- Surface d'après le nom du tournoi (ESPN ne la donne pas) ----- */
const CLAY = /roland|garros|french open|monte|madrid|internazionali|italian|rome|roma|barcelona|godo|hamburg|gstaad|kitzb|umag|croatia open|bastad|nordea|swedish|estoril|munich|bmw open|geneva|gonet|lyon|houston|clay court|marrakech|hassan|argentina open|buenos aires|rio open|rio de janeiro|chile|santiago|bucharest|tiriac|cordoba|bogota|colsanitas|rabat|lalla|strasbourg|charleston|credit one|prague|parma|palermo|iasi|bad gastein|lausanne|budapest|warsaw|rouen|saint-malo|oeiras|bol |makarska|austrian|generali|portugal open|serbia open|belgrade|mutua|catalunya/i;
const GRASS = /wimbledon|queen|cinch|hsbc champ|halle|terra wortmann|hertogenbosch|libema|eastbourne|rothesay|lexus|mallorca|boss open|berlin|bad homburg|nottingham|birmingham|ilkley|newport|hall of fame|infosys/i;
export function surfaceOf(name, date) {
  const n = String(name || "");
  const m = Number(String(date || "").slice(5, 7));
  if (/stuttgart|porsche/i.test(n)) return m === 6 ? "Grass" : "Clay";
  if (GRASS.test(n) && (m >= 6 && m <= 7)) return "Grass";
  if (CLAY.test(n)) return "Clay";
  return "Hard";
}

async function getJson(url, ms = 6000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal }); if (!r.ok) throw new Error("ESPN " + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}

const STATE = { STATUS_FINAL: "F", STATUS_RETIRED: "R", STATUS_WALKOVER: "W", STATUS_CANCELED: "C", STATUS_POSTPONED: "C" };
function compact(ev, c) {
  const [x, y] = [...c.competitors].sort((a, b) => (a.order || 0) - (b.order || 0));
  if (!x?.id || !y?.id || !Number.isFinite(Date.parse(c.date || c.startDate))) return null;
  const st = c.status?.type || {};
  const s = STATE[st.name] || (st.state === "in" ? "L" : st.state === "post" ? "F" : "P");
  const sets = (x.linescores || []).map((l, i) => { const o = (y.linescores || [])[i] || {}; return [l.value ?? null, o.value ?? null, l.tiebreak ?? null, o.tiebreak ?? null]; })
    .filter((z) => z[0] != null && z[1] != null);
  return {
    id: c.id, d: c.date || c.startDate, ev: ev.name, evId: ev.id, s: surfaceOf(ev.name, c.date || ev.date), r: c.round?.displayName || "",
    bo: c.format?.regulation?.periods === 5 ? 5 : 3, st: s,
    a: x.id, b: y.id, w: x.winner ? "a" : y.winner ? "b" : null, sets, court: c.venue?.court || "",
  };
}

/** Récupère un jour pour les deux circuits et l'ajoute à la saison. */
async function fetchDay(season, ymd) {
  const date = ymd.replaceAll("-", "");
  const res = await Promise.allSettled(["atp", "wta"].map((t) => getJson(`${API}/${t}/scoreboard?dates=${date}`)));
  let ok = false;
  for (const r of res) {
    if (r.status !== "fulfilled") continue;
    ok = true;
    for (const ev of r.value.events || []) for (const g of ev.groupings || []) {
      const tour = g.grouping?.slug === GROUP.atp ? "atp" : g.grouping?.slug === GROUP.wta ? "wta" : null;
      if (!tour) continue;
      for (const c of g.competitions || []) {
        const m = compact(ev, c);
        if (!m) continue;
        season[tour][m.id] = m;
        for (const p of c.competitors) if (p.athlete) season.players[p.id] = { n: p.athlete.displayName || p.athlete.fullName, f: p.athlete.flag?.alt || "", fl: p.athlete.flag?.href || "" };
      }
    }
  }
  if (ok) season.fetched[ymd] = Date.now();
  return ok;
}

async function rankings(tour) {
  const j = await getJson(`${API}/${tour}/rankings`);
  const list = j.rankings?.[0]?.ranks || [];
  return list.map((r) => ({ id: String(r.athlete?.id), rank: r.current, prev: r.previous, points: r.points, trend: r.trend, name: r.athlete?.displayName, flag: r.athlete?.flagAltText || "", ioc: r.athlete?.citizenshipCountry || "", age: r.athlete?.age || null, photo: r.athlete?.headshot || photoUrl(r.athlete?.id) }));
}

export async function loadSeason() {
  const s = await store().get(KEY, { type: "json" });
  return s || { atp: {}, wta: {}, players: {}, fetched: {}, ranks: {}, rankAt: 0 };
}

/** Avance le chargement de la saison dans le temps imparti (appelé par la tâche planifiée et à la visite). */
export async function syncSeason(budgetMs = 7000, { todayOnly = false } = {}) {
  const t0 = Date.now();
  const season = await loadSeason();
  const today = parisDay();
  const start = `${today.slice(0, 4)}-01-01`;
  let changed = false;
  // 1. Aujourd'hui (et hier) : rafraîchis toutes les 3 minutes pour le direct
  for (const d of [today, addDays(today, -1)]) {
    if ((season.fetched[d] || 0) + 3 * 60e3 < Date.now()) { if (await fetchDay(season, d).catch(() => false)) changed = true; }
  }
  // 2. Classements : une fois par jour
  if (!todayOnly && season.rankAt + 24 * 3600e3 < Date.now()) {
    for (const t of ["atp", "wta"]) { try { season.ranks[t] = await rankings(t); changed = true; } catch {} }
    season.rankAt = Date.now();
  }
  // 3. Saison : un jour sur trois depuis le 1er janvier (chaque requête renvoie tout le tournoi en cours),
  //    les 15 derniers jours étant revus toutes les 6 heures.
  if (!todayOnly) {
    const todo = [];
    for (let d = start; d < today; d = addDays(d, 3)) {
      const recent = d >= addDays(today, -15);
      const at = season.fetched[d] || 0;
      if (!at || (recent && at + 6 * 3600e3 < Date.now())) todo.push(d);
    }
    for (let i = 0; i < Math.min(8, todo.length) && Date.now() - t0 < budgetMs; i += 4) {
      const res = await Promise.all(todo.slice(i, i + 4).map((d) => fetchDay(season, d).catch(() => false)));
      if (res.some(Boolean)) changed = true;
    }
  }
  if (changed) await store().setJSON(KEY, season);
  return season;
}

export function progress(season) {
  const today = parisDay();
  let total = 0, done = 0;
  for (let d = `${today.slice(0, 4)}-01-01`; d < today; d = addDays(d, 3)) { total++; if (season.fetched[d]) done++; }
  return { total, done, complete: done >= total };
}

/* ----- Calculs ----- */
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
const clamp = (v) => Math.max(0, Math.min(100, Math.round(v)));
const kFactor = (n) => 250 / Math.pow(n + 5, 0.4);
export const eloProb = (ea, eb) => 1 / (1 + Math.pow(10, (eb - ea) / 400));
const scoreTxt = (sets, flip) => sets.map(([x, y, tx, ty]) => { const [a, b, ta, tb] = flip ? [y, x, ty, tx] : [x, y, tx, ty]; return `${a}-${b}${ta != null && tb != null ? `(${Math.min(ta, tb)})` : ""}`; }).join(" ");

export function buildTour(season, tour) {
  const all = Object.values(season[tour] || {}).sort((x, y) => String(x.d).localeCompare(String(y.d)));
  const ranks = season.ranks?.[tour] || [];
  const rankOf = Object.fromEntries(ranks.map((r) => [r.id, r]));
  const P = {};
  const get = (id) => (P[id] ||= { id, w: 0, l: 0, surf: {}, gW: 0, gL: 0, sW: 0, sL: 0, tb: [0, 0], dec: [0, 0], comeback: [0, 0], lead: [0, 0], tiers: { top10: [0, 0], top50: [0, 0], rest: [0, 0] }, recent: [], elo: 1500, n: 0, eloS: {}, nS: {}, eloHist: [] });
  const done = all.filter((m) => (m.st === "F" || m.st === "R") && m.w);
  for (const m of done) {
    const A = get(m.a), B = get(m.b);
    const aWon = m.w === "a";
    // Elo général et par surface (calculé avant de compter le match)
    const pa = eloProb(A.elo, B.elo);
    const ka = kFactor(A.n), kb = kFactor(B.n);
    A.elo += ka * ((aWon ? 1 : 0) - pa); B.elo += kb * ((aWon ? 0 : 1) - (1 - pa)); A.n++; B.n++;
    const sa = A.eloS[m.s] ?? 1500, sb = B.eloS[m.s] ?? 1500, psa = eloProb(sa, sb);
    A.eloS[m.s] = sa + kFactor(A.nS[m.s] || 0) * ((aWon ? 1 : 0) - psa); B.eloS[m.s] = sb + kFactor(B.nS[m.s] || 0) * ((aWon ? 0 : 1) - (1 - psa));
    A.nS[m.s] = (A.nS[m.s] || 0) + 1; B.nS[m.s] = (B.nS[m.s] || 0) + 1;
    for (const [p, o, won, side] of [[A, B, aWon, 0], [B, A, !aWon, 1]]) {
      won ? p.w++ : p.l++;
      const sf = (p.surf[m.s] ||= [0, 0]); won ? sf[0]++ : sf[1]++;
      const or = rankOf[o.id]?.rank;
      const tier = or && or <= 10 ? "top10" : or && or <= 50 ? "top50" : "rest";
      won ? p.tiers[tier][0]++ : p.tiers[tier][1]++;
      if (m.st === "F") {
        let setsW = 0, setsL = 0;
        m.sets.forEach(([x, y, tx, ty], i) => {
          const [g, h] = side ? [y, x] : [x, y];
          p.gW += g; p.gL += h;
          if (g > h) setsW++; else if (h > g) setsL++;
          if (tx != null && ty != null) { (g > h) ? p.tb[0]++ : p.tb[1]++; }
        });
        p.sW += setsW; p.sL += setsL;
        const n = m.sets.length;
        if (n === m.bo) won ? p.dec[0]++ : p.dec[1]++; // match allé au set décisif
        const first = m.sets[0]; if (first) { const [g, h] = side ? [first[1], first[0]] : [first[0], first[1]]; if (g < h) { p.comeback[1]++; if (won) p.comeback[0]++; } else if (g > h) { p.lead[1]++; if (won) p.lead[0]++; } }
      }
      p.recent.push({ d: String(m.d).slice(0, 10).replaceAll("-", ""), t: m.ev, s: m.s, r: m.r, sc: scoreTxt(m.sets, side === 1) + (m.st === "R" ? " ab." : ""), opp: "e" + o.id, oppName: season.players[o.id]?.n || "", won });
      p.eloHist.push(Math.round(p.elo));
    }
  }
  // Indices 0-100 (honnêtes : uniquement à partir des scores)
  const list = Object.values(P).filter((p) => p.w + p.l >= 1);
  const ranked = list.filter((p) => p.w + p.l >= 8).map((p) => p.elo).sort((a, b) => a - b);
  const pctile = (e) => (ranked.length ? Math.round((ranked.filter((x) => x < e).length / ranked.length) * 100) : 50);
  const surfIdx = (p, k) => { const s = p.surf[k]; return s ? clamp(((s[0] + 1) / (s[0] + s[1] + 2)) * 100) : null; };
  const players = list.map((p) => {
    const info = season.players[p.id] || {};
    const r = rankOf[p.id];
    const recent = p.recent.slice(-15).reverse();
    const last10 = recent.slice(0, 10);
    const surf = {};
    for (const [k, [w, l]] of Object.entries(p.surf)) surf[k] = { w, l, pct: pct(w, w + l) };
    const gPct = p.gW + p.gL ? (p.gW / (p.gW + p.gL)) * 100 : null;
    const cl = p.tb[0] + p.dec[0], cn = p.tb[0] + p.tb[1] + p.dec[0] + p.dec[1];
    const elo30 = p.eloHist.length > 10 ? p.eloHist[p.eloHist.length - 11] : 1500;
    return {
      id: "e" + p.id, espnId: p.id, name: r?.name || info.n || "", ioc: r?.ioc || "", country: r?.flag || info.f || "", flag: info.fl || "",
      photo: r?.photo || photoUrl(p.id), age: r?.age || null, hand: "",
      rank: r?.rank || null, points: r?.points || null, movement: r && r.prev ? r.prev - r.rank : null,
      w: p.w, l: p.l, winPct: pct(p.w, p.w + p.l), surf,
      vsTop10: { w: p.tiers.top10[0], l: p.tiers.top10[1] },
      tiers: Object.fromEntries(Object.entries(p.tiers).map(([k, [w, l]]) => [k, { w, l, pct: pct(w, w + l) }])),
      games: gPct == null ? null : Math.round(gPct * 10) / 10, sets: pct(p.sW, p.sW + p.sL),
      tb: { w: p.tb[0], l: p.tb[1], pct: pct(p.tb[0], p.tb[0] + p.tb[1]) },
      dec: { w: p.dec[0], l: p.dec[1], pct: pct(p.dec[0], p.dec[0] + p.dec[1]) },
      comeback: { w: p.comeback[0], n: p.comeback[1], pct: pct(p.comeback[0], p.comeback[1]) },
      lead: { w: p.lead[0], n: p.lead[1], pct: pct(p.lead[0], p.lead[1]) },
      elo: Math.round(p.elo), eloS: Object.fromEntries(Object.entries(p.eloS).map(([k, v]) => [k, Math.round(v)])), nS: p.nS, eloTrend: Math.round(p.elo - elo30),
      idx: {
        domination: gPct == null ? null : clamp(((gPct - 40) / 20) * 100),
        clutch: cn ? clamp(((cl + 1) / (cn + 2)) * 100) : null,
        forme: last10.length ? clamp(((last10.filter((m) => m.won).length + 1) / (last10.length + 2)) * 100) : null,
        global: pctile(p.elo),
        Hard: surfIdx(p, "Hard"), Clay: surfIdx(p, "Clay"), Grass: surfIdx(p, "Grass"),
      },
      form: last10.slice().reverse().map((m) => (m.won ? "V" : "D")).join(""),
      serve: null, recent,
    };
  });
  // Joueurs classés sans match dans les données : affichés quand même dans le classement
  const seen = new Set(players.map((p) => p.espnId));
  for (const r of ranks) if (!seen.has(r.id)) players.push({ id: "e" + r.id, espnId: r.id, name: r.name, ioc: r.ioc, country: r.flag, photo: r.photo, age: r.age, rank: r.rank, points: r.points, movement: r.prev ? r.prev - r.rank : null, w: 0, l: 0, winPct: null, surf: {}, vsTop10: { w: 0, l: 0 }, tiers: {}, games: null, sets: null, tb: {}, dec: {}, comeback: {}, lead: {}, elo: null, eloS: {}, nS: {}, idx: {}, form: "", serve: null, recent: [] });
  players.sort((a, b) => (a.rank || 9999) - (b.rank || 9999) || (b.elo || 0) - (a.elo || 0));
  return { players, done };
}

/** Probabilité de victoire de A contre B sur une surface (Elo général et Elo de la surface, moitié-moitié). */
export function matchProb(A, B, surface) {
  if (!A?.elo || !B?.elo) return null;
  const sa = A.nS?.[surface] >= 3 ? A.eloS[surface] : A.elo, sb = B.nS?.[surface] >= 3 ? B.eloS[surface] : B.elo;
  return Math.round(eloProb((A.elo + sa) / 2, (B.elo + sb) / 2) * 100);
}

/** Format attendu par la page Tennis (même structure que les autres sources). */
export async function espnTour(tour, { refresh = true } = {}) {
  const season = refresh ? await syncSeason(2500, {todayOnly:true}) : await loadSeason();
  const { players, done } = buildTour(season, tour);
  const byEspn = Object.fromEntries(players.map((p) => [p.espnId, p]));
  const today = parisDay();
  const nm = (id) => season.players[id]?.n || byEspn[id]?.name || "";
  const odds = await cachedOdds(tour).catch(() => null);
  const soon = Date.now() + 36 * 3600e3;
  const toRow = (m) => {
    const A = byEspn[m.a], B = byEspn[m.b];
    const row = {
      source: "espn", id: m.id, t: m.ev, s: m.s, r: m.r, d: m.d, sets: m.sets, bestOf: m.bo, court: m.court,
      st: m.st === "L" ? "in_progress" : m.st === "P" ? "scheduled" : "final", live: m.st === "L",
      p1: "e" + m.a, p2: "e" + m.b, n1: nm(m.a), n2: nm(m.b), ph1: A?.photo || photoUrl(m.a), ph2: B?.photo || photoUrl(m.b), r1: A?.rank || null, r2: B?.rank || null,
      w: m.w === "a" ? "e" + m.a : m.w === "b" ? "e" + m.b : null, sc: scoreTxt(m.sets) + (m.st === "R" ? " ab." : ""),
      prob: matchProb(A, B, m.s), day: parisDay(new Date(m.d)),
    };
    if (m.st === "P" || m.st === "L") { row.odds = findOdds(odds, row.n1, row.n2); row.value = m.st === "P" ? tennisValue(row, A, B) : null; }
    return row;
  };
  const todayM = Object.values(season[tour] || {})
    .filter((m) => m.st === "L" || (parisDay(new Date(m.d)) === today && m.st !== "W" && m.st !== "C") || (m.st === "P" && Date.parse(m.d) > Date.now() && Date.parse(m.d) < soon))
    .sort((a, b) => (b.st === "L") - (a.st === "L") || (a.st === "P") - (b.st === "P") || String(a.d).localeCompare(String(b.d)))
    .map(toRow);
  const evs = {};
  for (const m of Object.values(season[tour] || {})) { const e = (evs[m.evId] ||= { id: m.evId, name: m.ev, surface: m.s, start: m.d, end: m.d }); if (m.d < e.start) e.start = m.d; if (m.d > e.end) e.end = m.d; }
  const tournaments = Object.values(evs).map((e) => ({ ...e, start: parisDay(new Date(e.start)), end: parisDay(new Date(e.end)) })).sort((a, b) => a.start.localeCompare(b.start));
  const pg = progress(season);
  return {
    tour, source: "espn", official: true, manual: false, matchesTier: true, seasonComplete: pg.complete, progress: pg,
    matchesCount: done.length, lastMatch: null, rankingDate: season.rankAt ? parisDay(new Date(season.rankAt)) : null,
    tournaments: tournaments.filter((t) => t.end >= addDays(today, -1)).slice(0, 12), players, today: todayM.slice(0, 80), oddsOn: oddsEnabled(), oddsAt: odds?.at || null,
    values: todayM.filter((m) => m.value && m.st === "scheduled").map((m) => ({ tour, id: m.id, t: m.t, s: m.s, r: m.r, d: m.d, p1: m.p1, p2: m.p2, ph1: m.ph1, ph2: m.ph2, n1: m.n1, n2: m.n2, ...m.value })).sort((a, b) => b.ev - a.ev),
    h2hMatches: done.map((m) => [String(m.d).slice(0, 10).replaceAll("-", ""), m.ev, m.s, m.r, scoreTxt(m.sets, m.w === "b") + (m.st === "R" ? " ab." : ""), "e" + (m.w === "a" ? m.a : m.b), "e" + (m.w === "a" ? m.b : m.a)]),
  };
}
