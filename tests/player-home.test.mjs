/* Paris offerts sur l'accueil : environ 75 % de chances et vraie cote à 1,50 ou plus, en plus des paris des membres. */
import test from "node:test";
import assert from "node:assert/strict";
import { getStore } from "@netlify/blobs";
import { parisDate, addDays } from "../netlify/lib/dates.mjs";
import { betPost } from "../netlify/lib/com.mjs";

process.env.BALLDONTLIE_KEY = "test";
const { addPlayerBets } = await import("../netlify/lib/player-bets.mjs");
const { addHomeBets, homeMatch } = await import("../netlify/lib/home-bets.mjs");
const { lastFinishedDay } = await import("../netlify/lib/nba-players.mjs");

test("un seul pari joueur offert, en plus des paris membres, sans doublon au passage suivant", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 401 }));
  const today = parisDate(), next = addDays(today, 1), last = lastFinishedDay(), s = getStore("nba-players");
  // `ok` matchs sur 10 à 22 points, les autres à 11 ; équipe au repos la veille
  const player = (id, team, opp, ok) => ({ id, n: "Joueur " + id, pos: "G", t: team, logs: Array.from({ length: 30 }, (_, i) => ({ g: i, d: addDays(today, -3 - i), o: opp, h: 1, w: 1, min: 34, pts: i % 10 < ok ? 22 : 11, reb: 0, ast: 0, fg3m: 0, stl: 0, blk: 0 })) });
  await s.setJSON("teams", [1, 2, 3, 4].map((id) => ({ id, abbr: "T" + id, name: "Equipe " + id, short: "E" + id })));
  await s.setJSON("meta", { done: last, v: 2, at: Date.now() });
  await s.setJSON("agg", { at: Date.now(), done: last, defense: {}, players: { 1: player(1, 1, 2, 7), 2: player(2, 3, 4, 8) } });
  const kickoff = new Date(Date.now() + 5 * 3600e3).toISOString();
  await s.setJSON("today-" + today, { at: Date.now(), injuries: [], props: {}, offers: { 2: { pts: { 20: 1.62 } } }, games: [{ id: 91, date: kickoff, home: 1, away: 2 }, { id: 92, date: kickoff, home: 3, away: 4 }] });

  assert.equal(await addHomeBets(next, today, []), 1);
  assert.equal(await addPlayerBets(next, today), 1);
  const { list } = await getStore("proposes").get(next);
  const home = list.filter((p) => p.offert), members = list.filter((p) => !p.offert);
  assert.equal(home.length, 1);
  assert.equal(home[0].legs[0].pid, 2);
  assert.equal(home[0].prob, 75);
  assert.equal(home[0].fair, 1.5);
  assert.equal(members.length, 1);
  assert.ok(members[0].fair >= 1.5);
  assert.equal(await addHomeBets(next, today, []), 0);
  assert.equal(await addPlayerBets(next, today), 0);
  assert.match(betPost(home[0], false).tg, /offert sur l'accueil/);
  assert.doesNotMatch(betPost(home[0], false).tg, /Joueur 2/);
  assert.match(betPost(members[0], false).tg, /réservé aux membres/);
});

test("pari de match offert : cote française à 1,50 ou plus, environ 75 %, écart avec le marché limité", () => {
  const date = new Date(Date.now() + 5 * 3600e3).toISOString();
  const card = (margin, home, away) => [{ game: { id: 7, status: "scheduled", home: "A", away: "B", date }, projected: [110 + margin, 110], odds: { home_team: "A", away_team: "B",
    bookmakers: [{ title: "Winamax (FR)", markets: [{ key: "h2h", outcomes: [{ name: "A", price: home }, { name: "B", price: away }] }] }] } }];
  const p = homeMatch(card(13.5, 1.5, 2.65)); // marché 64 %, modèle 84 %
  assert.equal(p.legs[0].market, "Victoire A");
  assert.ok(p.prob >= 72 && p.prob <= 80 && p.odd === 1.5);
  assert.equal(homeMatch(card(13.5, 1.33, 3.4)), null); // cote sous 1,50
  assert.equal(homeMatch(card(30, 1.6, 2.4)), null); // modèle trop loin du marché
  assert.equal(homeMatch(card(13.5, 1.5, 2.65), new Set(["nba-7"])), null); // match déjà pris
});
