import { getStore } from "@netlify/blobs";
import { api, canSpend, compact, leagueIds, meta, parisDate, addDays, seasonStart, FINISHED, quota } from "./football.mjs";

/* Synchronisation progressive, dans la limite du quota gratuit :
   1. récupère les matchs jour par jour (de la veille jusqu'au début de saison),
   2. puis le détail des matchs terminés (stats d'équipe, buteurs, notes des joueurs), du plus récent au plus ancien. */

const idxStore = () => getStore("index");
const detStore = () => getStore("details");
const plStore = () => getStore("players");

/** Début de la base : début de saison, ou première date accessible avec le plan gratuit. */
export function effectiveStart(idx) {
  const s = seasonStart();
  return idx.minDate && idx.minDate > s ? idx.minDate : s;
}

export async function loadIndex() {
  return (await idxStore().get("main", { type: "json" })) || { fixtures: {}, swept: {}, details: {}, mode: "ids" };
}
const saveIndex = (idx) => idxStore().setJSON("main", idx);

const STAT_KEYS = {
  "Ball Possession": "possession", "Total Shots": "shots", "Shots on Goal": "shotsOn",
  "Corner Kicks": "corners", "Fouls": "fouls", "Yellow Cards": "yellow", "Red Cards": "red",
  "expected_goals": "xg", "Passes %": "passPct", "Offsides": "offsides", "Goalkeeper Saves": "saves",
};
const num = (v) => (v == null ? null : Number(String(v).replace("%", "")));

function teamStats(arr) {
  const out = {};
  for (const t of arr || []) {
    const s = {};
    for (const it of t.statistics || []) if (STAT_KEYS[it.type]) s[STAT_KEYS[it.type]] = num(it.value);
    out[t.team.id] = s;
  }
  return out;
}

async function storeDetails(f, statistics, events, players, idx) {
  const isHome = (teamId) => teamId === f.home.id;
  const res = (teamId) => {
    const gf = isHome(teamId) ? f.gh : f.ga, ga = isHome(teamId) ? f.ga : f.gh;
    return gf > ga ? "V" : gf < ga ? "D" : "N";
  };
  const lines = [];
  for (const t of players || []) {
    for (const p of t.players || []) {
      const st = p.statistics?.[0] || {};
      const min = Number(st.games?.minutes) || 0;
      if (!min) continue;
      lines.push({
        fid: f.id, team: t.team.id, id: p.player.id, name: p.player.name, photo: p.player.photo || null,
        pos: st.games?.position || "", min, rating: st.games?.rating ? Number(st.games.rating) : null,
        g: Number(st.goals?.total) || 0, a: Number(st.goals?.assists) || 0,
        sh: Number(st.shots?.total) || 0, shOn: Number(st.shots?.on) || 0, kp: Number(st.passes?.key) || 0,
        tk: Number(st.tackles?.total) || 0, dw: Number(st.duels?.won) || 0, dt: Number(st.duels?.total) || 0,
        yc: Number(st.cards?.yellow) || 0, rc: Number(st.cards?.red) || 0, sub: !!st.games?.substitute,
        home: isHome(t.team.id), res: res(t.team.id), date: f.date, league: f.league,
        opp: isHome(t.team.id) ? f.away.name : f.home.name,
      });
    }
  }
  const ev = (events || [])
    .filter((e) => e.type === "Goal" || e.type === "Card" || e.type === "subst" || e.type === "Var")
    .map((e) => ({ min: e.time?.elapsed, extra: e.time?.extra || null, team: e.team?.id, type: e.type, detail: e.detail, player: e.player?.name || "", assist: e.assist?.name || "" }));
  // Sans événements (mode économique), on reconstitue les buteurs à partir des stats joueurs.
  const scorers = ev.length ? null : lines.filter((l) => l.g > 0).map((l) => ({ team: l.team, player: l.name, goals: l.g }));
  const ts = teamStats(statistics);
  await detStore().setJSON(String(f.id), { id: f.id, stats: ts, events: ev, scorers, players: lines });
  // Résumé des buts attendus (xG) par équipe, pour le modèle de match
  for (const [me, op] of [[f.home.id, f.away.id], [f.away.id, f.home.id]]) {
    if (ts[me]?.xg == null || ts[op]?.xg == null) continue;
    const st = getStore("xg"), key = String(me);
    const cur = (await st.get(key, { type: "json" })) || { m: [] };
    cur.m = [...cur.m.filter((x) => x.fid !== f.id), { fid: f.id, ts: f.ts, xgf: ts[me].xg, xga: ts[op].xg }].sort((a, b) => b.ts - a.ts).slice(0, 40);
    await st.setJSON(key, cur);
  }
  for (const teamId of [f.home.id, f.away.id]) {
    const key = String(teamId);
    const cur = (await plStore().get(key, { type: "json" })) || { fixtures: {} };
    cur.fixtures[f.id] = lines.filter((l) => l.team === teamId);
    await plStore().setJSON(key, cur);
  }
  idx.details[f.id] = Date.now();
}

