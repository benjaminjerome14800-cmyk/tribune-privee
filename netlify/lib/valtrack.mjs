import { getStore } from "@netlify/blobs";
import { meta, FINISHED } from "./football.mjs";
import { loadIndex } from "./sync.mjs";
import { loadAtp } from "./bdl-atp.mjs";
import { wins } from "./picks.mjs";
import { statsStart } from "./core.mjs";

/* Suivi de chaque value repérée (foot et tennis) : enregistrée au moment où elle apparaît, réglée toute seule à la fin du match.
   Bilan publié : réussite, rendement à 1 unité, et surtout réussite attendue (nos probabilités) contre réussite réelle.
   Ce bilan sert aussi de garde-fou : si les values perdent nettement plus que prévu, le modèle pèse moins face au marché. */

const store = () => getStore("valtrack");
const day = async (date) => (await store().get(date, { type: "json" })) || { date, list: [] };

/** Enregistre les values (une seule fois par match et par pari). */
export async function trackValues(date, items) {
  if (!items.length) return 0;
  const d = await day(date);
  const seen = new Set(d.list.map((x) => `${x.fid}:${x.key}`));
  let n = 0;
  for (const it of items) {
    const k = `${it.fid}:${it.key}`;
    if (seen.has(k) || !it.key || !it.odd || it.prob == null) continue;
    seen.add(k); n++;
    d.list.push({ ...it, status: "pending", at: Date.now() });
  }
  if (n) await store().setJSON(date, d);
  return n;
}

/** Pour les values déjà affichées avant la mise en place du suivi : retrouve le pari à partir de l'intitulé. */
export function labelToKey(label, home, away) {
  const s = String(label || "").trim(), h = String(home || ""), a = String(away || "");
  const map = { "Match nul": "draw", "Plus de 2,5 buts": "over25", "Moins de 2,5 buts": "under25", "Les deux équipes marquent": "bttsYes", "Une équipe ne marque pas": "bttsNo", "Plus de 1,5 but": "over15", "Moins de 1,5 but": "under15", "Plus de 3,5 buts": "over35", "Moins de 3,5 buts": "under35", "Pas de match nul": "dc12" };
  if (map[s]) return map[s];
  if (s === `Victoire ${h}`) return "home";
  if (s === `Victoire ${a}`) return "away";
  if (s === `${h} ou nul`) return "dc1X";
  if (s === `Nul ou ${a}`) return "dcX2";
  return null;
}

/** Règle les values des derniers jours, puis met à jour le bilan. */
export async function settleValues(dates) {
  const idx = await loadIndex();
  let atp = null, changed = false;
  for (const date of dates) {
    const d = await day(date);
    let dirty = false;
    let dayFx = null;
    for (const v of d.list) {
      if (v.status !== "pending") continue;
      if (String(v.fid).startsWith("t")) {
        atp ||= await loadAtp();
        const m = atp.matches?.[String(v.fid).slice(1)];
        if (m?.st === "W") { v.status = "void"; dirty = true; continue; }
        if (!m || !(m.st === "F" || m.st === "R") || !m.w) continue;
        v.status = (v.key === "t1") === (m.w === "a") ? "won" : "lost"; v.result = m.score; dirty = true;
        continue;
      }
      let f = idx.fixtures[String(v.fid)];
      if (!f || !FINISHED.has(f.status)) { dayFx ||= (await meta().get(`day:${date}`, { type: "json" }))?.fixtures || []; f = dayFx.find((x) => String(x.id) === String(v.fid)) || f; }
      if (f && ["PST", "CANC", "ABD"].includes(f.status)) { v.status = "void"; dirty = true; continue; }
      if (!f || !FINISHED.has(f.status) || f.gh == null) continue;
      const w = wins(v.key, f.gh, f.ga);
      if (w == null) continue;
      v.status = w ? "won" : "lost"; v.result = `${f.gh}-${f.ga}`; dirty = true;
    }
    if (dirty) { await store().setJSON(date, d); changed = true; }
  }
  if (changed) await refreshValueSummary();
}

