import { getStore } from "@netlify/blobs";
import { meta, newIdSafe } from "./picks-util.mjs";
import { loadIndex } from "./sync.mjs";
import { aiEnabled, analyse } from "./ai.mjs";
import { loadAtp } from "./bdl-atp.mjs";
import { getOdds, fairProb, playOdd } from "./odds.mjs";

/* Paris publiés automatiquement par l'agent : un Safe (cote < 1,70), un Fun (cote 2 à 4) et un Ultra fun (cote ≥ 4),
   choisis à partir des probabilités du modèle (saison complète) comparées aux cotes. Réglés automatiquement après les matchs. */

const bets = () => getStore("bets");
const FIN = new Set(["FT", "AET", "PEN"]);

export const MARKETS = [
  ["home", (c) => `Victoire ${c.fixture.home.name}`], ["draw", () => "Match nul"], ["away", (c) => `Victoire ${c.fixture.away.name}`],
  ["over25", () => "Plus de 2,5 buts"], ["under25", () => "Moins de 2,5 buts"], ["bttsYes", () => "Les deux équipes marquent"], ["bttsNo", () => "Une équipe ne marque pas"],
  ["over15", () => "Plus de 1,5 but"], ["under15", () => "Moins de 1,5 but"], ["over35", () => "Plus de 3,5 buts"], ["under35", () => "Moins de 3,5 buts"],
  ["dc1X", (c) => `${c.fixture.home.name} ou nul`], ["dcX2", (c) => `Nul ou ${c.fixture.away.name}`], ["dc12", () => "Pas de match nul"],
];

/** Candidats tennis (vainqueur du match), à partir des matchs ATP à venir avec cotes et probabilités du moteur. */
export function tennisCandidates(rows, w) {
  return tennisCandidatesAll(rows, w).filter((x) => x.ev <= 1.35);
}
function tennisCandidatesAll(rows, w) {
  const out = [];
  for (const m of rows || []) {
    if (m.st !== "scheduled" || m.prob == null || !m.odds?.o1 || !m.odds?.o2) continue;
    for (const side of [1, 2]) {
      const odd = side === 1 ? m.odds.o1 : m.odds.o2, model = side === 1 ? m.prob : 100 - m.prob, fair = side === 1 ? m.odds.market1 : 100 - m.odds.market1;
      const blended = Math.round(w * model + (1 - w) * fair);
      out.push({ fixtureId: "t" + m.id, sport: "Tennis", match: `${m.n1} – ${m.n2}`, league: m.t, kickoff: m.d, key: side === 1 ? "t1" : "t2", market: `Victoire ${side === 1 ? m.n1 : m.n2}`, odd, prob: blended, model, ev: (blended / 100) * odd });
    }
  }
  return out;
}

export function candidates(cards, w = 0.5, tennisRows = []) {
  return candidatesAll(cards, w, tennisRows).filter((x) => x.ev <= 1.35); // au-delà de +35 %, c'est plus souvent un manque de données qu'une vraie occasion
}
function candidatesAll(cards, w, tennisRows) {
  const out = tennisCandidates(tennisRows, w);
  for (const c of cards) {
    if (c.fixture.status !== "NS" || !c.model || !c.odds || c.model.sample < 5) continue;
    for (const [k, label] of MARKETS) {
      const po = playOdd(c.odds, k), odd = po?.odd, prob = c.model[k];
      if (!odd || prob == null) continue;
      // Probabilité retenue : notre modèle et le marché (marge retirée), pondérés selon leur précision mesurée (suivi de fiabilité).
      const blended = Math.round(w * prob + (1 - w) * fairProb(c.odds, k));
      out.push({ fixtureId: c.fixture.id, match: `${c.fixture.home.name} – ${c.fixture.away.name}`, league: c.fixture.leagueName, kickoff: c.fixture.date, key: k, market: label(c), odd, book: po.book, prob: blended, model: prob, market_pct: Math.round(fairProb(c.odds, k)), ev: (blended / 100) * odd });
    }
  }
  return out;
}

