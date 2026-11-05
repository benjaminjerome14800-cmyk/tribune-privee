import { api, canSpend, meta, quota, LIVE_REFRESH, isPaid, LIVE, FINISHED } from "./football.mjs";

/* Direct « comme Flashscore » : actif automatiquement avec une formule API-Football payante.
   - Fiche d'un match du jour (buts, cartons, changements, stats, compositions) rafraîchie au rythme du direct.
   - Cotes en direct (1N2 et plus/moins de buts) pour tous les matchs en cours, en une seule requête. */

const STAT_KEYS = {
  "Ball Possession": "possession", "Total Shots": "shots", "Shots on Goal": "shotsOn", "Corner Kicks": "corners", "Fouls": "fouls",
  "Yellow Cards": "yellow", "Red Cards": "red", "expected_goals": "xg", "Passes %": "passPct", "Offsides": "offsides", "Goalkeeper Saves": "saves",
};
const num = (v) => (v == null ? null : Number(String(v).replace("%", "")));

function shape(x) {
  const stats = {};
  for (const t of x.statistics || []) { const o = {}; for (const it of t.statistics || []) if (STAT_KEYS[it.type]) o[STAT_KEYS[it.type]] = num(it.value); stats[t.team.id] = o; }
  const events = (x.events || []).filter((e) => ["Goal", "Card", "subst", "Var"].includes(e.type))
    .map((e) => ({ min: e.time?.elapsed, extra: e.time?.extra || null, team: e.team?.id, type: e.type, detail: e.detail, player: e.player?.name || "", assist: e.assist?.name || "" }));
  const players = [];
  for (const t of x.players || []) for (const p of t.players || []) {
    const st = p.statistics?.[0] || {}; const min = Number(st.games?.minutes) || 0; if (!min) continue;
    players.push({ team: t.team.id, id: p.player.id, name: p.player.name, photo: p.player.photo || null, min, rating: st.games?.rating ? Number(st.games.rating) : null, g: Number(st.goals?.total) || 0, a: Number(st.goals?.assists) || 0 });
  }
  const lineups = (x.lineups || []).map((l) => ({ team: l.team?.id, formation: l.formation || "", coach: l.coach?.name || "", xi: (l.startXI || []).map((p) => ({ n: p.player?.name, num: p.player?.number, pos: p.player?.pos })), subs: (l.substitutes || []).map((p) => ({ n: p.player?.name, num: p.player?.number, pos: p.player?.pos })) }));
  return { stats: Object.keys(stats).length ? stats : null, events, players, lineups };
}

/** Détail d'un match du jour. Pendant le match : rafraîchi au rythme du direct ; terminé : gardé. */
export async function liveDetail(fixture) {
  const m = meta();
  const key = "ld:" + fixture.id;
  const hit = await m.get(key, { type: "json" });
  const q = await quota();
  const live = LIVE.has(fixture.status);
  const ttl = live ? LIVE_REFRESH(q.limit) * 1000 : FINISHED.has(fixture.status) ? (hit?.final ? Infinity : 0) : 30 * 60e3;
  if (hit && hit.t + ttl > Date.now()) return hit;
  if (!(await isPaid()) && !FINISHED.has(fixture.status)) return hit || null; // en gratuit on garde le quota pour l'essentiel
  if (!(await canSpend("live"))) return hit || null;
  try {
    const res = await api(`/fixtures?id=${fixture.id}`);
    if (!res[0]) return hit || null;
    const d = { t: Date.now(), final: FINISHED.has(res[0].fixture?.status?.short), status: res[0].fixture?.status?.short, elapsed: res[0].fixture?.status?.elapsed, gh: res[0].goals?.home, ga: res[0].goals?.away, ...shape(res[0]) };
    await m.setJSON(key, d);
    return d;
  } catch { return hit || null; }
}

/** Cotes en direct de tous les matchs en cours (une requête, formule payante uniquement). */
export async function liveOdds() {
  if (!(await isPaid())) return {};
  const m = meta();
  const hit = await m.get("liveodds", { type: "json" });
  const q = await quota();
  const ttl = Math.max(30, LIVE_REFRESH(q.limit)) * 1000;
  if (hit && (hit.t + ttl > Date.now() || (hit.off && hit.t + 6 * 3600e3 > Date.now()))) return hit.v || {};
  if (!(await canSpend("live"))) return hit?.v || {};
  try {
    const res = await api("/odds/live");
    const v = {};
    for (const r of res) {
      const id = r.fixture?.id; if (!id) continue;
      const o = {};
      for (const b of r.odds || []) {
        const vals = (b.values || []).filter((x) => !x.suspended);
        if (/fulltime result|match winner|1x2/i.test(b.name)) {
          const g = (k) => Number(vals.find((x) => x.value === k)?.odd) || null;
          o.home = g("Home"); o.draw = g("Draw"); o.away = g("Away");
        }
        if (/over\/under/i.test(b.name) && !o.ou) {
          const main = vals.filter((x) => x.main !== false);
          const over = main.find((x) => x.value === "Over"), under = main.find((x) => x.value === "Under");
          if (over && under) o.ou = { line: over.handicap, over: Number(over.odd), under: Number(under.odd) };
        }
      }
      if (o.home || o.ou) v[id] = o;
    }
    await m.setJSON("liveodds", { t: Date.now(), v });
    return v;
  } catch {
    await m.setJSON("liveodds", { t: Date.now(), v: {}, off: true }); // formule sans cotes live : nouvel essai dans 6 h
    return {};
  }
}
