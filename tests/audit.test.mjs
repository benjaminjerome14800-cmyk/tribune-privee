import test from "node:test";
import assert from "node:assert/strict";
import { audit, flatten, stats } from "../netlify/lib/audit.mjs";

const leg = (o) => ({ fid: "1", key: "over25", sport: "Foot", league: "Ligue 1", match: "A – B", market: "Plus de 2,5 buts", status: o.status, odd: o.odd, prob: o.prob, market_pct: o.mkt, book: "Winamax", data: "modele+cote", kickoff: "2026-11-29T20:00:00Z" });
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
    bet({ status: "lost", odd: 1.5, prob: 70, mkt: 62 }), // 0,62 × 1,5 = 0,93 → écarté
    { ...bet({ status: "lost", odd: 1.9, prob: 60, mkt: 56 }), confiance: "prudence" }, // avis partagé → écarté
    bet({ status: "won", odd: 1.6, prob: 70, mkt: 1 }), // consensus invalide → écarté
  ];
  const r = audit([{ date: "2026-11-20", list }]);
  const kept = r.test_retroactif.lignes[1];
  assert.equal(kept.n, 1);
  assert.equal(kept.rendement, 80);
  assert.equal(r.test_retroactif.lignes[6].n, 3);
});
