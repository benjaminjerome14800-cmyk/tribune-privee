import { api, canSpend, meta, isPaid } from "./football.mjs";

/* Absences et compositions (formule API-Football payante) :
   - blessés et suspendus : relevés dans les 36 h avant le match (cache 3 h) ;
   - compositions officielles : publiées environ 1 h avant, relevées dans les 90 min avant le coup d'envoi.
   L'impact sur le modèle est une estimation : part des buts de la saison marqués par les absents,
   avec un remplaçant supposé produire la moitié. */

export async function getAvailability(f) {
  if (!(await isPaid())) return null;
  const toKick = f.ts * 1000 - Date.now();
  if (f.status !== "NS" || toKick > 36 * 3600e3 || toKick < -15 * 60e3) return (await meta().get("av:" + f.id, { type: "json" })) || null;
  const m = meta();
  const key = "av:" + f.id;
  const hit = (await m.get(key, { type: "json" })) || { injAt: 0, injured: [], lineups: null, lineAt: 0 };
  let changed = false;
  if (hit.injAt + 3 * 3600e3 < Date.now() && (await canSpend("sync"))) {
    try {
      const res = await api(`/injuries?fixture=${f.id}`);
      hit.injured = res.map((x) => ({ id: x.player?.id, name: x.player?.name, team: x.team?.id, type: x.player?.type || "", reason: x.player?.reason || "" }))
        .filter((x) => x.id && /missing/i.test(x.type)); // « Questionable » (incertain) n'est pas compté comme absent
      hit.injAt = Date.now(); changed = true;
    } catch {}
  }
  if (!hit.lineups && toKick < 90 * 60e3 && hit.lineAt + 10 * 60e3 < Date.now() && (await canSpend("sync"))) {
    try {
      const res = await api(`/fixtures/lineups?fixture=${f.id}`);
      if (res.length >= 2) hit.lineups = Object.fromEntries(res.map((l) => [l.team?.id, { formation: l.formation || "", starters: (l.startXI || []).map((p) => p.player?.id).filter(Boolean) }]));
      hit.lineAt = Date.now(); changed = true;
    } catch {}
  }
  if (changed) await m.setJSON(key, hit);
  return hit;
}

/** Joueurs absents (blessés/suspendus, ou hors du onze de départ quand la compo est connue) et effet sur l'attaque. */
export function availabilityImpact(av, teamId, squadList) {
  if (!av || !squadList?.length) return { factor: 1, absent: [], benched: [], lineupKnown: false };
  const injured = new Set(av.injured.filter((x) => x.team === teamId).map((x) => x.id));
  const lu = av.lineups?.[teamId];
  const starters = lu ? new Set(lu.starters) : null;
  const total = squadList.reduce((s, p) => s + (p.all?.goals || 0), 0);
  const absent = squadList.filter((p) => injured.has(p.id));
  const benched = starters ? squadList.filter((p) => !injured.has(p.id) && !starters.has(p.id) && (p.all?.starts || 0) >= 3) : [];
  const lost = absent.reduce((s, p) => s + (p.all?.goals || 0), 0) + 0.7 * benched.reduce((s, p) => s + (p.all?.goals || 0), 0);
  const share = total ? Math.min(0.6, lost / total) : 0;
  return {
    factor: Math.round((1 - 0.5 * share) * 100) / 100,
    absent: absent.map((p) => p.name), benched: benched.map((p) => p.name),
    lineupKnown: !!starters, starters: starters ? [...starters] : null, injuredIds: [...injured],
  };
}
