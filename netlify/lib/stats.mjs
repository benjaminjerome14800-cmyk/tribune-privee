import { FINISHED } from "./football.mjs";

/* Toutes les statistiques sont calculées à partir des matchs enregistrés. */

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const r2 = (v) => Math.round(v * 100) / 100;

export const finished = (idx) => Object.values(idx.fixtures).filter((f) => FINISHED.has(f.status) && f.gh != null);

function blank() { return { p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, cs: 0, fts: 0, o25: 0, btts: 0 }; }
function add(rec, gf, ga) {
  rec.p++; rec.gf += gf; rec.ga += ga;
  if (gf > ga) rec.w++; else if (gf < ga) rec.l++; else rec.d++;
  if (ga === 0) rec.cs++;
  if (gf === 0) rec.fts++;
  if (gf + ga > 2.5) rec.o25++;
  if (gf > 0 && ga > 0) rec.btts++;
}
function finish(rec) {
  return {
    ...rec, pts: rec.w * 3 + rec.d, diff: rec.gf - rec.ga,
    winPct: pct(rec.w, rec.p), drawPct: pct(rec.d, rec.p), lossPct: pct(rec.l, rec.p),
    gfAvg: rec.p ? r2(rec.gf / rec.p) : 0, gaAvg: rec.p ? r2(rec.ga / rec.p) : 0,
    o25Pct: pct(rec.o25, rec.p), bttsPct: pct(rec.btts, rec.p), csPct: pct(rec.cs, rec.p), ftsPct: pct(rec.fts, rec.p),
  };
}
const resOf = (gf, ga) => (gf > ga ? "V" : gf < ga ? "D" : "N");

export function teamsOfLeague(idx, league) {
  const map = {};
  for (const f of Object.values(idx.fixtures)) {
    if (f.league !== league) continue;
    map[f.home.id] = f.home; map[f.away.id] = f.away;
  }
  return Object.values(map).sort((a, b) => a.name.localeCompare(b.name));
}

export function standings(idx, league) {
  const rows = {};
  const list = finished(idx).filter((f) => f.league === league).sort((a, b) => a.ts - b.ts);
  for (const f of list) {
    for (const [t, gf, ga, home] of [[f.home, f.gh, f.ga, true], [f.away, f.ga, f.gh, false]]) {
      const r = (rows[t.id] ||= { team: t, all: blank(), home: blank(), away: blank(), form: [] });
      add(r.all, gf, ga); add(home ? r.home : r.away, gf, ga);
      r.form.push(resOf(gf, ga));
    }
  }
  return Object.values(rows)
    .map((r) => ({ team: r.team, ...finish(r.all), home: finish(r.home), away: finish(r.away), form: r.form.slice(-5).join("") }))
    .sort((a, b) => b.pts - a.pts || b.diff - a.diff || b.gf - a.gf || a.team.name.localeCompare(b.team.name))
    .map((r, i) => ({ rank: i + 1, ...r }));
}

export function teamProfile(idx, teamId) {
  const list = finished(idx).filter((f) => f.home.id === teamId || f.away.id === teamId).sort((a, b) => b.ts - a.ts);
  const all = blank(), home = blank(), away = blank(), ht = { lead: 0, leadWon: 0, behind: 0, behindPts: 0 };
  const byLeague = {};
  let team = null;
  for (const f of list) {
    const isHome = f.home.id === teamId;
    team = team || (isHome ? f.home : f.away);
    const gf = isHome ? f.gh : f.ga, ga = isHome ? f.ga : f.gh;
    add(all, gf, ga); add(isHome ? home : away, gf, ga);
    add((byLeague[f.league] ||= { name: f.leagueName, rec: blank() }).rec, gf, ga);
    if (f.hth != null) {
      const hf = isHome ? f.hth : f.hta, ha = isHome ? f.hta : f.hth;
      if (hf > ha) { ht.lead++; if (gf > ga) ht.leadWon++; }
      if (hf < ha) { ht.behind++; ht.behindPts += gf > ga ? 3 : gf === ga ? 1 : 0; }
    }
  }
  const upcoming = Object.values(idx.fixtures)
    .filter((f) => !FINISHED.has(f.status) && (f.home.id === teamId || f.away.id === teamId) && f.ts * 1000 > Date.now())
    .sort((a, b) => a.ts - b.ts).slice(0, 3);
  if (!team) {
    const any = Object.values(idx.fixtures).find((f) => f.home.id === teamId || f.away.id === teamId);
    team = any ? (any.home.id === teamId ? any.home : any.away) : { id: teamId, name: "Équipe" };
  }
  return {
    team, all: finish(all), home: finish(home), away: finish(away),
    halfTime: { ...ht, leadWonPct: pct(ht.leadWon, ht.lead) },
    leagues: Object.entries(byLeague).map(([id, v]) => ({ id: Number(id), name: v.name, ...finish(v.rec) })),
    form: list.slice(0, 5).reverse().map((f) => { const h = f.home.id === teamId; return resOf(h ? f.gh : f.ga, h ? f.ga : f.gh); }).join(""),
    recent: list.slice(0, 12).map((f) => {
      const h = f.home.id === teamId;
      return { id: f.id, date: f.date, league: f.leagueName, home: h, opp: h ? f.away : f.home, gf: h ? f.gh : f.ga, ga: h ? f.ga : f.gh, res: resOf(h ? f.gh : f.ga, h ? f.ga : f.gh) };
    }),
    upcoming: upcoming.map((f) => ({ id: f.id, date: f.date, league: f.leagueName, home: f.home.id === teamId, opp: f.home.id === teamId ? f.away : f.home })),
  };
}

