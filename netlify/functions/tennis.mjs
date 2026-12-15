import { getStore } from "@netlify/blobs";
import { json, guard, readBody, newId, listAll, clip } from "../lib/core.mjs";
import { espnTour, matchProb, espnAllowed, loadSeason } from "../lib/espn-tennis.mjs";
import { atpEngine, predict, tennisFairMarkets } from "../lib/tennis-model.mjs";
import { bdlKey, headToHead, loadAtp, roundIndex, liveAtp } from "../lib/bdl-atp.mjs";
import { matchAi, playerAi, todayBriefs } from "../lib/tennis-ai.mjs";

/* Données tennis gratuites : fichiers publics de Jeff Sackmann (Tennis Abstract), licence CC BY-NC-SA 4.0.
   Utilisation non commerciale uniquement, avec attribution : à remplacer par une source sous licence
   avant de faire payer l'accès au site. */

const SRC = {
  atp: { repo: "tennis_atp", prefix: "atp" },
  wta: { repo: "tennis_wta", prefix: "wta" },
};
const RAW = (repo, file) => `https://raw.githubusercontent.com/JeffSackmann/${repo}/master/${file}`;
const TTL = 12 * 3600e3;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

function parseCSV(text) {
  const rows = [];
  let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); cur = "";
      if (row.length > 1) rows.push(row);
      row = [];
    } else cur += c;
  }
  if (cur || row.length) { row.push(cur); if (row.length > 1) rows.push(row); }
  const head = rows.shift() || [];
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

async function getCSV(url) {
  const r = await fetch(url);
  if (r.status === 404) return [];
  if (!r.ok) throw new Error(`Source tennis indisponible (${r.status})`);
  return parseCSV(await r.text());
}

const ymd = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
const n = (v) => (v === "" || v == null ? null : Number(v));

