import test from "node:test";
import assert from "node:assert/strict";
import { bestFr, findFr, sameTeam, bookName } from "../netlify/lib/fr-odds.mjs";
import { playOdd } from "../netlify/lib/odds.mjs";

const ev = {
  home_team: "Paris Saint Germain", away_team: "Olympique Lyonnais",
  bookmakers: [
    { key: "winamax_fr", title: "Winamax (FR)", markets: [{ key: "h2h", outcomes: [{ name: "Paris Saint Germain", price: 1.45 }, { name: "Olympique Lyonnais", price: 6.5 }, { name: "Draw", price: 4.6 }] }, { key: "totals", outcomes: [{ name: "Over", point: 2.5, price: 1.55 }, { name: "Under", point: 2.5, price: 2.35 }] }] },
    { key: "betclic_fr", title: "Betclic (FR)", markets: [{ key: "h2h", outcomes: [{ name: "Paris Saint Germain", price: 1.48 }, { name: "Olympique Lyonnais", price: 6.2 }, { name: "Draw", price: 4.5 }] }, { key: "double_chance", outcomes: [{ name: "Paris Saint Germain or Draw", price: 1.1 }, { name: "Olympique Lyonnais or Draw", price: 2.9 }, { name: "Paris Saint Germain or Olympique Lyonnais", price: 1.2 }] }] },
  ],
};

test("meilleure cote française par marché, avec le nom du bookmaker", () => {
  const b = bestFr(ev);
  assert.deepEqual(b.home, { odd: 1.48, book: "Betclic" });
  assert.deepEqual(b.away, { odd: 6.5, book: "Winamax" });
  assert.equal(b.draw.odd, 4.6);
  assert.deepEqual(b.over25, { odd: 1.55, book: "Winamax" });
  assert.equal(b.under25.odd, 2.35);
  assert.equal(b.dcX2.odd, 2.9);
  assert.equal(b.dc1X.odd, 1.1);
  assert.equal(bookName({ title: "PMU (FR)" }), "PMU");
});

test("retrouve le match malgré des noms écrits différemment, sans confondre les clubs d'une même ville", () => {
  const data = { events: [
    { home: "Manchester United", away: "Everton", commence: "2026-12-01T20:00:00Z", best: { home: { odd: 1.9, book: "Unibet" } } },
    { home: "Paris Saint Germain", away: "Olympique Lyonnais", commence: "2026-12-01T20:00:00Z", best: { home: { odd: 1.48, book: "Betclic" } } },
  ] };
  assert.equal(findFr(data, { date: "2026-12-01T20:00:00+00:00", home: { name: "Paris Saint-Germain" }, away: { name: "Lyon" } }).home, "Paris Saint Germain");
  assert.equal(findFr(data, { date: "2026-12-01T20:00:00+00:00", home: { name: "Manchester City" }, away: { name: "Everton" } }), null);
  assert.equal(findFr(data, { date: "2026-12-03T20:00:00+00:00", home: { name: "Paris Saint-Germain" }, away: { name: "Lyon" } }), null);
  assert.ok(sameTeam("Bayern München", "Bayern Munich"));
});

test("en mode français seulement, pas de cote française = pas de pari", () => {
  const o = { home: 1.5, bookmaker: "Bet365", best: {}, frOnly: true };
  assert.equal(playOdd(o, "home"), null);
  assert.deepEqual(playOdd({ ...o, frOnly: false }, "home"), { odd: 1.5, book: "Bet365" });
  assert.deepEqual(playOdd({ ...o, best: { home: { odd: 1.52, book: "Winamax" } } }, "home"), { odd: 1.52, book: "Winamax" });
});
