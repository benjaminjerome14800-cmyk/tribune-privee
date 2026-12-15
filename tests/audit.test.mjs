import test from "node:test";
import assert from "node:assert/strict";
import { audit, flatten, stats } from "../netlify/lib/audit.mjs";

const leg = (o) => ({ fid: "1", key: "totals:over:220.5", sport: "NBA", league: "NBA", match: "A – B", market: "Plus de 220,5 points", status: o.status, odd: o.odd, prob: o.prob, market_pct: o.mkt, book: "Winamax", data: "modele+cote", kickoff: "2026-11-29T20:00:00Z" });
const bet = (o) => ({ legs: [leg(o)], prob: o.prob, odd: o.odd, fair: o.odd, stake: o.stake ?? 1, status: o.status, confiance: "moyenne", at: Date.parse("2026-11-29T12:00:00Z") });

test("le bilan recalculé suit la même règle que le site (mise conseillée, échelles à part)", () => {
  const days = [{ date: "2026-11-29", list: [
    bet({ status: "won", odd: 1.5, prob: 70, mkt: 64, stake: 1 }),
    bet({ status: "lost", odd: 1.6, prob: 70, mkt: 60, stake: 0.5 }),
    bet({ status: "pending", odd: 1.6, prob: 70, mkt: 60 }),
    { ladder: true, legs: [{ ...leg({ status: "won", odd: 1.4, prob: 75 }), stake: 1 }, { ...leg({ status: "lost", odd: 2, prob: 45 }), stake: 0.4 }], status: "won" },
  ] }];
  const b = flatten(days);
  assert.equal(b.length, 4);
  const s = stats(b);
  // profit = 0,5 − 0,5 + 0,4 − 0,4 = 0 ; mises = 1 + 0,5 + 1 + 0,4
  assert.equal(s.bilan_mises + 0, 0);
  assert.equal(s.rendement + 0, 0);
  assert.equal(s.gagnes, 2);
});

test("ignore les jours avant le départ des statistiques et produit des constats", () => {
  const list = Array.from({ length: 40 }, (_, i) => bet({ status: i % 3 ? "won" : "lost", odd: 1.4, prob: 75, mkt: 66 }));
  const r = audit([{ date: "2026-11-01", list }, { date: "2026-11-20", list }], "2026-11-10");
  assert.equal(r.global.n, 40);
  assert.ok(r.constats.some((c) => c.includes("trop optimistes")));
  assert.ok(r.tables.cote.length > 0);
});

test("le test rétroactif ne garde que les simples à cote proche du consensus", () => {
  const list = [
    bet({ status: "won", odd: 1.8, prob: 60, mkt: 58 }), // 0,58 × 1,8 = 1,044 → gardé
    bet({ status: "lost", odd: 1.5, prob: 70, mkt: 60 }), // 0,60 × 1,5 = 0,90 → écarté
    { ...bet({ status: "lost", odd: 1.9, prob: 60, mkt: 56 }), confiance: "prudence" }, // avis partagé → écarté
    bet({ status: "won", odd: 1.6, prob: 70, mkt: 1 }), // consensus invalide → écarté
  ];
  const r = audit([{ date: "2026-11-20", list }]);
  const kept = r.test_retroactif.lignes[1];
  assert.equal(kept.n, 1);
  assert.equal(kept.rendement, 80);
  assert.equal(r.test_retroactif.lignes.at(-1).n, 3);
});

test("banc d'essai : centaines de méthodes, classées sur l'apprentissage et vérifiées sur le test", async () => {
  const { methodSearch, searchText, methods } = await import("../netlify/lib/audit.mjs");
  assert.ok(methods().length >= 500);
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const days = [];
  for (let d = 10; d < 30; d++) {
    const list = [];
    for (let i = 0; i < 13; i++) {
      const odd = Math.round((1.3 + rnd() * 1.2) * 100) / 100, mkt = Math.round(100 / odd * 0.95), prob = mkt + Math.round(rnd() * 6);
      list.push(bet({ status: rnd() < mkt / 100 ? "won" : "lost", odd, prob, mkt }));
    }
    days.push({ date: `2026-11-${String(d).padStart(2, "0")}`, list });
  }
  const s = methodSearch(flatten(days));
  assert.ok(s.top10.length > 0 && s.top10.every((m) => m.app.n >= 30));
  assert.ok(s.periode.paris_apprentissage > s.periode.paris_test);
  assert.ok(searchText(s).includes("TOP 10"));
});

test("page résultats : simulation avant la mise en service, compteur réel après, rien de mélangé", async () => {
  const { resultsPage } = await import("../netlify/lib/audit.mjs");
  process.env.METHOD_START = "2026-12-01";
  const ok = { ...bet({ status: "won", odd: 1.6, prob: 65, mkt: 62 }), confiance: "moyenne" };
  const ko = { ...bet({ status: "lost", odd: 1.6, prob: 65, mkt: 62 }), confiance: "élevée" };
  const r = resultsPage([{ date: "2026-11-20", list: [ok, ko] }, { date: "2026-12-02", list: [ko] }]);
  assert.equal(r.simulation.publies, 2);
  assert.equal(r.simulation.paris, 1);
  assert.equal(r.simulation.du, "2026-11-20");
  assert.equal(r.methode.paris, 1); // le réel compte tous les paris publiés depuis la mise en service, même perdus
  assert.equal(r.methode.rendement, -100);
});