/** Récupère et enregistre le détail d'une liste de matchs (utilisé par la synchro et par l'analyse à la demande). */
async function fetchDetails(list, idx) {
  if (idx.mode !== "single") {
    try {
      const res = await api(`/fixtures?ids=${list.map((f) => f.id).join("-")}`);
      for (const x of res) {
        const f = idx.fixtures[x.fixture.id] || compact(x);
        idx.fixtures[f.id] = { ...f, ...compact(x) };
        await storeDetails(idx.fixtures[f.id], x.statistics, x.events, x.players, idx);
      }
      return 1;
    } catch (e) {
      if (!/plan|ids/i.test(e.message)) throw e;
      idx.mode = "single"; // le plan refuse "ids" : on passe en mode match par match
      return 1;
    }
  }
  const f = list[0];
  try {
    const players = await api(`/fixtures/players?fixture=${f.id}`);
    const stats = await api(`/fixtures/statistics?fixture=${f.id}`);
    await storeDetails(f, stats, null, players, idx);
  } catch (e) {
    if (/date/i.test(e.message)) idx.details[f.id] = -1; // match trop ancien pour le plan gratuit : on passe au suivant
    else if (/plan/i.test(e.message)) idx.detailsBlocked = e.message; // le plan refuse ce mode : stats calculées à partir des scores
    else throw e;
  }
  return 2;
}

