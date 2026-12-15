export function tennisCandidates(rows, w) {
  return tennisCandidatesAll(rows, w).filter((x) => x.ev <= 1.35);
}
function tennisCandidatesAll(rows, w) {
  const out = [];
  for (const m of rows || []) {
    if (m.st !== "scheduled" || m.prob == null || !m.odds?.o1 || !m.odds?.o2) continue;
    for (const side of [1, 2]) {
      const odd = side === 1 ? m.odds.best1?.odd ?? m.odds.o1 : m.odds.best2?.odd ?? m.odds.o2, model = side === 1 ? m.prob : 100 - m.prob, fair = side === 1 ? m.odds.market1 : 100 - m.odds.market1;
      const blended = Math.round(w * model + (1 - w) * fair);
      out.push({ fixtureId: "t" + m.id, sport: "Tennis", match: `${m.n1} – ${m.n2}`, league: m.t, kickoff: m.d, key: side === 1 ? "t1" : "t2", market: `Victoire ${side === 1 ? m.n1 : m.n2}`, odd, market_pct: fair, prob: blended, model, ev: (blended / 100) * odd });
    }
  }
  return out;
}
