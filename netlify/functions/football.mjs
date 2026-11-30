import { getProposes, proposesSummary, refreshProposesSummary } from "../lib/proposes.mjs";
import { json, guard } from "../lib/core.mjs";
import { liveDetail, liveOdds } from "../lib/live.mjs";
import { loadCalib, calibReport } from "../lib/calibration.mjs";
import { getMatchPicks, matchPicksSummary } from "../lib/matchpicks.mjs";
import { valueSummary } from "../lib/valtrack.mjs";
import { getAlerts } from "../lib/inplay.mjs";
import { api, canSpend, compact, leagueIds, marketLeagueIds, LEAGUES, LIVE_REFRESH, meta, parisDate, addDays, quota, stripMedia, FINISHED, LIVE } from "../lib/football.mjs";
import { loadIndex, ensureDetails, getDetails, getTeamPlayers, syncStatus } from "../lib/sync.mjs";
import { standings, teamsOfLeague, teamProfile, teamMatchStats, squad, dayReport } from "../lib/stats.mjs";
import { fdEnabled, fdIndex, matchTeam, teamScore, fdScorers, fdYearIndex } from "../lib/fd.mjs";
import { scorerPicks } from "../lib/scorers.mjs";
import { getOdds } from "../lib/odds.mjs";
import { buildCards, getMatchAi, getSummary, tennisPicks, aiEnabled } from "../lib/report.mjs";
import { combined } from "./tennis.mjs";

/** Index de la saison complète (football-data.org) si la clé est configurée, sinon l'index API-Football. */
async function seasonIndex(leagues) {
  if ((await quota()).limit > 100) { const i = await loadIndex(); if (Object.keys(i.fixtures).length) return i; }
  if (fdEnabled()) {
    try {
      const fi = await fdIndex(leagues);
      if (Object.keys(fi.fixtures).length) return fi;
    } catch {}
  }
  return loadIndex();
}
const apiTeams = (idx) => {
  const m = {};
  for (const f of Object.values(idx.fixtures)) { m[f.home.id] = f.home; m[f.away.id] = f.away; }
  return Object.values(m);
};

/** Matchs d'un jour (une requête pour tous les championnats). Rafraîchissement rapide pendant les matchs, sinon toutes les 3 h. */
async function dayFixtures(date) {
  const m = meta();
  const key = `day:${date}`;
  let hit = await m.get(key, { type: "json" });
  const now = Date.now();
  const active = (hit?.fixtures || []).some((f) => LIVE.has(f.status) || (f.status === "NS" && f.ts * 1000 - now < 30 * 60e3 && f.ts * 1000 + 3 * 3600e3 > now));
  const q = await quota();
  const ttl = active ? LIVE_REFRESH(q.limit) * 1000 : 3 * 3600e3;
  const sig = [...leagueIds(), ...marketLeagueIds()].sort().join(",");
  if ((!hit || hit.t + ttl < now || hit.lg !== sig) && (await canSpend("live"))) {
    try {
      const res = await api(`/fixtures?date=${date}&timezone=Europe/Paris`);
      const ids = leagueIds(), mk = marketLeagueIds();
      hit = { t: Date.now(), lg: sig, fixtures: res.filter((x) => ids.has(x.league?.id) || mk.has(x.league?.id)).map(compact) };
      await m.setJSON(key, hit);
    } catch (e) {
      if (!hit) throw e;
    }
  }
  return { updatedAt: hit?.t || null, fixtures: (hit?.fixtures || []).sort((a, b) => a.ts - b.ts || a.league - b.league) };
}
async function live() {
  const today = parisDate();
  const d = await dayFixtures(today);
  // Cotes d'avant-match déjà récupérées (lecture du cache seulement)
  const lo = d.fixtures.some((f) => LIVE.has(f.status)) ? await liveOdds().catch(() => ({})) : {};
  for (const f of d.fixtures) {
    const o = await getOdds(f.id, false);
    if (o) f.odds = { home: o.home, draw: o.draw, away: o.away, bookmaker: o.bookmaker };
    if (lo[f.id]) f.liveOdds = lo[f.id];
  }
  const q = await quota();
  return { date: today, refresh: LIVE_REFRESH(q.limit), paid: q.limit > 100, ...d };
}
async function report() {
  const date = parisDate();
  const cards = await buildCards(date, { maxOddsFetch: 3 });
  for (const c of cards) c.ai = await getMatchAi(date, c.fixture.id);
  let tennis = [], tvalues = [];
  try { const [ta, tw] = [await combined("atp"), await combined("wta")]; tennis = [...tennisPicks(ta), ...tennisPicks(tw)]; tvalues = [...(ta.values || []), ...(tw.values || [])].sort((a, b) => b.ev - a.ev).slice(0, 4); } catch {}
  const sum = await getSummary(date);
  return { date, summary: sum?.text || null, summaryAt: sum?.t || null, cards, tennis, tvalues, aiOn: aiEnabled() };
}
async function scorers(when) {
  const date = when === "tomorrow" ? addDays(parisDate(), 1) : parisDate();
  const d = await dayFixtures(date);
  const upcoming = d.fixtures.filter((f) => f.status === "NS").slice(0, 14);
  const season = await seasonIndex([...leagueIds()]);
  return { date, matches: await scorerPicks(upcoming, season) };
}

