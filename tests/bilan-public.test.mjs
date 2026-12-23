/* Bilan public : paris réglés seulement, et paris joueurs réglés sur des feuilles de match complètes. */
import test from "node:test";
import assert from "node:assert/strict";
import { getStore } from "@netlify/blobs";
process.env.BALLDONTLIE_KEY = "test";
const { syncPlayers, lastFinishedDay } = await import("../netlify/lib/nba-players.mjs");
const { settlePlayer } = await import("../netlify/lib/player-bets.mjs");
const { fixPlayerBets, refreshProposesSummary, getProposes } = await import("../netlify/lib/proposes.mjs");
const { default: api } = await import("../netlify/functions/nba.mjs");

const page = (data) => new Response(JSON.stringify({ data, meta: {} }), { status: 200 });
const leg = (x) => ({ sport: "NBA", fam: "player", match: "A – B", market: "Joueur : au moins 15 points", pid: 7, game: 1, stat: "pts", need: 15, gd: "2026-12-21", kickoff: "2026-12-21T00:30:00Z", fair: 1.52, status: "pending", ...x });
const bet = (id, l, status) => ({ id, legs: [{ ...l, status }], status, odd: null, fair: 1.52, stake: 0.5, analysis: "analyse privée", pourquoi: "privé", at: 1 });
const store = () => getStore("proposes"), nba = () => getStore("nba-players");
const publicList = async () => { const r = await api(new Request("https://site.test/api/nba?r=bilan-public")); assert.equal(r.status, 200); return r.json(); };

test("la journée NBA n'est close qu'après la nuit, à 8 h à Paris", () => {
  assert.equal(lastFinishedDay(Date.parse("2026-12-22T23:00:00Z")), "2026-12-21"); // minuit à Paris
  assert.equal(lastFinishedDay(Date.parse("2026-12-23T06:30:00Z")), "2026-12-21");
  assert.equal(lastFinishedDay(Date.parse("2026-12-23T07:30:00Z")), "2026-12-22");
});

test("une journée avec un match en cours n'est pas enregistrée ; l'ancienne version est relue", async (t) => {
  let status = "3rd Qtr"; const asked = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const u = new URL(url), d = u.searchParams.get("dates[]");
    if (u.pathname === "/v1/games") return page([{ id: 1, status: d === "2026-12-22" ? status : "Final" }]);
    if (u.pathname === "/v1/stats") { asked.push(d); return page([{ min: "30", pts: 20, reb: 5, ast: 1, player: { id: 7, first_name: "J", last_name: "X", position: "G", team_id: 1 }, team: { id: 1 }, game: { id: Number(d.slice(-2)), date: d, home_team_id: 1, visitor_team_id: 2 } }]); }
    return page([]);
  });
  await nba().setJSON("meta", { done: "2026-12-22" }); // écrit par l'ancienne version, à minuit
  const now = Date.parse("2026-12-23T08:00:00Z");
  assert.equal((await syncPlayers(20000, now)).done, "2026-12-21");
  assert.equal(asked[0], "2026-12-16");
  status = "Final";
  assert.equal((await syncPlayers(20000, now)).done, "2026-12-22");
  asked.length = 0;
  await syncPlayers(20000, now);
  assert.deepEqual(asked, []); // plus rien à relire
});

test("match du soir : réglé par son identifiant, jamais avant que la journée soit close", async () => {
  const agg = (done, pts) => nba().setJSON("agg", { done, players: { 7: { logs: [{ d: "2026-12-20", g: 1, pts, reb: 1, ast: 1, min: 30 }] } } });
  await agg("2026-12-19", 4);
  assert.equal(await settlePlayer(leg(), "2026-12-25"), null);
  await agg("2026-12-20", 17);
  assert.deepEqual(await settlePlayer(leg(), "2026-12-21"), { status: "won", result: "17" });
});

test("bilan public : gagnés, perdus et annulés, sans pari en cours ni contenu membre ; correction unique", async () => {
  await nba().setJSON("agg", { done: "2026-12-22", players: { 7: { logs: [{ d: "2026-12-20", g: 1, pts: 17, reb: 1, ast: 1, min: 30 }] }, 8: { logs: [{ d: "2026-12-20", g: 1, pts: 3, reb: 1, ast: 1, min: 30 }] } } });
  await store().setJSON("2026-12-15", { date: "2026-12-15", list: [bet("ancien", leg({ fam: "ml", market: "avant" }), "lost")] });
  await store().setJSON("2026-12-21", { date: "2026-12-21", list: [
    bet("a", leg({ result: "9" }), "lost"), bet("b", leg({ pid: 8, market: "Autre : au moins 15 points" }), "pending"),
    bet("c", leg({ fam: "ml", market: "Victoire A", result: "110-100" }), "won"), bet("d", leg({ fam: "ml", market: "EN COURS" }), "pending"), bet("e", leg({ pid: 9, market: "Absent : au moins 15 points" }), "pending")] });
  await refreshProposesSummary();
  assert.equal((await publicList()).list, null); // rien de public avant la correction
  assert.match(await fixPlayerBets("2026-12-23"), /lost \(9\) -> won \(17\).*pending \(–\) -> lost \(3\).*pending \(–\) -> void/);
  assert.equal(await fixPlayerBets("2026-12-23"), "déjà fait");
  assert.deepEqual((await getProposes("2026-12-21")).list[0].avant, { status: "lost", result: "9" });
  const d = await publicList(), txt = JSON.stringify(d);
  assert.equal(d.since, "2026-12-16");
  assert.deepEqual(d.list.map((x) => x.statut).sort(), ["lost", "void", "won", "won"]);
  for (const secret of ["EN COURS", "avant", "analyse", "privé", "stake", "roi", "reussite"]) assert.ok(!txt.includes(secret), secret);
  await store().setJSON("2026-12-22", { date: "2026-12-22", list: [bet("v", leg({ kickoff: "2026-12-21T21:00:00Z" }), "void")] });
  await refreshProposesSummary();
  const v = (await publicList()).list.find((x) => x.statut === "void" && x.pari.startsWith("Joueur"));
  assert.ok(v);
  assert.equal(v.date, "2026-12-21"); // match à 22 h à Paris : la date affichée est celle du match
  assert.equal((await api(new Request("https://site.test/api/nba?r=bilan"))).status, 401); // les statistiques restent aux admins
});