/** Moyennes de stats de match (tirs, possession, xG…) sur les derniers matchs détaillés. */
export function teamMatchStats(teamId, details) {
  const keys = ["possession", "shots", "shotsOn", "corners", "xg", "fouls", "yellow"];
  const sum = {}, cnt = {}, against = {}, cntA = {};
  for (const d of details) {
    if (!d || !d.stats) continue;
    const mine = d.stats[teamId];
    const oppId = Object.keys(d.stats).find((k) => Number(k) !== teamId);
    const opp = oppId ? d.stats[oppId] : null;
    for (const k of keys) {
      if (mine && mine[k] != null) { sum[k] = (sum[k] || 0) + mine[k]; cnt[k] = (cnt[k] || 0) + 1; }
      if (opp && opp[k] != null) { against[k] = (against[k] || 0) + opp[k]; cntA[k] = (cntA[k] || 0) + 1; }
    }
  }
  const out = { matches: details.filter((d) => d && d.stats).length, for: {}, against: {} };
  for (const k of keys) {
    if (cnt[k]) out.for[k] = r2(sum[k] / cnt[k]);
    if (cntA[k]) out.against[k] = r2(against[k] / cntA[k]);
  }
  return out;
}

function aggLines(lines) {
  const side = () => ({ m: 0, min: 0, g: 0, a: 0, sh: 0, shOn: 0, kp: 0, tk: 0, dw: 0, dt: 0, yc: 0, rc: 0, w: 0, rs: 0, rn: 0, starts: 0 });
  const t = { all: side(), home: side(), away: side() };
  for (const l of lines) {
    for (const s of [t.all, l.home ? t.home : t.away]) {
      s.m++; s.min += l.min; s.g += l.g; s.a += l.a; s.sh += l.sh; s.shOn += l.shOn; s.kp += l.kp;
      s.tk += l.tk; s.dw += l.dw; s.dt += l.dt; s.yc += l.yc; s.rc += l.rc; if (!l.sub) s.starts++;
      if (l.res === "V") s.w++;
      if (l.rating) { s.rs += l.rating; s.rn++; }
    }
  }
  const fin = (s) => ({
    matches: s.m, starts: s.starts, minutes: s.min, goals: s.g, assists: s.a, shots: s.sh, shotsOn: s.shOn, keyPasses: s.kp,
    tackles: s.tk, duelsPct: pct(s.dw, s.dt), yellow: s.yc, red: s.rc, winPct: pct(s.w, s.m),
    rating: s.rn ? r2(s.rs / s.rn) : null, per90: s.min ? r2(((s.g + s.a) / s.min) * 90) : 0,
  });
  return { all: fin(t.all), home: fin(t.home), away: fin(t.away) };
}

export function squad(teamPlayers) {
  const byPlayer = {};
  for (const lines of Object.values(teamPlayers?.fixtures || {})) {
    for (const l of lines) (byPlayer[l.id] ||= []).push(l);
  }
  return Object.values(byPlayer).map((lines) => {
    lines.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const last = lines[0];
    return {
      id: last.id, name: last.name, photo: last.photo, pos: mostCommon(lines.map((l) => l.pos)),
      ...aggLines(lines),
      last: lines.slice(0, 8).map((l) => ({ fid: l.fid, date: l.date, opp: l.opp, home: l.home, res: l.res, min: l.min, g: l.g, a: l.a, rating: l.rating })),
    };
  }).sort((a, b) => b.all.minutes - a.all.minutes);
}
function mostCommon(arr) {
  const c = {}; let best = "", n = 0;
  for (const v of arr) if (v) { c[v] = (c[v] || 0) + 1; if (c[v] > n) { n = c[v]; best = v; } }
  return best;
}

/** Analyse d'une journée : tendances, joueurs du jour, détail par match. */
export function dayReport(fixtures, detailsById) {
  const done = fixtures.filter((f) => FINISHED.has(f.status) && f.gh != null);
  const n = done.length;
  let goals = 0, o25 = 0, btts = 0, hw = 0, dr = 0, aw = 0, comebacks = 0;
  const stars = [];
  const matches = done.sort((a, b) => a.ts - b.ts).map((f) => {
    goals += f.gh + f.ga;
    if (f.gh + f.ga > 2.5) o25++;
    if (f.gh > 0 && f.ga > 0) btts++;
    if (f.gh > f.ga) hw++; else if (f.gh < f.ga) aw++; else dr++;
    if (f.hth != null && Math.sign(f.hth - f.hta) !== 0 && Math.sign(f.gh - f.ga) === -Math.sign(f.hth - f.hta)) comebacks++;
    const d = detailsById[f.id];
    let top = null;
    if (d) {
      for (const l of d.players) if (l.rating) stars.push({ ...l, match: `${f.home.name} – ${f.away.name}`, teamName: l.team === f.home.id ? f.home.name : f.away.name });
      top = d.players.filter((l) => l.rating).sort((a, b) => b.rating - a.rating)[0] || null;
    }
    const goalsList = d ? (d.events.length ? d.events.filter((e) => e.type === "Goal" && e.detail !== "Missed Penalty").map((e) => ({ team: e.team, player: e.player, min: e.min, detail: e.detail })) : (d.scorers || [])) : [];
    return { ...f, stats: d ? d.stats : null, goals: goalsList, top };
  });
  stars.sort((a, b) => b.rating - a.rating);
  return {
    count: n,
    summary: {
      goalsAvg: n ? r2(goals / n) : 0, o25Pct: pct(o25, n), bttsPct: pct(btts, n),
      homePct: pct(hw, n), drawPct: pct(dr, n), awayPct: pct(aw, n), comebacks,
    },
    stars: stars.slice(0, 8),
    matches,
  };
}
