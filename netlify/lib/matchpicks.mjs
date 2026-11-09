import { getStore } from "@netlify/blobs";
import { meta, FINISHED } from "./football.mjs";
import { loadIndex } from "./sync.mjs";
import { loadAtp } from "./bdl-atp.mjs";
import { candidates, tennisCandidates, wins } from "./picks.mjs";
import { statsStart } from "./core.mjs";

/* « Le pari du match » : pour chaque match (foot et ATP), le pari que l'agent juge le meilleur,
   publié avant le coup d'envoi, suivi et réglé automatiquement. Une seule entrée par jour (un fichier),
   pour rester rapide et économe. Résultats publiés : réussite et rendement à 1 unité par pari. */

const store = () => getStore("matchpicks");

export async function getMatchPicks(date) {
  return (await store().get(date, { type: "json" })) || { date, picks: [] };
}

/** Choisit et publie le pari de chaque match qui a des cotes et pas encore de pari. */
export async function generateMatchPicks(date, cards, atpRows, w = 0.5) {
  const day = await getMatchPicks(date);
  const done = new Set(day.picks.map((p) => String(p.fid)));
  let added = 0;
  // Foot : meilleure espérance parmi les marchés avec au moins 40 % de chances (30 % à défaut)
  // Pari du match : tennis uniquement (le foot est réduit au Safe très sûr)
  for (const c of process.env.FOOT_MATCH_PICKS === "1" ? cards : []) {
    if (c.fixture.status !== "NS" || done.has(String(c.fixture.id))) continue;
    if (c.fixture.ts * 1000 - Date.now() < 10 * 60e3) continue; // trop tard : on ne publie pas pendant ou juste avant le match
    const cand = candidates([c], w);
    if (!cand.length) continue;
    const pool = cand.filter((x) => x.prob >= 40).length ? cand.filter((x) => x.prob >= 40) : cand.filter((x) => x.prob >= 30);
    const best = pool.sort((a, b) => b.ev - a.ev || b.prob - a.prob)[0];
    if (!best || best.ev < 0.95) continue; // la cote paie nettement moins que nos chances : pas de pari sur ce match
    day.picks.push({ fid: String(c.fixture.id), sport: "Foot", match: best.match, league: best.league, kickoff: best.kickoff, key: best.key, market: best.market, odd: best.odd, prob: best.prob, model: best.model, ev: Math.round((best.ev - 1) * 1000) / 10, value: best.ev >= 1.03, status: "pending", at: Date.now() });
    added++;
  }
  // Tennis ATP : le joueur dont la cote paie le mieux nos chances (au moins 35 %)
  for (const m of atpRows || []) {
    if (m.st !== "scheduled" || done.has("t" + m.id)) continue;
    const cand = tennisCandidates([m], w).filter((x) => x.prob >= 35).sort((a, b) => b.ev - a.ev);
    const best = cand[0];
    if (!best || best.ev < 0.95) continue;
    day.picks.push({ fid: "t" + m.id, sport: "Tennis", match: best.match, league: best.league, round: m.r, kickoff: null, key: best.key, market: best.market, odd: best.odd, prob: best.prob, model: best.model, ev: Math.round((best.ev - 1) * 1000) / 10, value: best.ev >= 1.03, status: "pending", at: Date.now() });
    added++;
  }
  if (added) await store().setJSON(date, day);
  return added;
}

/** Règle les paris du match des 4 derniers jours, puis met à jour le bilan. */
export async function settleMatchPicks(dates) {
  const idx = await loadIndex();
  let atp = null, changed = false;
  for (const date of dates) {
    const day = await getMatchPicks(date);
    let dirty = false;
    for (const p of day.picks) {
      if (p.status !== "pending") continue;
      if (p.fid.startsWith("t")) {
        atp ||= await loadAtp();
        const m = atp.matches?.[p.fid.slice(1)];
        if (m?.st === "W") { p.status = "void"; dirty = true; continue; }
        if (!m || !(m.st === "F" || m.st === "R") || !m.w) continue;
        p.status = (p.key === "t1") === (m.w === "a") ? "won" : "lost"; p.result = m.score; dirty = true;
        continue;
      }
      let f = idx.fixtures[p.fid];
      if (!f || !FINISHED.has(f.status)) f = ((await meta().get(`day:${date}`, { type: "json" }))?.fixtures || []).find((x) => String(x.id) === p.fid) || f;
      if (f && ["PST", "CANC", "ABD"].includes(f.status)) { p.status = "void"; dirty = true; continue; }
      if (!f || !FINISHED.has(f.status) || f.gh == null) continue;
      p.status = wins(p.key, f.gh, f.ga) ? "won" : "lost"; p.result = `${f.gh}-${f.ga}`; dirty = true;
    }
    if (dirty) { await store().setJSON(date, day); changed = true; }
  }
  if (changed) await refreshSummary();
}

export async function refreshSummary() {
  const { blobs } = await store().list();
  const tot = { all: blank(), value: blank(), Foot: blank(), Tennis: blank() };
  for (const { key } of blobs) {
    if (key === "summary" || key < statsStart()) continue; // période de test archivée
    const day = await store().get(key, { type: "json" });
    for (const p of day?.picks || []) {
      if (p.status !== "won" && p.status !== "lost") continue;
      for (const k of ["all", p.sport, ...(p.value ? ["value"] : [])]) add(tot[k] ||= blank(), p);
    }
  }
  const fmt = (t) => ({ paris: t.n, gagnes: t.w, reussite: t.n ? Math.round((t.w / t.n) * 100) : 0, roi: t.n ? Math.round((t.profit / t.n) * 1000) / 10 : 0 });
  await store().setJSON("summary", { t: Date.now(), since: statsStart(), all: fmt(tot.all), value: fmt(tot.value), foot: fmt(tot.Foot), tennis: fmt(tot.Tennis) });
}
const blank = () => ({ n: 0, w: 0, profit: 0 });
const add = (t, p) => { t.n++; if (p.status === "won") { t.w++; t.profit += p.odd - 1; } else t.profit -= 1; };
export async function matchPicksSummary() { return (await store().get("summary", { type: "json" })) || null; }