export async function runSync({ maxCalls = 3, budgetMs = 8000 } = {}) {
  const t0 = Date.now();
  const m = meta();
  const lock = await m.get("lock", { type: "json" });
  if (lock && lock.until > Date.now()) return { skipped: "busy" };
  await m.setJSON("lock", { until: Date.now() + 25000 });
  const log = [];
  let calls = 0, changed = false;
  let idx;
  try {
    idx = await loadIndex();
    // Formule payante détectée (quota annoncé par API-Football) : on lève les limites du gratuit
    let q = await quota();
    if (q.limit <= 100 && (!idx.planCheck || idx.planCheck + 3600e3 < Date.now())) {
      try { await api("/status"); } catch {}
      idx.planCheck = Date.now(); changed = true; q = await quota();
    }
    if (q.limit > 100) {
      if (idx.minDate) { delete idx.minDate; changed = true; log.push("formule payante : saison complète accessible"); }
      if (idx.mode === "single" || idx.detailsBlocked) { idx.mode = "ids"; idx.detailsBlocked = null; changed = true; }
      maxCalls = Math.max(maxCalls, 15);
    }
    // Nouvelles compétitions suivies : les jours déjà balayés sont repris pour les ajouter
    const sig = [...leagueIds()].sort().join(",");
    if (idx.leaguesSig !== sig) { idx.swept = {}; idx.leaguesSig = sig; changed = true; }
    const today = parisDate();
    const start = effectiveStart(idx);
    const followed = leagueIds();
    while (calls < maxCalls && Date.now() - t0 < budgetMs && (await canSpend("sync"))) {
      // 1. Jours pas encore balayés (ou balayés le jour même, donc incomplets)
      let target = null;
      for (let d = addDays(today, -1); d >= start; d = addDays(d, -1)) {
        const s = idx.swept[d];
        if (!s || s.on <= d) { target = d; break; }
      }
      if (target) {
        let res;
        try {
          res = await api(`/fixtures?date=${target}&timezone=Europe/Paris`);
        } catch (e) {
          // Plan gratuit : seules quelques dates autour d'aujourd'hui sont accessibles.
          const m2 = /try from (\d{4}-\d{2}-\d{2})/i.exec(e.message);
          if (!m2) throw e;
          calls++; idx.minDate = m2[1]; changed = true;
          log.push(`dates accessibles à partir du ${m2[1]}`);
          continue;
        }
        calls++;
        let n = 0;
        for (const x of res) if (followed.has(x.league?.id)) { idx.fixtures[x.fixture.id] = compact(x); n++; }
        idx.swept[target] = { on: today, n };
        changed = true;
        log.push(`jour ${target} : ${n} matchs`);
        continue;
      }
      // 2. Détails des matchs terminés, du plus récent au plus ancien
      const need = Object.values(idx.fixtures)
        .filter((f) => FINISHED.has(f.status) && !idx.details[f.id])
        .sort((a, b) => b.ts - a.ts);
      if (!need.length || idx.detailsBlocked) break;
      if (idx.mode === "single" && calls + 2 > maxCalls) break;
      calls += await fetchDetails(need.slice(0, 20), idx);
      changed = true;
      log.push(`détails : ${need.length} restants`);
    }
  } catch (e) {
    log.push("erreur : " + e.message);
  } finally {
    if (idx && changed) await saveIndex(idx);
    await m.setJSON("lock", { until: 0 });
    await m.setJSON("lastSync", { at: Date.now(), log });
  }
  return { calls, log };
}

/** Détails manquants pour une date précise (analyse d'hier), dans la limite du quota. */
export async function ensureDetails(ids) {
  const idx = await loadIndex();
  const missing = ids.filter((id) => !idx.details[id] && idx.fixtures[id] && FINISHED.has(idx.fixtures[id].status));
  if (!missing.length || idx.detailsBlocked || !(await canSpend("sync"))) return idx;
  const m = meta();
  const lock = await m.get("lock", { type: "json" });
  if (lock && lock.until > Date.now()) return idx;
  await m.setJSON("lock", { until: Date.now() + 20000 });
  try {
    await fetchDetails(missing.slice(0, 20).map((id) => idx.fixtures[id]), idx);
    await saveIndex(idx);
  } catch {} finally { await m.setJSON("lock", { until: 0 }); }
  return idx;
}

export const getDetails = (id) => detStore().get(String(id), { type: "json" });
export const getTeamPlayers = (teamId) => plStore().get(String(teamId), { type: "json" });

export async function syncStatus(idx) {
  const start = effectiveStart(idx);
  const today = parisDate();
  let days = 0, done = 0;
  for (let d = addDays(today, -1); d >= start; d = addDays(d, -1)) { days++; if (idx.swept[d] && idx.swept[d].on > d) done++; }
  const finished = Object.values(idx.fixtures).filter((f) => FINISHED.has(f.status));
  const withDet = finished.filter((f) => idx.details[f.id] > 0).length;
  const limited = !!idx.minDate;
  return {
    since: start, days, daysDone: done, matches: finished.length, detailed: withDet,
    pct: Math.round(((done / Math.max(1, days)) * 0.5 + (withDet / Math.max(1, finished.length)) * 0.5) * 100),
    mode: idx.mode, detailsBlocked: idx.detailsBlocked || null, limited,
  };
}