async function day(date) {
  let idx = await loadIndex();
  const pick = () => Object.values(idx.fixtures).filter((f) => parisDate(new Date(f.date)) === date);
  let list = pick();
  idx = await ensureDetails(list.map((f) => f.id));
  list = pick();
  const det = {};
  await Promise.all(list.map(async (f) => { det[f.id] = await getDetails(f.id); }));
  const swept = !!(idx.swept[date] && idx.swept[date].on > date);
  return { date, swept, ...dayReport(list, det) };
}

async function team(id, src) {
  const idx = await loadIndex();
  let prof, apiId = id;
  if (src !== "af" && fdEnabled()) {
    const season = await seasonIndex([...leagueIds()]);
    prof = teamProfile(season, id);
    const lg = new Set(prof.leagues.map((l) => l.id));
    const sameLeague = { fixtures: Object.fromEntries(Object.entries(idx.fixtures).filter(([, f]) => lg.has(f.league))) };
    const m = matchTeam(prof.team, apiTeams(sameLeague)); // uniquement dans le même championnat, pour éviter les confusions
    apiId = m ? m.id : null;
  } else prof = teamProfile(idx, id);
  // Stats de match et effectif : matchs détaillés via API-Football
  const apiRecent = apiId ? teamProfile(idx, apiId).recent : [];
  const detIds = apiRecent.slice(0, 10).map((r) => r.id).filter((fid) => idx.details[fid] > 0);
  const details = await Promise.all(detIds.map((fid) => getDetails(fid)));
  const sq = apiId ? squad(await getTeamPlayers(apiId)) : [];
  let year = null;
  if (src !== "af" && fdEnabled()) {
    try { const yi = await fdYearIndex([...leagueIds()]); const yp = teamProfile(yi, id); year = { all: yp.all, home: yp.home, away: yp.away, matches: yp.all.p }; } catch {}
  }
  return { ...prof, year, apiTeamId: apiId, matchStats: apiId ? teamMatchStats(apiId, details) : { matches: 0, for: {}, against: {} }, squad: sq, detailed: detIds.length };
}

