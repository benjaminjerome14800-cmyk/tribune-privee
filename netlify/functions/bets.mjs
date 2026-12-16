import { getStore } from "@netlify/blobs";
import { json, guard, readBody, newId, listAll, clip, statsStart } from "../lib/core.mjs";

const CATS = ["safe", "medium", "fun", "live"];
const STATUS = ["pending", "won", "lost", "void"];

/**
 * Un pari = un pronostic. Tant qu'il est "pending" il apparaît dans l'onglet Paris.
 * Une fois réglé (gagné, perdu, remboursé), il reste dans l'historique Résultats : rien n'est jamais masqué.
 */
/** ROI calculé côté serveur avec les vraies mises, pour ne jamais exposer les montants. */
function roi(all) {
  const out = {};
  for (const key of ["all", ...CATS]) {
    const done = all.filter((b) => (b.status === "won" || b.status === "lost") && (key === "all" || b.cat === key) && b.units > 0);
    const staked = done.reduce((s, b) => s + b.units, 0);
    const profit = done.reduce((s, b) => s + (b.status === "won" ? b.units * (b.odds - 1) : -b.units), 0);
    out[key] = staked ? Math.round((profit / staked) * 1000) / 10 : 0;
  }
  return out;
}

export default async (req) => {
  const store = getStore("bets");
  const url = new URL(req.url);

  if (req.method === "GET") {
    // Historique et rendement : réservés aux admins (les statistiques sont partagées sur les réseaux, pas sur le site)
    const { user, error } = await guard(req, "admin");
    if (error) return error;
    const start = statsStart();
    const raw = (await listAll("bets")).filter(b => ["Tennis","NBA","Multi"].includes(b.sport));
    // Période de test archivée : seuls les admins la voient (marquée « archive »)
    let bets = user.role === "admin" ? raw.map((b) => (String(b.date) < start ? { ...b, archived: true } : b)) : raw.filter((b) => String(b.date) >= start);
    // Public : uniquement les paris terminés (historique complet, gagnés et perdus). Les paris en cours restent réservés aux membres.
    if (user.role === "public") bets = bets.filter((b) => b.status === "won" || b.status === "lost" || b.status === "void").map(({ analysis, proofAt, ...b }) => b);
    bets.sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.createdAt - a.createdAt);
    // Les mises restent privées : seuls les admins les reçoivent. Le public reçoit le résultat en % (ROI).
    if (user.role !== "admin") bets = bets.map(({ units, settledBy, ...b }) => ({ ...b, ret: b.status === "won" ? b.odds - 1 : b.status === "lost" ? -1 : 0 }));
    const all = raw.filter((b) => String(b.date) >= start);
    const clvs = all.flatMap((b) => (b.auto?.selections || []).filter((x) => x.close && x.odd).map((x) => x.odd / x.close - 1));
    const clv = clvs.length ? { avg: Math.round((clvs.reduce((a, c) => a + c, 0) / clvs.length) * 1000) / 10, n: clvs.length, beat: Math.round((clvs.filter((x) => x > 0).length / clvs.length) * 100) } : null;
    return json({ bets, history: [], roi: roi(all), clv, since: start, archiveRoi: user.role === "admin" ? roi(raw.filter((b) => String(b.date) < start)) : undefined });
  }

  const { user, error } = await guard(req, "admin");
  if (error) return error;

  if (req.method === "POST") {
    const b = await readBody(req);
    const odds = Number(b.odds);
    const units = Number(b.units);
    if (!b.match || !b.bet || !(odds >= 1.01) || !(units > 0) || !CATS.includes(b.cat)) {
      return json({ error: "Champs manquants : match, pari, niveau, cote (≥ 1,01) et mise." }, 400);
    }
    const bet = {
      id: newId(),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || "")) ? b.date : new Date().toISOString().slice(0, 10),
      sport: ["Tennis", "Multi"].includes(b.sport) ? b.sport : "NBA",
      cat: b.cat,
      match: clip(b.match, 120),
      bet: clip(b.bet, 160),
      odds: Math.round(odds * 100) / 100,
      units: Math.round(units * 100) / 100,
      analysis: clip(b.analysis, 1200),
      status: "pending",
      author: user.code,
      createdAt: Date.now(),
    };
    await store.setJSON(bet.id, bet);
    return json({ bet }, 201);
  }

  const id = url.searchParams.get("id");
  const existing = id && (await store.get(id, { type: "json" }));
  if (!existing) return json({ error: "Pari introuvable" }, 404);

  if (req.method === "PATCH") {
    const { status } = await readBody(req);
    if (!STATUS.includes(status)) return json({ error: "Statut invalide" }, 400);
    const bet = { ...existing, status, settledAt: status === "pending" ? null : Date.now(), settledBy: user.code };
    await store.setJSON(id, bet);
    return json({ bet });
  }

  if (req.method === "DELETE") {
    await store.delete(id);
    await getStore("proofs").delete(id).catch(() => {});
    return json({ ok: true });
  }

  return json({ error: "Méthode non autorisée" }, 405);
};

export const config = { path: "/api/bets" };
