import test from "node:test";
import assert from "node:assert/strict";
import { getStore } from "@netlify/blobs";
import { bestRung, settlePlayer } from "../netlify/lib/player-bets.mjs";

const logs = (pts) => pts.map((p, i) => ({ d: `2026-12-${String(15 - (i % 14)).padStart(2, "0")}`, pts: p, reb: 3, ast: 2, min: 32 }));

test("palier joueur : le plus haut « au moins N » atteint 9/10, 85 % sur 20 et 80 % sur la saison", () => {
  const r = bestRung(logs([30, 28, 25, 31, 22, 27, 29, 26, 24, 33, 21, 25, 28, 30, 23, 26, 27, 29, 18, 25]), "pts");
  assert.equal(r.n, 23);
  assert.ok(r.prob >= 75 && r.prob <= 88);
  assert.equal(bestRung(logs([30, 2, 3, 31, 2, 27, 2, 26, 2, 33, 2, 25, 2, 30, 2, 26, 2, 29, 2, 25]), "pts"), null);
  assert.equal(bestRung(logs([30, 28, 25]), "pts"), null);
});

test("règlement d'un pari joueur depuis la feuille de match", async () => {
  await getStore("nba-players").setJSON("agg", { players: { 7: { logs: [{ d: "2026-12-16", g: 99, pts: 24, reb: 5, ast: 3, min: 30 }] } } });
  const leg = { pid: 7, game: 99, gd: "2026-12-16", stat: "pts", need: 22 };
  assert.equal((await settlePlayer(leg, "2026-12-17")).status, "won");
  assert.equal((await settlePlayer({ ...leg, need: 25 }, "2026-12-17")).status, "lost");
  assert.equal(await settlePlayer({ ...leg, gd: "2026-12-17", game: 100 }, "2026-12-17"), null);
  assert.equal((await settlePlayer({ ...leg, gd: "2026-12-10", game: 100 }, "2026-12-17")).status, "void");
});
