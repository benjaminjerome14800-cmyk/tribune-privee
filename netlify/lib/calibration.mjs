import { getStore } from "@netlify/blobs";
import { FINISHED } from "./football.mjs";

/* Suivi de la fiabilité du modèle : chaque prévision d'avant-match (1N2, +2,5 buts, les deux marquent) est gardée,
   puis comparée au résultat. On mesure :
   - la calibration : quand le modèle annonce ~60 %, est-ce que ça passe ~6 fois sur 10 ?
   - le score de Brier du modèle et celui du marché (cotes, marge retirée) : plus bas = plus précis.
   Le poids du modèle dans les paris de l'agent s'ajuste ensuite tout seul selon qui est le plus précis. */

const store = () => getStore("calib");
const KEY = "main";
const EVENTS = ["home", "draw", "away", "over25", "bttsYes"];

export async function loadCalib() { return (await store().get(KEY, { type: "json" })) || { fx: {} }; }

const outcome = (k, gh, ga) => ({ home: gh > ga, draw: gh === ga, away: gh < ga, over25: gh + ga > 2, bttsYes: gh > 0 && ga > 0 }[k] ? 1 : 0);
function marketProbs(o) {
  if (!o?.home || !o?.draw || !o?.away) return null;
  const s = 1 / o.home + 1 / o.draw + 1 / o.away;
  const out = { home: 1 / o.home / s, draw: 1 / o.draw / s, away: 1 / o.away / s };
  if (o.over25 && o.under25) { const t = 1 / o.over25 + 1 / o.under25; out.over25 = 1 / o.over25 / t; }
  if (o.bttsYes && o.bttsNo) { const t = 1 / o.bttsYes + 1 / o.bttsNo; out.bttsYes = 1 / o.bttsYes / t; }
  return out;
}

/** Enregistre les prévisions des matchs à venir (dernière version avant le coup d'envoi) et les résultats des matchs finis. */
export async function recordCards(cards, extraFinished = []) {
  const c = await loadCalib();
  let changed = false;
  for (const card of cards) {
    const f = card.fixture, id = String(f.id);
    if (f.status === "NS" && card.model && f.ts * 1000 > Date.now()) {
      const p = Object.fromEntries(EVENTS.map((k) => [k, card.model[k] / 100]));
      c.fx[id] = { ...(c.fx[id] || {}), ts: f.ts, league: f.league, p, mk: marketProbs(card.odds) || c.fx[id]?.mk || null };
      changed = true;
    }
  }
  for (const f of [...cards.map((x) => x.fixture), ...extraFinished]) {
    const r = c.fx[String(f.id)];
    if (r && r.res == null && FINISHED.has(f.status) && f.gh != null) { r.res = [f.gh, f.ga]; changed = true; }
  }
  if (changed) {
    const ids = Object.keys(c.fx).sort((a, b) => c.fx[b].ts - c.fx[a].ts).slice(0, 4000);
    c.fx = Object.fromEntries(ids.map((i) => [i, c.fx[i]]));
    await store().setJSON(KEY, c);
  }
}

/** Calibration par tranches de 10 %, scores de Brier, et poids conseillé pour le modèle. */
export function calibReport(c) {
  const buckets = Array.from({ length: 10 }, (_, i) => ({ from: i * 10, to: i * 10 + 10, n: 0, pred: 0, hit: 0 }));
  let n = 0, bModel = 0, bMkt = 0, nBoth = 0, bModelBoth = 0, matches = 0;
  for (const r of Object.values(c.fx || {})) {
    if (!r.res) continue;
    matches++;
    for (const k of EVENTS) {
      const p = r.p?.[k]; if (p == null) continue;
      const o = outcome(k, r.res[0], r.res[1]);
      const b = buckets[Math.min(9, Math.floor(p * 10))];
      b.n++; b.pred += p; b.hit += o;
      n++; bModel += (p - o) ** 2;
      const m = r.mk?.[k];
      if (m != null) { nBoth++; bMkt += (m - o) ** 2; bModelBoth += (p - o) ** 2; }
    }
  }
  const brierModel = n ? bModel / n : null;
  const brierModelVsMkt = nBoth ? bModelBoth / nBoth : null, brierMkt = nBoth ? bMkt / nBoth : null;
  // Poids du modèle dans les paris : 0,5 par défaut ; ajusté quand on a assez de recul (≥ 300 prévisions comparables)
  let weight = 0.5;
  if (nBoth >= 300) weight = Math.max(0.25, Math.min(0.65, 0.5 + 20 * (brierMkt - brierModelVsMkt)));
  return {
    matches, events: n, comparable: nBoth,
    brierModel: brierModel != null ? Math.round(brierModel * 1000) / 1000 : null,
    brierModelVsMarket: brierModelVsMkt != null ? Math.round(brierModelVsMkt * 1000) / 1000 : null,
    brierMarket: brierMkt != null ? Math.round(brierMkt * 1000) / 1000 : null,
    weight: Math.round(weight * 100) / 100,
    buckets: buckets.filter((b) => b.n).map((b) => ({ range: `${b.from}-${b.to} %`, n: b.n, predicted: Math.round((b.pred / b.n) * 100), observed: Math.round((b.hit / b.n) * 100) })),
  };
}

export async function modelWeight() {
  let w = 0.5;
  try { w = calibReport(await loadCalib()).weight; } catch {}
  // Garde-fou : bilan réel des values publiées (voir valtrack.mjs)
  try { const { valueGuard } = await import("./valtrack.mjs"); w += await valueGuard(); } catch {}
  return Math.round(Math.max(0.2, Math.min(0.7, w)) * 100) / 100;
}
