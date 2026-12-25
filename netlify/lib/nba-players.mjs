/* Joueurs NBA façon « matchup » : séries par stat, lignes, défense adverse par poste, absents, back-to-back.
   Source unique : BALLDONTLIE (/v1/stats jour par jour, /v1/games, /v1/teams, /v1/player_injuries, lignes /v2/odds/player_props si l'abonnement le permet).
   Les stats des matchs terminés sont stockées jour par jour (Netlify Blobs), puis agrégées une fois : aucune requête lourde à l'ouverture de la page. */
import { getStore } from "@netlify/blobs";
import { rungPick, homeRung } from "./player-rungs.mjs";
import { nbaFetch } from "./nba-rate.mjs";
import { addDays, parisDate } from "./dates.mjs";

const store = () => getStore({ name: "nba-players", consistency: "strong" });
const KEY = () => (process.env.BALLDONTLIE_KEY || "").trim();
export const playersEnabled = () => !!KEY();
const SEASON_START = () => process.env.NBA_SEASON_START || "2026-10-20";
const num = (x) => (x === null || x === undefined || x === "" ? null : Number.isFinite(+x) ? +x : null);
const r1 = (x) => Math.round(x * 10) / 10;
/** Cote américaine (-150, +120) en cote décimale, ou null. */
const decimal = (v) => { const n = num(v); return n === null || Math.abs(n) < 100 ? null : Math.round((1 + (n > 0 ? n / 100 : -100 / n)) * 100) / 100; };
const mean = (xs) => (xs.length ? r1(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/** Stats suivies : clé, libellé, calcul depuis une ligne compacte. */
export const STATS = {
  pts: ["Points", (g) => g.pts], reb: ["Rebonds", (g) => g.reb], ast: ["Passes", (g) => g.ast], fg3m: ["3 points", (g) => g.fg3m],
  pr: ["Pts+Reb", (g) => g.pts + g.reb], pa: ["Pts+Pas", (g) => g.pts + g.ast], ra: ["Reb+Pas", (g) => g.reb + g.ast],
  stl: ["Interceptions", (g) => g.stl], blk: ["Contres", (g) => g.blk],
};
const POS = (p) => { const c = String(p || "").toUpperCase()[0]; return c === "G" ? "G" : c === "C" ? "C" : c === "F" ? "F" : ""; };
export const POS_NAMES = { G: "Arrières", F: "Ailiers", C: "Pivots" };

async function bdl(path, pages = 6) {
  const url = new URL(path, "https://api.balldontlie.io");
  const rows = [];
  for (let i = 0; i < pages; i++) {
    const r = await nbaFetch(url.href, { headers: { Authorization: KEY() }, signal: AbortSignal.timeout(5000) });
    if (r.status === 401 || r.status === 403) { const e = new Error("non inclus dans l'abonnement"); e.denied = true; throw e; }
    if (!r.ok) throw new Error("BALLDONTLIE " + r.status);
    const body = await r.json();
    rows.push(...(body.data || []));
    if (body.meta?.next_cursor == null) break;
    url.searchParams.set("cursor", body.meta.next_cursor);
  }
  return rows;
}

async function teams() {
  const s = store(), cached = await s.get("teams", { type: "json" });
  if (cached?.length) return cached;
  const rows = (await bdl("/v1/teams?per_page=100", 1)).filter((t) => t.conference && t.id <= 30).map((t) => ({ id: t.id, abbr: t.abbreviation, name: t.full_name, city: t.city, short: t.name }));
  if (rows.length) await s.setJSON("teams", rows);
  return rows;
}

const compact = (r) => {
  const g = r.game || {}, team = r.team?.id ?? r.player?.team_id, home = g.home_team_id === team;
  const min = num(String(r.min ?? "").split(":")[0]);
  if (!r.player?.id || !g.id || !min) return null;
  return { g: g.id, d: String(g.date).slice(0, 10), p: r.player.id, n: `${r.player.first_name} ${r.player.last_name}`, pos: POS(r.player.position), t: team, o: home ? g.visitor_team_id : g.home_team_id, h: home ? 1 : 0, min,
    pts: num(r.pts) || 0, reb: num(r.reb) || 0, ast: num(r.ast) || 0, fg3m: num(r.fg3m) || 0, stl: num(r.stl) || 0, blk: num(r.blk) || 0, w: g.home_team_score != null ? ((home ? g.home_team_score > g.visitor_team_score : g.visitor_team_score > g.home_team_score) ? 1 : 0) : null };
};

/** Dernier jour NBA (date US) dont tous les matchs sont normalement finis. Les matchs du soir se jouent la nuit à Paris :
    avant 8 h, la veille n'est pas encore terminée. */
export const lastFinishedDay = (now = Date.now()) => addDays(parisDate(new Date(now - 8 * 3600e3)), -1);
const gameOver = (g) => g.postponed === true || /final|postpon|cancel/i.test(String(g.status || ""));
/* v2 (23/12/2026) : avant, chaque journée était enregistrée à minuit, avant les matchs de la nuit, et jamais relue. */
const META_V = 2, RELOAD_AFTER = "2026-12-15";

/** Récupère les jours manquants (matchs terminés) puis reconstruit l'agrégat. Reprend là où il s'est arrêté :
    la progression est enregistrée après chaque jour, même si la fonction est coupée en cours de route. */
export async function syncPlayers(budgetMs = 20000, now = Date.now()) {
  if (!playersEnabled()) return { ok: false, reason: "BALLDONTLIE_KEY manquante" };
  const t0 = Date.now(), s = store();
  const meta = (await s.get("meta", { type: "json" })) || { done: addDays(SEASON_START(), -1), v: META_V };
  const last = lastFinishedDay(now);
  // Journées enregistrées trop tôt par l'ancienne version : on les relit une fois
  let day = meta.v !== META_V && meta.done > RELOAD_AFTER ? RELOAD_AFTER : meta.done, fetched = 0, error = null;
  await teams().catch((e) => { error = String(e.message || e); });
  while (!error && day < last && Date.now() - t0 < budgetMs - 3000) {
    const next = addDays(day, 1);
    try {
      // Journée récente : on attend que tous ses matchs soient terminés avant de l'enregistrer
      if (next >= addDays(last, -1) && !(await bdl(`/v1/games?dates[]=${next}&per_page=100`, 1)).every(gameOver)) break;
      const rows = (await bdl(`/v1/stats?dates[]=${next}&per_page=100`)).map(compact).filter(Boolean);
      await s.setJSON("day-" + next, rows);
      day = next; fetched++;
      await s.setJSON("meta", { done: day, v: META_V, at: Date.now(), error: null });
    } catch (e) { error = String(e.message || e); }
  }
  await s.setJSON("meta", { done: day, v: META_V, at: Date.now(), error });
  const agg = await s.get("agg", { type: "json" });
  if (fetched > 0 || agg?.done !== day || !Object.keys(agg.players || {}).length) await buildAgg(day);
  return { ok: !error, done: day, fetched, complete: day >= last, error };
}

/** Avancement du chargement de la saison (affiché tant que la page n'a pas de données). */
export async function syncStatus() {
  const meta = (await store().get("meta", { type: "json" })) || null;
  return { start: SEASON_START(), done: meta?.done || null, last: lastFinishedDay(), error: meta?.error || null, at: meta?.at || null };
}

/** Agrégat : historique par joueur (récent d'abord) et stats concédées par équipe et par poste. */
export async function buildAgg(done) {
  const s = store(), { blobs } = await s.list({ prefix: "day-" });
  const days = (await Promise.all(blobs.map((b) => s.get(b.key, { type: "json" })))).flat().filter(Boolean);
  const players = {}, allowed = {};
  for (const r of days) {
    const pl = (players[r.p] ||= { id: r.p, n: r.n, pos: r.pos, t: r.t, logs: [] });
    pl.logs.push(r);
    // Concédé par l'adversaire à ce poste, par match
    if (r.pos && r.min >= 10) {
      const k = `${r.o}|${r.pos}`, a = (allowed[k] ||= { games: new Set(), sum: Object.fromEntries(Object.keys(STATS).map((x) => [x, 0])) });
      a.games.add(r.g);
      for (const [x, [, f]] of Object.entries(STATS)) a.sum[x] += f(r);
    }
  }
  for (const pl of Object.values(players)) {
    pl.logs.sort((a, b) => b.d.localeCompare(a.d));
    pl.t = pl.logs[0].t; pl.pos = pl.logs.find((x) => x.pos)?.pos || "";
    pl.logs = pl.logs.slice(0, 82).map(({ p, n, pos, t, ...x }) => x);
  }
  // Rang défensif : 1 = concède le moins, 30 = concède le plus (favorable à l'attaquant)
  const defense = {};
  for (const pos of ["G", "F", "C"]) for (const x of Object.keys(STATS)) {
    const rows = Object.entries(allowed).filter(([k]) => k.endsWith("|" + pos)).map(([k, a]) => ({ team: +k.split("|")[0], v: r1(a.sum[x] / a.games.size) }));
    rows.sort((a, b) => a.v - b.v).forEach((r, i) => { ((defense[r.team] ||= {})[pos] ||= {})[x] = { v: r.v, rank: i + 1, of: rows.length }; });
  }
  await s.setJSON("agg", { at: Date.now(), done, players, defense });
  return { players: Object.keys(players).length };
}

const pct = (logs, f, line) => (logs.length ? Math.round((logs.filter((g) => f(g) > line).length / logs.length) * 100) : null);
/** Ligne de référence quand aucun bookmaker n'en donne : moyenne des 10 derniers arrondie au demi-point le plus proche en dessous. */
const refLine = (v) => (v == null ? null : Math.max(0.5, Math.round(v) - 0.5));

/** Matchs du jour (date US = date de Paris pour les matchs du soir) avec tous les joueurs et leurs séries. */
export async function playersDay(date = parisDate()) {
  if (!playersEnabled()) return { error: "Statistiques joueurs indisponibles : BALLDONTLIE_KEY manquante." };
  const s = store();
  let st = await syncStatus();
  // Saison pas encore entièrement chargée : on avance un peu à l'ouverture de la page (aucun coût IA, abonnement BALLDONTLIE à forfait).
  if (!st.done || st.done < st.last) { await syncPlayers(8000).catch(() => {}); st = await syncStatus(); }
  const agg = await s.get("agg", { type: "json" });
  const loading = !st.done || st.done < st.last ? { done: st.done, start: st.start, last: st.last, error: st.error } : null;
  if (!agg || !Object.keys(agg.players || {}).length) return { error: st.error ? `Chargement des stats bloqué (${st.error}).` : `Chargement de la saison en cours${st.done ? ` : matchs chargés jusqu'au ${st.done.split("-").reverse().join("/")}` : ""}. Reviens dans quelques minutes.`, loading };
  const T = Object.fromEntries((await teams()).map((t) => [t.id, t]));
  const cache = await s.get("today-" + date, { type: "json" });
  let games, injuries, props = {}, offers = {};
  if (cache && Date.now() - cache.at < 10 * 60e3) ({ games, injuries, props, offers = {} } = cache);
  else {
    games = (await bdl(`/v1/games?dates[]=${date}&per_page=100`, 1).catch(() => [])).map((g) => ({ id: g.id, date: g.datetime || g.date, status: g.status, home: g.home_team?.id, away: g.visitor_team?.id, hs: g.home_team_score, as: g.visitor_team_score }));
    injuries = (await bdl("/v1/player_injuries?per_page=100", 3).catch(() => [])).map((r) => ({ p: r.player?.id, n: `${r.player?.first_name || ""} ${r.player?.last_name || ""}`.trim(), t: r.player?.team_id, status: r.status, desc: r.description || "", back: r.return_date || null }));
    for (const g of games) {
      try {
        for (const r of await bdl(`/v2/odds/player_props?game_id=${g.id}`, 2)) {
          const type = { points: "pts", rebounds: "reb", assists: "ast", threes: "fg3m", points_rebounds: "pr", points_assists: "pa", rebounds_assists: "ra" }[r.prop_type];
          if (!type || num(r.line_value) == null || !r.player_id) continue;
          ((props[r.player_id] ||= {})[type] ||= { line: +r.line_value, book: r.vendor || "" });
          // Vraies cotes « au moins n » : la plus basse des bookmakers relevés (« plus de 19,5 » = au moins 20)
          const m = r.market || {}, over = m.type === "milestone" ? m.odds : m.over_odds, odd = decimal(over);
          if (!odd) continue;
          const n = m.type === "milestone" ? Math.ceil(+r.line_value) : Math.floor(+r.line_value) + 1, o = ((offers[r.player_id] ||= {})[type] ||= {});
          o[n] = Math.min(o[n] ?? Infinity, odd);
        }
      } catch (e) { if (e.denied) break; }
    }
    await s.setJSON("today-" + date, { at: Date.now(), games, injuries, props, offers }).catch(() => {});
  }
  const yesterday = new Set(Object.values(agg.players).flatMap((p) => (p.logs[0]?.d === addDays(date, -1) ? [p.t] : [])));
  const out = Object.values(agg.players).flatMap((pl) => {
    const g = games.find((x) => x.home === pl.t || x.away === pl.t);
    if (!g || pl.logs.length < 3 || pl.logs[0].d < addDays(date, -21)) return []; // joueurs actifs seulement
    const opp = g.home === pl.t ? g.away : g.home, inj = injuries.find((x) => x.p === pl.id);
    const L = pl.logs, avgMin = mean(L.slice(0, 10).map((x) => x.min));
    const stats = {};
    for (const [x, [, f]] of Object.entries(STATS)) {
      const season = mean(L.map(f)), l10 = mean(L.slice(0, 10).map(f)), line = props[pl.id]?.[x]?.line ?? refLine(l10 ?? season);
      const vsOpp = L.filter((y) => y.o === opp), def = agg.defense[opp]?.[pl.pos]?.[x];
      const h = { season: pct(L, f, line), l5: pct(L.slice(0, 5), f, line), l10: pct(L.slice(0, 10), f, line), l20: pct(L.slice(0, 20), f, line), opp: vsOpp.length ? pct(vsOpp, f, line) : null, oppN: vsOpp.length };
      const defScore = def ? Math.round(((def.rank - 1) / Math.max(1, def.of - 1)) * 100) : 50;
      const score = Math.round(0.35 * (h.l10 ?? 50) + 0.2 * (h.l5 ?? 50) + 0.2 * (h.season ?? 50) + 0.25 * defScore);
      stats[x] = { season, l10, line, book: props[pl.id]?.[x]?.book || "", h, score, pick: rungPick(L, x), home: homeRung(L, x, offers[pl.id]?.[x]) };
    }
    return [{ id: pl.id, name: pl.n, pos: pl.pos, team: T[pl.t]?.abbr || "", teamName: T[pl.t]?.name || "", opp: T[opp]?.abbr || "", oppName: T[opp]?.short || T[opp]?.name || "", home: g.home === pl.t, game: g.id, min: avgMin, gp: L.length,
      injury: inj ? { status: inj.status, desc: inj.desc, back: inj.back } : null, b2b: yesterday.has(pl.t), stats,
      logs: L.slice(0, 20).map((y) => ({ d: y.d, o: T[y.o]?.abbr || "", h: y.h, w: y.w, min: y.min, pts: y.pts, reb: y.reb, ast: y.ast, fg3m: y.fg3m, stl: y.stl, blk: y.blk })) }];
  });
  const defense = {};
  for (const g of games) for (const t of [g.home, g.away]) defense[T[t]?.abbr || t] = agg.defense[t] || {};
  return { date, at: agg.at, games: games.map((g) => ({ ...g, home: T[g.home]?.abbr, away: T[g.away]?.abbr, homeName: T[g.home]?.name, awayName: T[g.away]?.name })), players: out, injuries: injuries.filter((x) => games.some((g) => g.home === x.t || g.away === x.t)).map((x) => ({ ...x, team: T[x.t]?.abbr || "" })), defense, loading, backToBack: [...yesterday].filter((t) => games.some((g) => g.home === t || g.away === t)).map((t) => T[t]?.abbr), props: Object.keys(props).length > 0 };
}