async function topPlayers(league) {
  const idx = await loadIndex();
  const teams = teamsOfLeague(idx, league);
  const all = [];
  await Promise.all(teams.map(async (t) => {
    const data = await getTeamPlayers(t.id);
    const lines = Object.values(data?.fixtures || {}).flat().filter((l) => l.league === league);
    for (const p of squad({ fixtures: { x: lines } })) all.push({ ...p, team: t });
  }));
  const by = (fn, n = 10) => [...all].filter((p) => fn(p) != null && fn(p) > 0).sort((a, b) => fn(b) - fn(a)).slice(0, n)
    .map((p) => ({ id: p.id, name: p.name, photo: p.photo, pos: p.pos, team: p.team, matches: p.all.matches, value: fn(p), rating: p.all.rating, goals: p.all.goals, assists: p.all.assists }));
  return {
    scorers: by((p) => p.all.goals),
    assists: by((p) => p.all.assists),
    rating: by((p) => (p.all.matches >= Math.max(3, Math.floor(maxMatches(all) / 3)) ? p.all.rating : null)),
    contributions: by((p) => p.all.goals + p.all.assists),
  };
}
const maxMatches = (all) => all.reduce((m, p) => Math.max(m, p.all.matches), 0);

/* Partie publique : scores, classements, équipes, matchs de l'année, bilan du jour. Sans cotes ni analyses IA. */
const PUBLIC = new Set(["bilan", "live", "standings", "teams", "team", "year", "day", "match", "status"]);
const noInternal = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === "_m" ? undefined : v)));
const noOdds = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === "odds" || k === "liveOdds" || k === "ai" ? undefined : v)));

