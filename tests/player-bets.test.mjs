import test from "node:test";
import assert from "node:assert/strict";
import { getStore } from "@netlify/blobs";
import { bestRung, settlePlayer, fairOdd } from "../netlify/lib/player-bets.mjs";
import { rungPick, homeRung } from "../netlify/lib/player-rungs.mjs";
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

test("page Joueurs NBA : cote mini toujours entre 1,50 et 2, ligne « plus de N,5 » si aucun palier rond ne convient", () => {
  // 10+ : 100 %, 15+ : 25 % -> aucun palier rond ; 12+ : 70 % -> 65 % prudents
  const r = rungPick(logs([12, 13, 11, 15, 12, 10, 14, 12, 11, 15, 12, 10, 15, 12, 13, 11, 15, 12, 10, 15]), "pts");
  assert.equal(r.line, true);
  assert.equal(r.n, 12);
  let found = 0;
  for (let seed = 0; seed < 200; seed++) {
    const g = Array.from({ length: 30 }, (_, i) => ({ pts: (seed * 7 + i * 13) % 40, reb: (seed + i * 3) % 15, ast: (seed * 3 + i) % 12, fg3m: (seed + i) % 6, stl: (seed + i) % 4, blk: i % 3, min: 32 }));
    for (const k of ["pts", "reb", "ast", "fg3m", "pr", "pa", "ra", "stl", "blk"]) { const x = rungPick(g, k); if (x) { found++; assert.ok(x.fair >= 1.5 && x.fair <= 2, `${k} ${x.n} ${x.fair}`); } }
  }
  assert.ok(found > 1000);
});

test("pari joueur de l'accueil : environ 75 % de chances et vraie cote d'au moins 1,50, sinon rien", () => {
  // 20+ points : 8/10, 80 % sur 20 et sur la saison -> 75 % prudents
  const l = logs([30, 28, 25, 31, 22, 17, 29, 26, 24, 18, 21, 25, 28, 17, 23, 26, 19, 29, 28, 25]);
  const r = homeRung(l, "pts", { 20: 1.62, 30: 4 });
  assert.deepEqual([r.n, r.prob, r.odd], [20, 75, 1.62]);
  assert.equal(homeRung(l, "pts", { 20: 1.4 }), null); // cote trop basse
  assert.equal(homeRung(l, "pts", { 20: 2.4 }), null); // écart de plus de 25 points : suspect
  assert.equal(homeRung(l, "pts", undefined), null); // aucune vraie cote
});

const inHours = (h) => new Date(Date.now() + h * 3600e3).toISOString();
const bet = (id, at, h, x = {}) => ({ id, legs: [{ sport: "NBA", market: "x", match: "A – B", kickoff: h === null ? null : inHours(h) }], status: "pending", odd: 1.6, fair: 1.6, at, ...x });
const gratuit = async (today, tomorrow = []) => {
  const d = parisDate();
  await getStore("proposes").setJSON(d, { date: d, list: today });
  await getStore("proposes").setJSON(addDays(d, 1), { date: addDays(d, 1), list: tomorrow });
  return (await api(new Request("https://site.test/api/nba?r=gratuit"))).json();
};

test("pari gratuit du jour : un pari en attente sous 1,50 n'est plus affiché", async () => {
  const r = await gratuit([bet("bas", 1, 3, { odd: null, fair: 1.14 }), bet("ok", 2, 3)]);
  assert.equal(r.today.id, "ok");
});

test("pari gratuit du jour : le pari à 75 % passe avant les autres et n'est jamais remplacé", async () => {
  const offert = (h) => bet("offert", 5, h, { odd: null, fair: 1.5, prob: 75, offert: true });
  assert.equal((await gratuit([bet("membres", 1, 3), offert(4)])).today.id, "offert");
  assert.deepEqual(await gratuit([bet("membres", 1, 3), offert(-1)]), { today: null, paris: [], started: true });
  assert.equal((await gratuit([offert(4), { ...offert(5), id: "offert2" }, bet("membres", 1, 3)])).paris.length, 2);
});

test("pari gratuit du jour : match commencé ou réglé, masqué sans dévoiler un pari réservé aux membres", async () => {
  for (const vu of [bet("offert", 1, -1), bet("offert", 1, -7, { status: "won" })]) {
    const r = await gratuit([vu, bet("membres", 2, 3)]);
    assert.deepEqual(r, { today: null, paris: [], started: true });
  }
  // Un pari sous 1,50 réglé ne prend pas la place du pari offert
  assert.equal((await gratuit([bet("bas", 1, -7, { odd: 1.2, status: "won" }), bet("offert", 2, 3)])).today.id, "offert");
});

test("pari gratuit du jour : le pari de la nuit prochaine passe devant ; horaire inconnu jamais offert", async () => {
  assert.equal((await gratuit([bet("hier", 1, -7, { status: "won" })], [bet("nuit", 2, 12), bet("membres", 3, 13)])).today.id, "nuit");
  assert.equal((await gratuit([bet("sans-heure", 1, null), bet("ok", 2, 3)])).today.id, "ok");
  assert.deepEqual(await gratuit([]), { today: null, paris: [], started: false });
});
