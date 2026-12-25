/* Publication des paris joueurs de la nuit : paris membres à 1,50 minimum + un pari à environ 75 % offert sur l'accueil. */
import test from "node:test";
import assert from "node:assert/strict";
import { getStore } from "@netlify/blobs";
import { parisDate, addDays } from "../netlify/lib/dates.mjs";
import { betPost } from "../netlify/lib/com.mjs";

process.env.BALLDONTLIE_KEY = "test";
const { addPlayerBets } = await import("../netlify/lib/player-bets.mjs");
const { lastFinishedDay } = await import("../netlify/lib/nba-players.mjs");

test("un seul pari offert à environ 75 %, en plus des paris membres, sans doublon au passage suivant", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 401 }));
  const today = parisDate(), next = addDays(today, 1), last = lastFinishedDay(), s = getStore("nba-players");
  // `ok` matchs sur 10 à 22 points, les autres à 11 ; équipe au repos la veille
  const player = (id, team, opp, ok) => ({ id, n: "Joueur " + id, pos: "G", t: team, logs: Array.from({ length: 30 }, (_, i) => ({ g: i, d: addDays(today, -3 - i), o: opp, h: 1, w: 1, min: 34, pts: i % 10 < ok ? 22 : 11, reb: 0, ast: 0, fg3m: 0, stl: 0, blk: 0 })) });
  await s.setJSON("teams", [1, 2, 3, 4].map((id) => ({ id, abbr: "T" + id, name: "Equipe " + id, short: "E" + id })));
  await s.setJSON("meta", { done: last, v: 2, at: Date.now() });
  await s.setJSON("agg", { at: Date.now(), done: last, defense: {}, players: { 1: player(1, 1, 2, 7), 2: player(2, 3, 4, 8) } });
  const kickoff = new Date(Date.now() + 5 * 3600e3).toISOString();
  await s.setJSON("today-" + today, { at: Date.now(), injuries: [], props: {}, games: [{ id: 91, date: kickoff, home: 1, away: 2 }, { id: 92, date: kickoff, home: 3, away: 4 }] });

  assert.equal(await addPlayerBets(next, today), 2);
  const { list } = await getStore("proposes").get(next);
  const home = list.filter((p) => p.offert), members = list.filter((p) => !p.offert);
  assert.equal(home.length, 1);
  assert.equal(home[0].legs[0].pid, 2);
  assert.equal(home[0].prob, 75);
  assert.equal(home[0].fair, 1.34);
  assert.equal(members.length, 1);
  assert.ok(members[0].fair >= 1.5);
  assert.equal(await addPlayerBets(next, today), 0);
  assert.match(betPost(home[0], false).tg, /offert sur l'accueil/);
  assert.doesNotMatch(betPost(home[0], false).tg, /Joueur 2/);
  assert.match(betPost(members[0], false).tg, /réservé aux membres/);
});
