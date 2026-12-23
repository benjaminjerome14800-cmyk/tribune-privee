import test from "node:test";
import assert from "node:assert/strict";
import { getStore } from "@netlify/blobs";
import { bestRung, settlePlayer, fairOdd } from "../netlify/lib/player-bets.mjs";
import { rungPick } from "../netlify/lib/player-rungs.mjs";
import { parisDate, addDays } from "../netlify/lib/dates.mjs";
import api from "../netlify/functions/nba.mjs";

const logs = (pts) => pts.map((p, i) => ({ d: `2026-12-${String(15 - (i % 14)).padStart(2, "0")}`, pts: p, reb: 3, ast: 2, min: 32 }));

test("palier joueur : palier proposé par les bookmakers, cote mini d'au moins 1,50", () => {
  // 20+ points : 7/10, 70 % sur 20, 70 % saison -> 65 % prudents, cote mini 1,54 ; 15+ (100 %) ne paie pas 1,50
  const pts = [30, 28, 25, 31, 22, 17, 29, 16, 24, 18, 21, 25, 28, 17, 23, 26, 19, 29, 18, 25];
  const r = bestRung(logs(pts), "pts");
  assert.equal(r.n, 20);
  assert.ok(fairOdd(r.prob) >= 1.5, `cote mini ${fairOdd(r.prob)}`);
  // Joueur trop régulier ou trop irrégulier : jamais de palier sous 1,50 ni de pari trop risqué
  for (const serie of [Array(20).fill(30), [30, 2, 3, 31, 2, 27, 2, 26, 2, 33, 2, 25, 2, 30, 2, 26, 2, 29, 2, 25]]) {
    const x = bestRung(logs(serie), "pts");
    assert.ok(x === null || (fairOdd(x.prob) >= 1.5 && x.prob >= 58));
  }
  assert.equal(bestRung(logs([30, 28, 25]), "pts"), null);
  // Aucun palier, quelle que soit la stat, ne donne une cote mini sous 1,50
  for (let seed = 0; seed < 200; seed++) {
    const g = Array.from({ length: 20 }, (_, i) => ({ d: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}`, pts: (seed * 7 + i * 13) % 40, reb: (seed + i * 3) % 15, ast: (seed * 3 + i) % 12, fg3m: (seed + i) % 6, min: 32 }));
    for (const k of ["pts", "reb", "ast", "fg3m", "pr", "pa", "ra"]) { const x = bestRung(g, k); if (x) assert.ok(fairOdd(x.prob) >= 1.5, `${k} ${x.n} ${x.prob}`); }
  }
});

test("règlement d'un pari joueur depuis la feuille de match", async () => {
  await getStore("nba-players").setJSON("agg", { done: "2026-12-16", players: { 7: { logs: [{ d: "2026-12-16", g: 99, pts: 24, reb: 5, ast: 3, min: 30 }] } } });
  const leg = { pid: 7, game: 99, gd: "2026-12-16", stat: "pts", need: 22 };
  assert.equal((await settlePlayer(leg, "2026-12-17")).status, "won");
  assert.equal((await settlePlayer({ ...leg, need: 25 }, "2026-12-17")).status, "lost");
  assert.equal(await settlePlayer({ ...leg, gd: "2026-12-17", game: 100 }, "2026-12-17"), null);
  assert.equal((await settlePlayer({ ...leg, gd: "2026-12-10", game: 100 }, "2026-12-17")).status, "void");
});

test("page Joueurs NBA : palier conseillé à 1,50+ ou rien", () => {
  const pts = [30, 28, 25, 31, 22, 17, 29, 16, 24, 18, 21, 25, 28, 17, 23, 26, 19, 29, 18, 25];
  const pk = rungPick(logs(pts), "pts");
  assert.equal(pk.n, 20);
  assert.ok(pk.fair >= 1.5);
  assert.equal(rungPick(logs(pts), "stl"), null);
});

test("pari gratuit du jour : un pari en attente sous 1,50 n'est plus affiché", async () => {
  const d = parisDate(), legs = [{ sport: "NBA", market: "x", match: "A – B" }];
  await getStore("proposes").setJSON(addDays(d, 1), { date: addDays(d, 1), list: [] });
  await getStore("proposes").setJSON(d, { date: d, list: [
    { id: "bas", legs, status: "pending", odd: null, fair: 1.14, at: 1 },
    { id: "ok", legs, status: "pending", odd: 1.6, fair: 1.6, at: 2 },
  ] });
  const r = await (await api(new Request("https://site.test/api/nba?r=gratuit"))).json();
  assert.equal(r.today.id, "ok");
});