export async function refreshValueSummary() {
  const { blobs } = await store().list();
  const blank = () => ({ n: 0, w: 0, profit: 0, exp: 0, var: 0 });
  const t = { all: blank(), Foot: blank(), Tennis: blank() }, byMarket = {}, recent = [];
  for (const { key } of blobs) {
    if (key === "summary" || key.startsWith("bf:") || key < statsStart()) continue; // période de test archivée
    const d = await store().get(key, { type: "json" });
    for (const v of d?.list || []) {
      if (v.status !== "won" && v.status !== "lost") continue;
      const fam = v.sport === "Tennis" ? "Vainqueur (tennis)" : family(v.key);
      for (const g of [t.all, t[v.sport] ||= blank(), byMarket[fam] ||= blank()]) {
        g.n++; const p = v.prob / 100; g.exp += p; g.var += p * (1 - p);
        if (v.status === "won") { g.w++; g.profit += v.odd - 1; } else g.profit -= 1;
      }
      recent.push({ date: key, match: v.match, market: v.market, odd: v.odd, prob: v.prob, status: v.status, result: v.result || "" });
    }
  }
  const fmt = (g) => ({ paris: g.n, gagnes: g.w, reussite: g.n ? Math.round((g.w / g.n) * 100) : 0, attendue: g.n ? Math.round((g.exp / g.n) * 100) : 0, attendus: Math.round(g.exp * 10) / 10, roi: g.n ? Math.round((g.profit / g.n) * 1000) / 10 : 0, unites: Math.round(g.profit * 100) / 100, ecart_sigma: g.var ? Math.round(((g.w - g.exp) / Math.sqrt(g.var)) * 10) / 10 : 0 });
  recent.sort((a, b) => b.date.localeCompare(a.date));
  await store().setJSON("summary", { t: Date.now(), since: statsStart(), all: fmt(t.all), foot: fmt(t.Foot), tennis: fmt(t.Tennis), marches: Object.fromEntries(Object.entries(byMarket).map(([k, g]) => [k, fmt(g)])), derniers: recent.slice(0, 40) });
}
const family = (k) => (/^(home|away|draw)$/.test(k) ? "Résultat (1N2)" : /^dc/.test(k) ? "Double chance" : /^(over|under)/.test(k) ? "Plus / moins de buts" : /^btts/.test(k) ? "Les deux marquent" : "Autres");

/** Une fois : reprend les values déjà affichées dans les alertes (avant la mise en place du suivi). */
export async function backfillFromAlerts(date) {
  const flag = `bf:${date}`;
  if (await store().get(flag)) return 0;
  const al = (await getStore("alerts").get(date, { type: "json" }))?.list || [];
  const items = [];
  for (const a of al) {
    if (a.kind !== "value") continue;
    const mk = a.markets?.[0]; if (!mk) continue;
    if (a.sport === "Tennis") {
      const [n1, n2] = String(a.match).split(" – ");
      const who = String(mk.pari).replace(/^Victoire /, "");
      const key = who === n1 ? "t1" : who === n2 ? "t2" : null;
      if (key) items.push({ fid: a.fid, sport: "Tennis", match: a.match, league: a.league, key, market: mk.pari, odd: mk.cote, prob: mk.proba, edge: mk.ev });
    } else {
      const [h, aw] = String(a.match).split(" – ");
      const key = labelToKey(mk.pari, h, aw);
      if (key) items.push({ fid: String(a.fid), sport: "Foot", match: a.match, league: a.league, key, market: mk.pari, odd: mk.cote, prob: mk.proba, edge: mk.ev });
    }
  }
  const n = await trackValues(date, items);
  await store().set(flag, "1");
  return n;
}

export async function valueSummary() { return (await store().get("summary", { type: "json" })) || null; }
export async function valueDay(date) { return day(date); }

/** Garde-fou : correction du poids du modèle selon le bilan réel des values.
   Au moins 80 values réglées ; si la réussite réelle est nettement sous la réussite attendue (plus de 2 écarts-types),
   le modèle perd jusqu'à 0,2 de poids face au marché ; s'il fait nettement mieux, il peut en gagner jusqu'à 0,05. */
export async function valueGuard() {
  const s = await valueSummary().catch(() => null);
  const a = s?.all;
  if (!a || a.paris < 80) return 0;
  if (a.ecart_sigma <= -2) return -Math.min(0.2, 0.05 * Math.floor(-a.ecart_sigma));
  if (a.ecart_sigma >= 2) return 0.05;
  return 0;
}