function choose(cards, w, tennisRows) {
  const all = candidates(cards, w, tennisRows);
  const byEv = (a, b) => b.ev - a.ev || b.prob - a.prob;
  // Tennis et foot ensemble. Chaque catégorie prend d'abord une value (la cote paie plus que nos chances) ;
  // s'il n'y en a pas, le meilleur pari disponible dans la fourchette, à condition que la cote soit au moins juste (pas de pari perdant d'avance).
  const pickBest = (pool, minEv) => pool.filter((x) => x.ev >= 1.03).sort(byEv)[0] || pool.filter((x) => x.ev >= minEv).sort(byEv)[0] || null;
  const safe = pickBest(all.filter((x) => x.odd >= 1.2 && x.odd < 1.75 && x.prob >= 62), 0.98);
  const fun = pickBest(all.filter((x) => x.odd >= 2 && x.odd < 4 && x.prob >= 33 && x.fixtureId !== safe?.fixtureId), 0.98);
  // Ultra fun : grosse cote simple, ou combiné de 2 à 3 sélections de matchs différents (probabilités multipliées)
  const used = new Set([safe?.fixtureId, fun?.fixtureId].filter(Boolean));
  const singles = all.filter((x) => x.odd >= 4 && x.odd <= 10 && x.prob >= 15 && !used.has(x.fixtureId)).map((x) => ({ sel: [x], odd: x.odd, prob: x.prob / 100 }));
  const allLegs = all.filter((x) => x.odd >= 1.4 && x.odd <= 3 && x.prob >= 45 && x.ev >= 0.98).sort(byEv);
  const fresh = allLegs.filter((x) => !used.has(x.fixtureId));
  const legs = (fresh.length >= 2 ? fresh : allLegs).slice(0, 10);
  const combos = [];
  for (let i = 0; i < legs.length; i++) for (let j = i + 1; j < legs.length; j++) {
    if (legs[i].fixtureId === legs[j].fixtureId) continue;
    const two = { sel: [legs[i], legs[j]], odd: legs[i].odd * legs[j].odd, prob: (legs[i].prob / 100) * (legs[j].prob / 100) };
    if (two.odd >= 4) combos.push(two);
    for (let k = j + 1; k < legs.length; k++) {
      if ([legs[i].fixtureId, legs[j].fixtureId].includes(legs[k].fixtureId)) continue;
      const odd = two.odd * legs[k].odd;
      if (odd >= 4 && odd <= 15) combos.push({ sel: [legs[i], legs[j], legs[k]], odd, prob: two.prob * (legs[k].prob / 100) });
    }
  }
  const score = (x) => x.prob * x.odd;
  const ultraPool = [...singles, ...combos].sort((a, b) => score(b) - score(a) || b.prob - a.prob);
  const ultra = ultraPool.find((x) => score(x) >= 1.03) || ultraPool.find((x) => score(x) >= 0.97) || null;
  const pack = (cat, sel, odd, prob) => sel && ({ cat, selections: sel, odds: Math.round(odd * 100) / 100, prob: Math.round(prob * 100) });
  return [
    safe && pack("safe", [safe], safe.odd, safe.prob / 100),
    fun && pack("medium", [fun], fun.odd, fun.prob / 100),
    ultra && pack("fun", ultra.sel, ultra.odd, ultra.prob),
  ].filter(Boolean);
}

function fallbackText(p) {
  const s = p.selections.map((x) => `${x.match} : ${x.market} à ${x.odd.toFixed(2)}, estimé à ${x.prob} % par notre modèle (la cote donne ${Math.round(100 / x.odd)} %).`).join("\n");
  return `${s}\nProbabilité estimée que le pari passe : ${p.prob} %.`;
}