export default async (req) => {
  const u = new URL(req.url);
  const r = u.searchParams.get("r");
  const { user, error } = await guard(req, PUBLIC.has(r) ? "public" : "vip");
  if (error) return error;
  const pub = user.role === "public";
  const rawId = u.searchParams.get("id") || "";
  const id = Number(rawId);
  const league = Number(u.searchParams.get("league"));
  const followed = leagueIds();
  try {
    let out;
    if (r === "live") out = await live();
    else if (r === "report") out = await report();
    else if (r === "status") {
      const idx = await loadIndex();
      out = { sync: await syncStatus(idx), quota: await quota(), lastSync: await meta().get("lastSync", { type: "json" }), leagues: LEAGUES(), fd: fdEnabled() };
    } else if (r === "day") {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(u.searchParams.get("date") || "") ? u.searchParams.get("date") : addDays(parisDate(), -1);
      out = await day(date);
    } else if (r === "standings" && followed.has(league)) {
      const si = await seasonIndex([league]);
      out = { league, season: !si.details, rows: standings(si, league) };
    } else if (r === "teams" && followed.has(league)) out = { teams: teamsOfLeague(await seasonIndex([league]), league) };
    else if (r === "team" && id) out = await team(id, u.searchParams.get("src"));
    else if (r === "squad" && id) {
      const idx = await loadIndex();
      const prof = teamProfile(idx, id);
      out = { team: prof.team, squad: squad(await getTeamPlayers(id)) };
    }
    else if (r === "top" && followed.has(league)) out = { ...(await topPlayers(league)), season: await fdScorers(league) };
    else if (r === "scorers") out = await scorers(u.searchParams.get("when"));
    else if (r === "year" && followed.has(league)) {
      if (!fdEnabled()) return json({ error: "Ajoute la clé FOOTBALL_DATA_KEY pour voir tous les matchs de l'année." }, 400);
      const yi = await fdYearIndex([league]);
      const all = Object.values(yi.fixtures).filter((f) => f.league === league).sort((a, b) => b.ts - a.ts);
      const done = all.filter((f) => f.gh != null && FINISHED.has(f.status));
      let goals = 0, hw = 0, dr = 0, o25 = 0, btts = 0;
      for (const f of done) { goals += f.gh + f.ga; if (f.gh > f.ga) hw++; else if (f.gh === f.ga) dr++; if (f.gh + f.ga > 2) o25++; if (f.gh && f.ga) btts++; }
      const pc = (x) => (done.length ? Math.round((x / done.length) * 100) : 0);
      out = {
        league, year: new Date().getUTCFullYear(),
        summary: { played: done.length, upcoming: all.length - done.length, goalsAvg: done.length ? Math.round((goals / done.length) * 100) / 100 : 0, homePct: pc(hw), drawPct: pc(dr), awayPct: pc(done.length - hw - dr), o25Pct: pc(o25), bttsPct: pc(btts) },
        matches: all.map((f) => ({ id: f.id, date: f.date, status: f.status, round: f.round, prev: !!f.prev, home: f.home, away: f.away, gh: f.gh, ga: f.ga, hth: f.hth, hta: f.hta, leagueName: f.leagueName })),
      };
    }
    else if (r === "calib") out = calibReport(await loadCalib());
    else if (r === "bilan") { // bilan public : uniquement des paris déjà réglés
      let sm = await proposesSummary();
      if (sm && !sm.simulation) { await refreshProposesSummary(); sm = await proposesSummary(); } // ancien format : recalcul unique (période de simulation)
      out = { summary: sm };
    }
    else if (r === "proposes") { const d = parisDate(); out = { today: await getProposes(d), yesterday: await getProposes(addDays(d, -1)), summary: await proposesSummary() }; }
    else if (r === "matchpicks") { const d = parisDate(); out = { today: await getMatchPicks(d), yesterday: await getMatchPicks(addDays(d, -1)), summary: await matchPicksSummary(), values: await valueSummary().catch(() => null) }; }
    else if (r === "alerts") out = { alerts: await getAlerts(parisDate()) };
    else if (r === "match" && rawId.startsWith("fd")) {
      const league = [...leagueIds()];
      const season = await seasonIndex(league);
      const f = season.fixtures[rawId];
      if (!f) return json({ error: "Match introuvable" }, 404);
      // Même match côté API-Football (même jour, équipes reconnues) pour les stats détaillées
      const idx = await loadIndex();
      const day = parisDate(new Date(f.date));
      let twin = null, best = 0;
      for (const x of Object.values(idx.fixtures)) {
        if (x.league !== f.league || parisDate(new Date(x.date)) !== day) continue;
        const sh = teamScore(f.home, x.home), sa = teamScore(f.away, x.away);
        if (sh >= 0.5 && sa >= 0.5 && sh + sa > best) { best = sh + sa; twin = x; }
      }
      if (twin && FINISHED.has(twin.status) && !idx.details[twin.id]) await ensureDetails([twin.id]);
      const details = twin ? await getDetails(twin.id) : null;
      out = { fixture: twin ? { ...f, home: { ...f.home, id: twin.home.id }, away: { ...f.away, id: twin.away.id } } : f, details };
    }
    else if (r === "match" && id) {
      const idx = await loadIndex();
      let f = idx.fixtures[id];
      if (!f || !FINISHED.has(f.status)) {
        // Match du jour (en cours, à venir ou fini aujourd'hui) : fiche en direct
        const today = await dayFixtures(parisDate());
        const tf = today.fixtures.find((x) => String(x.id) === String(id));
        if (tf) {
          const d = await liveDetail(tf);
          if (d?.status) Object.assign(tf, { status: d.status, elapsed: d.elapsed, gh: d.gh, ga: d.ga });
          const lo = LIVE.has(tf.status) ? (await liveOdds().catch(() => ({})))[tf.id] : null;
          const q = await quota();
          const sheet = { fixture: { ...tf, liveOdds: lo || undefined }, details: d, refresh: LIVE_REFRESH(q.limit), live: LIVE.has(tf.status) };
          return json(stripMedia(pub ? noOdds(sheet) : sheet));
        }
      }
      if (!f) return json({ error: "Match introuvable" }, 404);
      if (FINISHED.has(f.status) && !idx.details[id]) await ensureDetails([id]);
      out = { fixture: (await loadIndex()).fixtures[id], details: await getDetails(id) };
    } else return json({ error: "Requête inconnue" }, 400);
    return json(stripMedia(pub ? noOdds(out) : noInternal(out)));
  } catch (e) {
    return json({ error: e.message || "Erreur des données foot" }, 502);
  }
};

export const config = { path: "/api/football" };