async function build(tour) {
  const { repo, prefix } = SRC[tour];
  const y = new Date().getUTCFullYear();
  const [cur, prev, ranks] = await Promise.all([
    getCSV(RAW(repo, `${prefix}_matches_${y}.csv`)),
    getCSV(RAW(repo, `${prefix}_matches_${y - 1}.csv`)),
    getCSV(RAW(repo, `${prefix}_rankings_current.csv`)),
  ]);
  const all = [...prev, ...cur].filter((m) => m.tourney_date && m.winner_id && m.loser_id);
  const lastDate = all.reduce((m, x) => (x.tourney_date > m ? x.tourney_date : m), "00000000");
  // Fenêtre de 52 semaines avant le dernier match disponible
  const cutoff = String(Number(lastDate) - 10000);
  const matches = all.filter((m) => m.tourney_date > cutoff && !/W\/O/i.test(m.score))
    .map((m) => ({
      d: m.tourney_date, t: m.tourney_name, s: m.surface || "?", lvl: m.tourney_level, r: m.round, sc: m.score,
      w: m.winner_id, l: m.loser_id, wr: n(m.winner_rank), lr: n(m.loser_rank),
      ws: [n(m.w_ace), n(m.w_df), n(m.w_svpt), n(m.w_1stIn), n(m.w_1stWon), n(m.w_2ndWon), n(m.w_bpSaved), n(m.w_bpFaced), n(m.w_SvGms)],
      ls: [n(m.l_ace), n(m.l_df), n(m.l_svpt), n(m.l_1stIn), n(m.l_1stWon), n(m.l_2ndWon), n(m.l_bpSaved), n(m.l_bpFaced), n(m.l_SvGms)],
    }));
  const latestRankDate = ranks.reduce((m, x) => (x.ranking_date > m ? x.ranking_date : m), "");
  const rank = {};
  for (const r of ranks) if (r.ranking_date === latestRankDate) rank[r.player] = { rank: Number(r.rank), points: Number(r.points) };

  const P = {};
  const info = (id, m, side) => {
    const p = (P[id] ||= { id, name: "", ioc: "", hand: "", age: null, w: 0, l: 0, surf: {}, serve: [0, 0, 0, 0, 0, 0, 0, 0, 0], sm: 0, vsTop10: [0, 0], matches: [] });
    p.name = m[`${side}_name`] || p.name; p.ioc = m[`${side}_ioc`] || p.ioc; p.hand = m[`${side}_hand`] || p.hand;
    if (m[`${side}_age`]) p.age = Math.floor(Number(m[`${side}_age`]));
    return p;
  };
  const raw = all.filter((m) => m.tourney_date > cutoff);
  for (const m of raw) { info(m.winner_id, m, "winner"); info(m.loser_id, m, "loser"); }
  for (const m of matches) {
    for (const [id, opp, won, st, oppRank] of [[m.w, m.l, true, m.ws, m.lr], [m.l, m.w, false, m.ls, m.wr]]) {
      const p = P[id];
      if (!p) continue;
      won ? p.w++ : p.l++;
      const s = (p.surf[m.s] ||= [0, 0]);
      won ? s[0]++ : s[1]++;
      if (oppRank && oppRank <= 10) won ? p.vsTop10[0]++ : p.vsTop10[1]++;
      if (st[2]) { st.forEach((v, i) => (p.serve[i] += v || 0)); p.sm++; }
      p.matches.push({ d: m.d, t: m.t, s: m.s, r: m.r, sc: m.sc, opp, won });
    }
  }
  const players = Object.values(P).map((p) => {
    const [ace, df, svpt, in1, won1, won2, bpS, bpF] = p.serve;
    const surf = {};
    for (const [k, [w, l]] of Object.entries(p.surf)) surf[k] = { w, l, pct: pct(w, w + l) };
    p.matches.sort((a, b) => b.d.localeCompare(a.d));
    const r = rank[p.id] || {};
    return {
      id: p.id, name: p.name, ioc: p.ioc, hand: p.hand, age: p.age, rank: r.rank || null, points: r.points || null,
      w: p.w, l: p.l, winPct: pct(p.w, p.w + p.l), surf, vsTop10: { w: p.vsTop10[0], l: p.vsTop10[1] },
      form: p.matches.slice(0, 10).reverse().map((m) => (m.won ? "V" : "D")).join(""),
      serve: p.sm ? {
        first: pct(in1, svpt), firstWon: pct(won1, in1), secondWon: pct(won2, svpt - in1),
        bpSaved: pct(bpS, bpF), acesPerMatch: Math.round((ace / p.sm) * 10) / 10, dfPerMatch: Math.round((df / p.sm) * 10) / 10,
      } : null,
      recent: p.matches.slice(0, 12),
    };
  }).filter((p) => p.name && (p.rank || p.w + p.l >= 5))
    .sort((a, b) => (a.rank || 9999) - (b.rank || 9999))
    .slice(0, 300);
  const names = Object.fromEntries(Object.values(P).map((p) => [p.id, p.name]));
  for (const p of players) for (const m of p.recent) m.oppName = names[m.opp] || "";
  return {
    tour, builtAt: Date.now(), lastMatch: lastDate !== "00000000" ? ymd(lastDate) : null,
    rankingDate: latestRankDate ? ymd(latestRankDate) : null,
    players, h2hMatches: matches.map((m) => [m.d, m.t, m.s, m.r, m.sc, m.w, m.l]),
  };
}

async function data(tour) {
  const store = getStore("tennis-data");
  const hit = await store.get(tour, { type: "json" });
  if (hit && hit.builtAt + TTL > Date.now()) return hit;
  try {
    const fresh = await build(tour);
    if (fresh.players.length || !hit) await store.setJSON(tour, fresh);
    return fresh.players.length ? fresh : hit || fresh;
  } catch (e) {
    if (hit) return hit;
    throw e;
  }
}

/* Saisie manuelle par les admins, utilisée quand la source gratuite ne répond plus. */
const pctOrNull = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Math.min(100, Math.max(0, Math.round(Number(v)))));
async function manual(tour) {
  const list = (await listAll("tennis")).filter((p) => (p.tour || "ATP").toLowerCase() === tour);
  const players = list.map((p) => {
    const surf = {};
    for (const [k, v] of Object.entries({ Hard: p.surfaces?.hard, Clay: p.surfaces?.clay, Grass: p.surfaces?.grass })) if (v != null) surf[k] = { w: 0, l: 0, pct: v };
    return {
      id: p.id, name: p.name, ioc: p.ioc || "", hand: "", age: null, rank: p.rank || null, points: null,
      w: p.w || 0, l: p.l || 0, winPct: p.w + p.l ? Math.round((p.w / (p.w + p.l)) * 100) : null, surf,
      vsTop10: { w: 0, l: 0 }, form: p.form || "",
      serve: p.firstWon != null ? { first: null, firstWon: p.firstWon, secondWon: p.secondWon, bpSaved: p.bpSaved, acesPerMatch: null, dfPerMatch: null } : null,
      recent: [], notes: p.notes || "", manual: true,
    };
  }).sort((a, b) => (a.rank || 9999) - (b.rank || 9999));
  return { tour, manual: true, lastMatch: null, rankingDate: null, players, h2hMatches: [] };
}