/** Génère et publie les paris du jour (une seule fois par jour). */
export async function generatePicks(date, cards, slimCard, w = 0.5, tennisRows = []) {
  const m = meta();
  const prev = await m.get(`picks:${date}`, { type: "json" });
  if (prev && !prev.cats && prev.ids?.length) return null; // paris déjà publiés aujourd'hui avant ce changement
  const have = new Set(prev?.cats || []);
  // Une catégorie manquante (Safe, Fun ou Ultra fun) est recherchée de nouveau toutes les 2 heures
  if (prev && (have.size >= 3 || prev.t + 2 * 3600e3 > Date.now())) return null;
  const nsWithOdds = cards.filter((c) => c.fixture.status === "NS" && c.odds).length;
  const ns = cards.filter((c) => c.fixture.status === "NS").length;
  const firstKick = Math.min(...cards.filter((c) => c.fixture.status === "NS").map((c) => c.fixture.ts * 1000));
  const soon = firstKick - Date.now() < 2.5 * 3600e3;
  const tennisReady = (tennisRows || []).some((m) => m.st === "scheduled" && m.odds);
  if (!ns && !tennisReady) return null;
  if (ns && nsWithOdds / ns < 0.7 && !soon) return null; // on attend d'avoir les cotes de la plupart des matchs de foot
  const picks = choose(cards, w, tennisRows).filter((p) => !have.has(p.cat));
  if (!picks.length) { await m.setJSON(`picks:${date}`, { t: Date.now(), ids: prev?.ids || [], cats: [...have], none: !have.size }); return []; }
  const ids = [];
  const units = { safe: 2, medium: 1, fun: 0.5 };
  for (const p of picks) {
    const id = newIdSafe();
    const bet = {
      id, date, sport: [...new Set(p.selections.map((x) => x.sport || "Foot"))].length > 1 ? "Multi" : p.selections[0].sport || "Foot", cat: p.cat,
      match: p.selections.map((s) => s.match).join(" · "),
      bet: p.selections.length > 1 ? "Combiné : " + p.selections.map((s) => s.market).join(" + ") : p.selections[0].market,
      odds: p.odds, units: units[p.cat], prob: p.prob,
      analysis: fallbackText(p), aiPending: aiEnabled(),
      status: "pending", author: "Agent IA", createdAt: Date.now(),
      auto: { selections: p.selections.map(({ fixtureId, key, market, odd, prob, match, kickoff, sport }) => ({ fixtureId, key, market, odd, prob, match, kickoff, sport: sport || "Foot" })) },
    };
    await bets().setJSON(id, bet);
    ids.push(id);
  }
  await m.setJSON(`picks:${date}`, { t: Date.now(), ids: [...(prev?.ids || []), ...ids], cats: [...have, ...picks.map((p) => p.cat)] });
  return ids;
}

