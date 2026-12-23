/* Joueurs NBA : synchronisation jour par jour, agrégat, séries et défense par poste. Réseau simulé. */
import test from "node:test";
import assert from "node:assert/strict";
import { parisDate, addDays } from "../netlify/lib/dates.mjs";

process.env.BALLDONTLIE_KEY = "test";
const today = parisDate();
const noon = Date.parse(today + "T12:00:00Z");
process.env.NBA_SEASON_START = addDays(today, -3);
const { syncPlayers, playersDay } = await import("../netlify/lib/nba-players.mjs");

const TEAMS = [{ id: 1, abbreviation: "BOS", full_name: "Boston Celtics", name: "Celtics", city: "Boston", conference: "East" }, { id: 2, abbreviation: "MIA", full_name: "Miami Heat", name: "Heat", city: "Miami", conference: "East" }];
const stat = (day, pid, name, pos, team, pts, reb) => ({ min: "30", pts, reb, ast: 4, fg3m: 2, stl: 1, blk: 0, player: { id: pid, first_name: name, last_name: "X", position: pos, team_id: team }, team: { id: team }, game: { id: day.length + pid, date: day, home_team_id: 1, visitor_team_id: 2, home_team_score: 100, visitor_team_score: 90 } });
const page = (data) => new Response(JSON.stringify({ data, meta: {} }), { status: 200 });

test("synchronise les jours terminés puis calcule séries, ligne et défense par poste", async (t) => {
  t.mock.method(globalThis, "fetch", async (url) => {
    const u = String(url);
    if (u.includes("/v1/teams")) return page(TEAMS);
    if (u.includes("/v1/stats")) { const d = new URL(u).searchParams.get("dates[]"); const k = d.slice(-2) % 7; return page([stat(d, 10, "Jay", "F", 1, 20 + k, 8), stat(d, 20, "Bam", "C", 2, 12, 10 + k)]); }
    if (u.includes("/v1/games") && !u.includes(today)) return page([{ id: 5, status: "Final" }]);
    if (u.includes("/v1/games")) return page([{ id: 99, datetime: today + "T00:30:00Z", status: "scheduled", home_team: { id: 1 }, visitor_team: { id: 2 } }]);
    if (u.includes("/v1/player_injuries")) return page([{ player: { id: 20, first_name: "Bam", last_name: "X", team_id: 2 }, status: "Day-To-Day", description: "genou" }]);
    if (u.includes("player_props")) return new Response("{}", { status: 401 });
    return page([]);
  });
  const r = await syncPlayers(20000, noon);
  assert.equal(r.complete, true);
  const d = await playersDay(today);
  assert.equal(d.games.length, 1);
  const jay = d.players.find((p) => p.name === "Jay X");
  assert.equal(jay.team, "BOS"); assert.equal(jay.opp, "MIA");
  assert.ok(jay.stats.pts.line % 1 === 0.5, "ligne au demi-point");
  assert.ok(jay.stats.pts.score >= 0 && jay.stats.pts.score <= 100);
  assert.equal(jay.logs.length, 3);
  assert.equal(d.players.find((p) => p.name === "Bam X").injury.status, "Day-To-Day");
  assert.ok(d.defense.MIA.F.pts.rank >= 1, "défense de Miami contre les ailiers");
  assert.equal(d.backToBack.length, 2); // les deux équipes ont joué hier
});
