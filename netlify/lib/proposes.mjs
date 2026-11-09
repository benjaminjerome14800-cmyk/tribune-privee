import { getStore } from "@netlify/blobs";
import { meta, FINISHED } from "./football.mjs";
import { loadIndex } from "./sync.mjs";
import { loadAtp } from "./bdl-atp.mjs";
import { candidates, tennisCandidates, wins } from "./picks.mjs";
import { analyse, aiEnabled } from "./ai.mjs";
import { matchAi } from "./tennis-ai.mjs";
import { statsStart } from "./core.mjs";

/* « Nos paris proposés » : les paris les plus probables du jour, toutes cotes confondues (foot et tennis).
   Critère : nos chances (modèle + marché) d'au moins 72 % — ce qui passe « sur le papier » d'après les chiffres.
   Au plus 5 par jour, un par match, chacun avec une courte analyse IA (pourquoi ça passe, et le principal risque).
   Suivis et réglés tout seuls ; bilan publié (réussite et rendement à 1 unité). */

const store = () => getStore("proposes");
const MIN_PROB = 72, MAX_DAY = 5;
export async function getProposes(date) { return (await store().get(date, { type: "json" })) || { date, list: [] }; }

const SYS = `Tu es l'analyste de Jeu Décisif. Tu expliques pourquoi un pari est très probable d'après les chiffres fournis (JSON), sans rien inventer.
Format : français, 70 à 120 mots, 3 puces "- " maximum pour les raisons chiffrées (forme, bilans, buts ou jeux, classement, confrontations), puis une ligne "**Risque :** …" avec le principal point qui pourrait faire perdre le pari. Pas de promesse de gain, pas de montant.`;

export async function generateProposes(date, cards, atpRows, w = 0.5, slimCard = null, budgetMs = 8000) {
  const t0 = Date.now();
  const day = await getProposes(date);
  const done = new Set(day.list.map((p) => String(p.fid)));
  let added = 0;
  if (day.list.length < MAX_DAY) {
    const soon = (k) => !k || new Date(k).getTime() - Date.now() > 10 * 60e3 || !/T\d{2}:/.test(String(k));
    const foot = candidates(cards, w).filter((x) => x.prob >= MIN_PROB && x.odd >= 1.15 && soon(x.kickoff));
    const tennisOdds = tennisCandidates(atpRows, w).filter((x) => x.prob >= MIN_PROB && x.odd >= 1.1);
    // Tennis sans cotes : favori très net selon notre modèle (cote à relever chez son bookmaker)
    const withOdds = new Set(tennisOdds.map((x) => x.fixtureId));
    const tennisModel = (atpRows || []).filter((m) => m.st === "scheduled" && m.prob != null && !withOdds.has("t" + m.id) && Math.max(m.prob, 100 - m.prob) >= MIN_PROB + 3)
      .map((m) => { const s = m.prob >= 50 ? 1 : 2, prob = s === 1 ? m.prob : 100 - m.prob; return { fixtureId: "t" + m.id, sport: "Tennis", match: `${m.n1} – ${m.n2}`, league: `${m.t} · ${m.r}`, key: "t" + s, market: `Victoire ${s === 1 ? m.n1 : m.n2}`, odd: null, prob, ev: 1, p1: m.p1, p2: m.p2 }; });
    for (const x of tennisOdds) { const m = (atpRows || []).find((r) => "t" + r.id === x.fixtureId); if (m) { x.p1 = m.p1; x.p2 = m.p2; x.league = `${m.t} · ${m.r}`; } }
    const pool = [...foot, ...tennisOdds, ...tennisModel].sort((a, b) => b.prob - a.prob || b.ev - a.ev);
    for (const x of pool) {
      if (day.list.length >= MAX_DAY) break;
      if (done.has(String(x.fixtureId))) continue;
      done.add(String(x.fixtureId));
      day.list.push({ fid: String(x.fixtureId), sport: x.sport || "Foot", match: x.match, league: x.league, kickoff: x.kickoff || null, key: x.key, market: x.market, odd: x.odd, prob: x.prob, fair: Math.round((100 / x.prob) * 100) / 100, value: x.odd ? x.ev >= 1.03 : false, p1: x.p1, p2: x.p2, status: "pending", at: Date.now(), analysis: null });
      added++;
    }
  }
  // Analyses : celles du tennis reprennent l'analyse IA déjà rédigée du match ; le foot en reçoit une courte
  if (aiEnabled()) {
    for (const p of day.list) {
      if (p.analysis || p.status !== "pending" || Date.now() - t0 > budgetMs) continue;
      try {
        if (p.sport === "Tennis") { const a = p.p1 ? await matchAi(p.p1, p.p2) : null; if (a?.text) { p.analysis = a.text; added++; } continue; }
        const card = cards.find((c) => String(c.fixture.id) === p.fid);
        if (!card || !slimCard) continue;
        const { text } = await analyse(null, 0, `Pari : ${p.match} — ${p.market}, nos chances ${p.prob} %${p.odd ? `, cote ${p.odd}` : ""}.\n\nDonnées (JSON) :\n${JSON.stringify(slimCard(card)).slice(0, 9000)}`, "standard", SYS);
        p.analysis = text; added++;
      } catch { break; }
    }
  }
  if (added) await store().setJSON(date, day);
  return day.list.length;
}

export async function settleProposes(dates) {
  const idx = await loadIndex();
  let atp = null, changed = false;
  for (const date of dates) {
    const day = await getProposes(date);
    let dirty = false;
    for (const p of day.list) {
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
      const w = wins(p.key, f.gh, f.ga); if (w == null) continue;
      p.status = w ? "won" : "lost"; p.result = `${f.gh}-${f.ga}`; dirty = true;
    }
    if (dirty) { await store().setJSON(date, day); changed = true; }
  }
  if (changed) await refreshProposesSummary();
}

export async function refreshProposesSummary() {
  const { blobs } = await store().list();
  let n = 0, w = 0, no = 0, profit = 0;
  const hist = [];
  for (const { key } of blobs) {
    if (key === "summary" || key < statsStart()) continue;
    const day = await store().get(key, { type: "json" });
    for (const p of day?.list || []) {
      if (p.status !== "won" && p.status !== "lost") continue;
      n++; if (p.status === "won") w++;
      if (p.odd) { no++; profit += p.status === "won" ? p.odd - 1 : -1; }
      hist.push({ date: key, match: p.match, market: p.market, odd: p.odd, prob: p.prob, status: p.status, result: p.result || "" });
    }
  }
  hist.sort((a, b) => b.date.localeCompare(a.date));
  await store().setJSON("summary", { t: Date.now(), since: statsStart(), paris: n, gagnes: w, reussite: n ? Math.round((w / n) * 100) : 0, roi: no ? Math.round((profit / no) * 1000) / 10 : 0, avec_cote: no, derniers: hist.slice(0, 30) });
}
export async function proposesSummary() { return (await store().get("summary", { type: "json" })) || null; }