/** Ajoute la justification rédigée par l'IA aux paris de l'agent qui n'en ont pas encore (un appel). */
export async function enrichPicks(cards, slimCard) {
  if (!aiEnabled()) return;
  const store = bets();
  const { blobs } = await store.list();
  const pending = [];
  for (const { key } of blobs) { const b = await store.get(key, { type: "json" }); if (b?.aiPending) pending.push(b); }
  if (!pending.length) return;
  const involved = new Set(pending.flatMap((b) => b.auto.selections.map((s) => s.fixtureId)));
  const data = {
    paris: pending.map((b) => ({ id: b.id, categorie: { safe: "Safe", medium: "Fun", fun: "Ultra fun" }[b.cat], cote_totale: b.odds, probabilite_estimee_pct: b.prob, selections: b.auto.selections.map((s) => ({ match: s.match, pari: s.market, cote: s.odd, proba_pct: s.prob })) })),
    matchs: cards.filter((c) => involved.has(c.fixture.id)).map(slimCard),
  };
  const r = await analyse(null, 0, `Pour chaque pari ci-dessous, écris un paragraphe de justification de 60 à 100 mots qui commence par une ligne "### " suivie de l'id du pari, en t'appuyant uniquement sur les chiffres fournis (bilans domicile/extérieur, buts, tendances, cotes). Indique la probabilité estimée et rappelle le risque, surtout pour l'Ultra fun.\n\nDonnées (JSON) :\n${JSON.stringify(data).slice(0, 14000)}`, "premium");
  const parts = {};
  for (const part of r.text.split(/^###\s*/m).filter(Boolean)) { const id = part.split("\n")[0].trim().replace(/[^a-f0-9]/gi, ""); parts[id] = part.split("\n").slice(1).join("\n").trim(); }
  for (const b of pending) {
    const fresh = await store.get(b.id, { type: "json" });
    if (!fresh) continue;
    fresh.aiPending = false;
    if (parts[b.id]) fresh.analysis = parts[b.id].slice(0, 1500);
    await store.setJSON(b.id, fresh);
  }
}

export const wins = (key, gh, ga) => {
  const m = /^(over|under)L(\d+(?:\.\d+)?)$/.exec(key);
  if (m) return m[1] === "over" ? gh + ga > Number(m[2]) : gh + ga < Number(m[2]);
  return winsBase(key, gh, ga);
};
const winsBase = (key, gh, ga) => ({ home: gh > ga, draw: gh === ga, away: gh < ga, over25: gh + ga > 2, under25: gh + ga < 3, bttsYes: gh > 0 && ga > 0, bttsNo: gh === 0 || ga === 0,
  over15: gh + ga > 1, under15: gh + ga < 2, over35: gh + ga > 3, under35: gh + ga < 4, dc1X: gh >= ga, dcX2: gh <= ga, dc12: gh !== ga }[key]);

/** Règle automatiquement les paris de l'agent une fois les matchs terminés. */
export async function settlePicks() {
  const store = bets();
  const { blobs } = await store.list();
  const idx = await loadIndex();
  let atp = null;
  for (const { key } of blobs) {
    const b = await store.get(key, { type: "json" });
    if (!b?.auto || b.status !== "pending") continue;
    let allDone = true, allWon = true;
    for (const s of b.auto.selections) {
      if (String(s.fixtureId).startsWith("t")) {
        atp ||= await loadAtp();
        const mid = String(s.fixtureId).slice(1), m = atp.matches?.[mid];
        if (m?.st === "W") { b.status = "void"; continue; }
        // Cote de clôture (dernière cote relevée avant le début du match) pour la CLV
        if (!s.close && m && m.st !== "P" && atp.odds?.[mid]?.length) {
          const os = atp.odds[mid].map((o) => (o.p1 && o.p1 !== m.a ? { a: o.b, b: o.a } : o));
          s.close = Math.round(Math.max(...os.map((o) => (s.key === "t1" ? o.a : o.b))) * 100) / 100;
        }
        if (!m || !(m.st === "F" || m.st === "R") || !m.w) { allDone = false; continue; }
        if ((s.key === "t1") !== (m.w === "a")) allWon = false;
        s.result = m.score || m.sets.map((x) => `${x[0]}-${x[1]}`).join(" ");
        continue;
      }
      let f = idx.fixtures[s.fixtureId];
      if (!f || !FIN.has(f.status)) {
        const day = (await meta().get(`day:${b.date}`, { type: "json" }))?.fixtures || [];
        f = day.find((x) => x.id === s.fixtureId) || f;
      }
      if (!f || !FIN.has(f.status) || f.gh == null) { allDone = false; if (f && ["PST", "CANC", "ABD"].includes(f.status)) { b.status = "void"; } continue; }
      if (!wins(s.key, f.gh, f.ga)) allWon = false;
      s.result = `${f.gh}-${f.ga}`;
    }
    if (b.status === "void") { b.settledAt = Date.now(); await store.setJSON(key, b); continue; }
    if (!allDone) { if (!allWon) { b.status = "lost"; b.settledAt = Date.now(); b.settledBy = "Agent IA"; await store.setJSON(key, b); } continue; }
    b.status = allWon ? "won" : "lost"; b.settledAt = Date.now(); b.settledBy = "Agent IA";
    await store.setJSON(key, b);
  }
}

/** Revue juste avant le match : quand les compositions officielles sont connues, chaque pari en attente est recalculé.
    S'il ne paie plus assez par rapport à nos chances (absence d'un joueur clé, par exemple), il est retiré et affiché comme tel. */
export async function reviewPicks(cards, w = 0.5) {
  const store = bets();
  const { blobs } = await store.list();
  const byId = Object.fromEntries(cards.map((c) => [c.fixture.id, c]));
  for (const { key } of blobs) {
    const b = await store.get(key, { type: "json" });
    if (!b?.auto || b.status !== "pending") continue;
    let changed = false, bad = null;
    for (const s of b.auto.selections) {
      const c = byId[s.fixtureId];
      if (!c || s.reviewed || c.fixture.status !== "NS" || !c.avail?.compos_connues || !c.model || !c.odds) continue;
      const fresh = candidates([c], w).find((x) => x.key === s.key);
      s.reviewed = true; changed = true;
      if (fresh) { s.probLineup = fresh.prob; if ((fresh.prob / 100) * s.odd < 0.92) bad = { s, prob: fresh.prob }; }
    }
    if (bad) {
      b.status = "void"; b.settledAt = Date.now(); b.settledBy = "Agent IA";
      b.voidReason = `Retiré avant le match : avec les compositions officielles, nos chances pour « ${bad.s.market} » passent de ${bad.s.prob} % à ${bad.prob} %, la cote de ${bad.s.odd.toFixed(2)} ne paie plus assez.`;
    }
    if (changed) await store.setJSON(key, b);
  }
}

/** Cote de clôture des paris foot : relevée dans les 25 minutes avant le coup d'envoi (pour mesurer la CLV). */
export async function captureClosing(maxFetch = 3) {
  const store = bets();
  const { blobs } = await store.list();
  let n = 0;
  for (const { key } of blobs) {
    if (n >= maxFetch) break;
    const b = await store.get(key, { type: "json" });
    if (!b?.auto || b.status !== "pending") continue;
    let changed = false;
    for (const s of b.auto.selections) {
      if (s.close || String(s.fixtureId).startsWith("t") || !s.kickoff) continue;
      const t = new Date(s.kickoff).getTime() - Date.now();
      if (t > 25 * 60e3 || t < -5 * 60e3) continue;
      const o = await getOdds(s.fixtureId, true, 10 * 60e3).catch(() => null); n++;
      if (o?.[s.key]) { s.close = o[s.key]; changed = true; }
    }
    if (changed) await store.setJSON(key, b);
  }
}

/** Pari en direct (après un but du non-favori) : publié avec l'heure, la minute et le score, suivi et réglé comme les autres. */
export async function publishLiveBet(x) {
  const id = newIdSafe();
  await bets().setJSON(id, {
    id, date: x.date, sport: x.sport, cat: "live", match: x.match, bet: x.market, odds: x.odd, units: 0.5, prob: x.prob,
    analysis: `${x.note}. Nos chances recalculées : ${x.prob} %, la cote paie comme ${Math.round(100 / x.odd)} %. Un pari en direct reste risqué : les cotes bougent vite.`,
    status: "pending", author: "Agent IA", createdAt: Date.now(),
    auto: { selections: [{ fixtureId: x.fid, key: x.key, market: x.market, odd: x.odd, prob: x.prob, match: x.match, kickoff: x.kickoff, sport: x.sport, live: true }] },
  });
}

/** Retire (rembourse) les paris automatiques encore en attente d'un jour donné. */
export async function voidAutoPicks(date, reason) {
  const { blobs } = await bets().list();
  let n = 0;
  for (const { key } of blobs) {
    const b = await bets().get(key, { type: "json" });
    if (!b || b.author !== "Agent IA" || b.status !== "pending" || b.date !== date || b.cat === "live") continue;
    b.status = "void"; b.voidReason = reason; await bets().setJSON(key, b); n++;
  }
  return n;
}