/* BALLDONTLIE (plan gratuit) : classement officiel ATP/WTA à jour et calendrier des tournois avec surface. */
const BDL = "https://api.balldontlie.io";
const normName = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
async function bdlGet(path) {
  const r = await fetch(BDL + path, { headers: { Authorization: (process.env.BALLDONTLIE_KEY || "").trim() } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`BALLDONTLIE : ${j.error || j.message || r.status}`);
  return j;
}
async function bdl(tour) {
  if (!process.env.BALLDONTLIE_KEY) return null;
  const store = getStore("tennis-data");
  const key = "bdl-" + tour;
  const hit = await store.get(key, { type: "json" });
  if (hit && hit.builtAt + TTL > Date.now()) return hit;
  try {
    const ranks = [];
    let cursor = null;
    for (let page = 0; page < 2; page++) {
      const j = await bdlGet(`/${tour}/v1/rankings?per_page=100${cursor ? "&cursor=" + cursor : ""}`);
      ranks.push(...(j.data || []));
      cursor = j.meta?.next_cursor;
      if (!cursor) break;
    }
    const y = new Date().getUTCFullYear();
    let tournaments = [];
    try {
      const tj = await bdlGet(`/${tour}/v1/tournaments?season=${y}&per_page=100`);
      tournaments = (tj.data || []).map((t) => ({ id: t.id, name: t.name, surface: t.surface, start: t.start_date, end: t.end_date, category: t.category, location: t.location }))
        .filter((t) => t.start).sort((a, b) => a.start.localeCompare(b.start));
    } catch {}
    const latest = ranks.reduce((m, r) => (r.ranking_date > m ? r.ranking_date : m), "");
    const data = {
      builtAt: Date.now(), rankingDate: latest || null, tournaments,
      players: ranks.filter((r) => !latest || r.ranking_date === latest).map((r) => ({
        id: "b" + r.player.id, name: r.player.full_name || `${r.player.first_name} ${r.player.last_name}`,
        ioc: r.player.country_code || "", age: r.player.age || null, hand: /left/i.test(r.player.plays || "") ? "L" : /right/i.test(r.player.plays || "") ? "R" : "",
        height: r.player.height_cm || null, rank: r.rank, points: r.points, movement: r.movement ?? null,
      })).sort((a, b) => a.rank - b.rank),
    };
    if (data.players.length) await store.setJSON(key, data);
    return data.players.length ? data : hit;
  } catch (e) {
    if (hit) return hit;
    throw e;
  }
}
/* Matchs BALLDONTLIE (formule ALL-STAR) : détectés automatiquement. Sans cette formule, l'appel est refusé
   et le site reste sur le classement officiel + les fiches admin. */
const cm = (m) => ({
  id: m.id, t: m.tournament?.name || "", tid: m.tournament?.id, s: m.tournament?.surface || "?", cat: m.tournament?.category || "",
  start: m.tournament?.start_date || null, r: m.round || "", sc: m.score || "", st: m.status_state, live: !!m.is_live,
  ms: m.match_status || "", p1: m.player1?.id ? "b" + m.player1.id : null, p2: m.player2?.id ? "b" + m.player2.id : null,
  n1: m.player1?.full_name || "", n2: m.player2?.full_name || "", w: m.winner?.id ? "b" + m.winner.id : null,
  g1: m.player1_game_score || null, g2: m.player2_game_score || null,
});
async function bdlMatches(tour, tournaments) {
  if (!bdlKey()) return null;
  const store = getStore("tennis-data");
  const key = "bdlm-" + tour;
  const y = new Date().getUTCFullYear();
  let d = (await store.get(key, { type: "json" })) || { season: y, matches: {}, cursor: null, done: false, tier: null, checked: 0 };
  if (d.season !== y) d = { season: y, matches: {}, cursor: null, done: false, tier: null, checked: 0 };
  if (d.tier === false && d.checked + 24 * 3600e3 > Date.now()) return null;
  let changed = false;
  try {
    // 1. Saison complète, par pages, quelques pages à chaque visite
    for (let i = 0; i < 4 && !d.done; i++) {
      const j = await bdlGet(`/${tour}/v1/matches?season=${y}&per_page=100${d.cursor ? "&cursor=" + d.cursor : ""}`);
      for (const m of j.data || []) d.matches[m.id] = cm(m);
      d.cursor = j.meta?.next_cursor || null;
      if (!d.cursor) d.done = true;
      d.tier = true; changed = true;
    }
    // 2. Tournois en cours : rafraîchis toutes les 10 minutes (résultats du jour, matchs en direct)
    const today = new Date().toISOString().slice(0, 10);
    const current = (tournaments || []).filter((t) => t.id && t.start <= today && (t.end || t.start) >= today);
    if (current.length && (!d.liveAt || d.liveAt + 10 * 60e3 < Date.now())) {
      for (const t of current.slice(0, 4)) {
        const j = await bdlGet(`/${tour}/v1/matches?season=${y}&tournament_ids[]=${t.id}&per_page=100`);
        for (const m of j.data || []) d.matches[m.id] = cm(m);
      }
      d.liveAt = Date.now(); changed = true;
    }
  } catch (e) {
    if (/401|403|tier|upgrade|unauthor|forbidden/i.test(e.message) && !Object.keys(d.matches).length) { d.tier = false; d.checked = Date.now(); changed = true; }
  }
  if (changed) await store.setJSON(key, d);
  return d.tier ? d : null;
}

function surfaceStats(players, matchData, rankOf) {
  const P = {};
  const fin = Object.values(matchData.matches).filter((m) => m.st === "final" && m.w && m.p1 && m.p2 && !/walkover/i.test(m.ms))
    .sort((a, b) => String(a.start).localeCompare(String(b.start)) || a.id - b.id);
  for (const m of fin) {
    for (const [id, opp] of [[m.p1, m.p2], [m.p2, m.p1]]) {
      const p = (P[id] ||= { w: 0, l: 0, surf: {}, top10: [0, 0], recent: [] });
      const won = m.w === id;
      won ? p.w++ : p.l++;
      const sf = (p.surf[m.s] ||= [0, 0]); won ? sf[0]++ : sf[1]++;
      const or = rankOf[opp];
      if (or && or <= 10) won ? p.top10[0]++ : p.top10[1]++;
      p.recent.push({ d: String(m.start || "").replaceAll("-", ""), t: m.t, s: m.s, r: m.r, sc: m.sc, opp, oppName: id === m.p1 ? m.n2 : m.n1, won });
    }
  }
  return players.map((pl) => {
    const x = P[pl.id];
    if (!x) return pl;
    const surf = {};
    for (const [k, [w, l]] of Object.entries(x.surf)) surf[k] = { w, l, pct: w + l ? Math.round((w / (w + l)) * 100) : null };
    const recent = x.recent.slice(-12).reverse();
    return { ...pl, w: x.w, l: x.l, winPct: x.w + x.l ? Math.round((x.w / (x.w + x.l)) * 100) : null, surf, vsTop10: { w: x.top10[0], l: x.top10[1] }, form: recent.slice(0, 10).reverse().map((m) => (m.won ? "V" : "D")).join(""), recent, serve: pl.serve };
  });
}

/** Classement officiel + données saisies par les admins (surfaces, service, analyse), rapprochées par le nom. */
export async function combined(tour, { refresh = false } = {}) {
  // Moteur ATP complet avec les formules BALLDONTLIE payantes (matchs + stats de match)
  if (tour === "atp" && bdlKey()) {
    try {
      const r = await bdl("atp").catch(() => null);
      const ranks = (r?.players || []).map((p) => ({ ...p, bid: Number(String(p.id).slice(1)) }));
      const e = await atpEngine({ refresh, ranks });
      if (e?.players?.length) return e;
    } catch {}
  }
  if (espnAllowed()) { try { const e = await espnTour(tour, { refresh }); if (e.players.length || e.today.length) return e; } catch {} }
  return combinedOld(tour);
}
async function combinedOld(tour) {
  const [b, m] = await Promise.all([bdl(tour).catch(() => null), manual(tour)]);
  if (!b) return { ...m, tournaments: [] };
  const byName = Object.fromEntries(m.players.map((p) => [normName(p.name), p]));
  const used = new Set();
  const players = b.players.map((p) => {
    const extra = byName[normName(p.name)];
    if (extra) used.add(extra.id);
    return {
      ...(extra || { w: 0, l: 0, winPct: null, surf: {}, vsTop10: { w: 0, l: 0 }, form: "", serve: null, recent: [], notes: "" }),
      id: p.id, name: p.name, ioc: p.ioc || extra?.ioc || "", age: p.age, hand: p.hand, rank: p.rank, points: p.points, movement: p.movement,
      manualId: extra?.id || null, recent: [],
    };
  });
  for (const x of m.players) if (!used.has(x.id)) players.push(x);
  const md = await bdlMatches(tour, b.tournaments).catch(() => null);
  if (!md) return { tour, official: true, manual: false, matchesTier: false, lastMatch: null, rankingDate: b.rankingDate, tournaments: b.tournaments, players, h2hMatches: [] };
  const rankOf = Object.fromEntries(players.map((p) => [p.id, p.rank]));
  const full = surfaceStats(players, md, rankOf);
  const all = Object.values(md.matches);
  const today = new Date().toISOString().slice(0, 10);
  const currentT = new Set(b.tournaments.filter((t) => t.start <= today && (t.end || t.start) >= today).map((t) => t.id));
  const todayMatches = all.filter((m) => currentT.has(m.tid) && (m.live || m.st === "in_progress" || m.st === "scheduled" || m.st === "final"))
    .sort((a, b) => (b.live - a.live) || b.id - a.id).slice(0, 40);
  return {
    tour, official: true, manual: false, matchesTier: true, seasonComplete: md.done, matchesCount: all.length,
    lastMatch: null, rankingDate: b.rankingDate, tournaments: b.tournaments, players: full,
    today: todayMatches,
    h2hMatches: all.filter((m) => m.st === "final" && m.w).map((m) => [String(m.start || "").replaceAll("-", ""), m.t, m.s, m.r, m.sc, m.w, m.w === m.p1 ? m.p2 : m.p1]),
  };
}

export default async (req) => {
  const u = new URL(req.url);
  if (req.method === "POST" || req.method === "DELETE") {
    const { error } = await guard(req, "admin");
    if (error) return error;
    const store = getStore("tennis");
    if (req.method === "DELETE") { await store.delete(u.searchParams.get("id") || ""); return json({ ok: true }); }
    const b = await readBody(req);
    if (!b.name) return json({ error: "Le nom du joueur est obligatoire." }, 400);
    const id = b.id || "m" + newId();
    const p = {
      id, name: clip(b.name, 80), tour: b.tour === "WTA" ? "WTA" : "ATP", ioc: clip(b.ioc, 3).toUpperCase(),
      rank: Number(b.rank) || null, w: Number(b.w) || 0, l: Number(b.l) || 0, form: clip(String(b.form || "").toUpperCase().replace(/[^VD]/g, ""), 10),
      surfaces: { hard: pctOrNull(b.hard), clay: pctOrNull(b.clay), grass: pctOrNull(b.grass) },
      firstWon: pctOrNull(b.firstWon), secondWon: pctOrNull(b.secondWon), bpSaved: pctOrNull(b.bpSaved),
      notes: clip(b.notes, 800), updatedAt: Date.now(),
    };
    await store.setJSON(id, p);
    return json({ player: p }, 201);
  }
  // Tournois ATP de la saison (liste) et détail d'un tournoi (tableau tour par tour)
  if (u.searchParams.has("tournois") || u.searchParams.has("tid")) {
    const { user, error } = await guard(req, "public");
    if (error) return error;
    const free = !bdlKey();
    const st = free ? await espnTables() : await loadAtp();
    const today = new Date().toISOString().slice(0, 10);
    const all = Object.values(st.matches || {});
    const tid = u.searchParams.get("tid");
    if (!tid) {
      const y = today.slice(0, 4);
      const tours = (st.tours || []).filter((t) => String(t.start).startsWith(y)).map((t) => {
        const season = Number(String(t.start).slice(0, 4));
        const ms = all.filter((m) => m.t.id === t.id && (m.season == null || Number(m.season) === season));
        const fin = ms.filter((m) => roundIndex(m.round) === 7 && (m.st === "F" || m.st === "R") && m.w).sort((a, b) => b.id - a.id)[0];
        const state = t.start > today ? "avenir" : (t.end || t.start) < today ? "fini" : "encours";
        return { id: t.id, name: t.name, surface: t.surface, start: t.start, end: t.end, cat: t.cat, state, matches: ms.length, winner: fin ? (fin.w === "a" ? fin.na : fin.nb) : null };
      }).sort((a, b) => (a.state === "encours" ? -1 : 0) - (b.state === "encours" ? -1 : 0) || (a.state === "avenir") - (b.state === "avenir") || (a.state === "avenir" ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start)));
      return json({ tours });
    }
    const t = (st.tours || []).find((x) => String(x.id) === tid);
    const pub = user.role === "public";
    let rowsById = {};
    if (!pub && t && t.start <= today && (t.end || t.start) >= today) { try { const d = await combined("atp"); rowsById = Object.fromEntries((d.today || []).map((r) => [String(r.id), r])); } catch {} }
    const season = t ? Number(String(t.start).slice(0, 4)) : null;
    const ms = all.filter((m) => String(m.t.id) === tid && m.a && m.b && (season == null || m.season == null || Number(m.season) === season)).sort((a, b) => roundIndex(b.round) - roundIndex(a.round) || a.id - b.id);
    const rounds = [];
    for (const m of ms) {
      // L'API mélange « R16 » et « Round of 16 » : on regroupe par tour normalisé
      const ri = roundIndex(m.round), key = /robin|group/i.test(m.round || "") ? "RR" : ["Q", "R128", "R64", "R32", "R16", "QF", "SF", "F"][ri];
      let g = rounds.find((r) => r.round === key); if (!g) rounds.push((g = { round: key, ri, list: [] }));
      const row = rowsById[String(m.id)];
      g.list.push({ id: m.id, n1: m.na, n2: m.nb, p1: (free ? "e" : "b") + m.a, p2: (free ? "e" : "b") + m.b, st: m.st, w: m.w, sc: m.score || m.sets.map((s) => `${s[0]}-${s[1]}`).join(" "), prob: row?.prob ?? null, value: row?.value || null, odds: row?.odds ? { o1: row.odds.o1, o2: row.odds.o2 } : null, sty1: row?.sty1 || null, sty2: row?.sty2 || null });
    }
    return json({ tour: t ? { id: t.id, name: t.name, surface: t.surface, start: t.start, end: t.end, cat: t.cat } : null, rounds });
  }
  // Direct rapide : uniquement l'état et le score des matchs des tournois en cours (réponse légère, relevé de moins de 20 secondes)
  if (u.searchParams.has("live")) {
    const { error } = await guard(req, "public");
    if (error) return error;
    const L = await liveAtp(20e3).catch(() => null);
    return json({ at: L?.at || null, matches: Object.values(L?.matches || {}).filter((m) => m.a && m.b && m.st !== "W").map((m) => ({
      id: m.id, st: m.st === "L" ? "in_progress" : m.st === "P" ? "scheduled" : "final", live: m.st === "L",
      sc: m.score || m.sets.map((s) => `${s[0]}-${s[1]}`).join(" "), sets: m.sets, gs: m.gs, srv: m.srv,
      w: m.w === "a" ? "b" + m.a : m.w === "b" ? "b" + m.b : null, d: m.at || null,
    })) });
  }
  const id0 = u.searchParams.get("id"), h0 = u.searchParams.get("h2h");
  const { user, error } = await guard(req, id0 || h0 ? "vip" : "public");
  if (error) return error;
  const pub = user.role === "public";
  const tour = u.searchParams.get("tour") === "wta" ? "wta" : "atp";
  try {
    let d = await combined(tour, { refresh: true });
    if (process.env.TENNIS_ARCHIVES === "1" && ((!d.players.length && !d.today?.length) || d.manual)) { try { const s = await data(tour); if (s?.players?.length) d = s; } catch {} }
    const id = u.searchParams.get("id");
    const h2h = u.searchParams.get("h2h");
    if (id) {
      const p = d.players.find((x) => x.id === id);
      return p ? json({ player: { ...p, ai: await playerAi(id).catch(() => null) }, lastMatch: d.lastMatch }) : json({ error: "Joueur introuvable" }, 404);
    }
    if (h2h) {
      const [a, b] = h2h.split(",");
      const pa = d.players.find((x) => x.id === a), pb = d.players.find((x) => x.id === b);
      if (!pa || !pb) return json({ error: "Joueurs introuvables" }, 404);
      const meet = d.h2hMatches.filter((m) => (m[5] === a && m[6] === b) || (m[5] === b && m[6] === a))
        .map(([dd, t, s, r, sc, w]) => ({ d: dd, t, s, r, sc, winner: w }));
      const surface = ["Hard", "Clay", "Grass"].includes(u.searchParams.get("s")) ? u.searchParams.get("s") : "Hard";
      if (d.engine && pa.bid && pb.bid) {
        const bestOf = u.searchParams.get("bo") === "5" ? 5 : 3;
        const pr = predict(pa, pb, { surface, bestOf, avg: d.avg });
        if (pr?.proj) pr.fair = tennisFairMarkets(pr.proj, pa.name, pb.name, bestOf);
        const career = await headToHead(pa.bid, pb.bid).catch(() => null);
        return json({ a: pa, b: pb, ai: await matchAi(a, b).catch(() => null), meetings: meet, lastMatch: null, surface, bestOf, prob: pr?.prob ?? null, model: pr, career: career ? { a: career[pa.bid] ?? 0, b: career[pb.bid] ?? 0 } : null });
      }
      return json({ a: pa, b: pb, ai: await matchAi(a,b).catch(() => null), meetings: meet, lastMatch: d.lastMatch, surface, prob: matchProb(pa, pb, surface) });
    }
    const briefs = pub ? {} : await todayBriefs().catch(() => ({}));
    return json({
      ...(pub ? { publicView: true } : {}),
      tour, source: d.source || "", progress: d.progress || null, values: pub ? [] : d.values || [], oddsOn: !!d.oddsOn, oddsAt: d.oddsAt || null, manual: !!d.manual, official: !!d.official, matchesTier: !!d.matchesTier, seasonComplete: !!d.seasonComplete, matchesCount: d.matchesCount || 0, today: (d.today || []).map((m) => (pub ? { ...m, prob: null, odds: null, value: null, fair: null, model: null, liveProb: null } : { ...m, brief: briefs[m.id]?.brief || null })), tournaments: d.tournaments || [], lastMatch: d.lastMatch, rankingDate: d.rankingDate,
      engine: !!d.engine, goat: !!d.goat, statsCount: d.statsCount || 0,
      // Liste allégée (classement et menus) : la fiche complète d'un joueur est chargée à part, au clic
      players: d.players.map((p) => ({ id: p.id, name: p.name, ioc: p.ioc, flag: p.flag, photo: p.photo, rank: p.rank, points: p.points, movement: p.movement, w: p.w, l: p.l, form: p.form || "", surf: p.surf || {}, elo: p.elo, manual: p.manual, manualId: p.manualId })),
    });
  } catch (e) {
    return json({ error: e.message }, 502);
  }
};

export const config = { path: "/api/tennis" };

// Même tableau de tournoi pour les deux sources.
async function espnTables() {
  const season = await loadSeason();
  const tours = new Map(), matches = {};
  for (const m of Object.values(season.atp)) {
    const date = m.d.slice(0,10);
    const t = tours.get(m.evId) || { id:m.evId, name:m.ev, surface:m.s, start:date, end:date };
    if (date < t.start) t.start = date;
    if (date > t.end) t.end = date;
    tours.set(t.id,t);
    matches[m.id] = {...m, t, round:m.r, na:season.players[m.a]?.n, nb:season.players[m.b]?.n};
  }
  return { matches, tours:[...tours.values()] };
}
