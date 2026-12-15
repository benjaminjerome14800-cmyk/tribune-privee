import { getStore } from "@netlify/blobs";

/* Données ATP de BALLDONTLIE (formules payantes) :
   - ALL-STAR : matchs (score set par set, tie-breaks, durée, tour, statut, direct) ;
   - GOAT : statistiques de chaque match (service, retour, aces, balles de break), face-à-face, cotes.
   La saison en cours et la précédente sont chargées petit à petit (tâche planifiée), puis tenues à jour. */

const BASE = "https://api.balldontlie.io";
const store = () => getStore("atp");
export const bdlKey = () => process.env.ATP_BDL !== "1" ? "" : (process.env.BALLDONTLIE_KEY || "").trim();

async function get(path) {
  const r = await fetch(BASE + path, { headers: { Authorization: bdlKey() } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(`BALLDONTLIE ${r.status}`); e.status = r.status; throw e; }
  return j;
}

/* Ordre des tours (sert de secours quand l'heure d'un match n'est pas encore programmée). */
export function roundIndex(r) {
  const s = String(r || "").toLowerCase().trim();
  // Abréviations de l'API : R128, R64, R32, R16, QF, SF, F
  if (s === "qf") return 5;
  if (s === "sf") return 6;
  if (s === "f") return 7;
  if (/qual|q1|q2|q3/.test(s)) return 0;
  if (/128/.test(s)) return 1;
  if (/64/.test(s)) return 2;
  if (/32/.test(s)) return 3;
  if (/16|round robin|group/.test(s)) return 4;
  if (/quarter/.test(s)) return 5;
  if (/semi/.test(s)) return 6;
  if (/final/.test(s)) return 7;
  if (/2nd|second/.test(s)) return 2;
  if (/1st|first/.test(s)) return 1;
  if (/3rd|third/.test(s)) return 3;
  return 3;
}
const minutes = (d) => {
  if (d == null) return null;
  if (typeof d === "number") return d;
  const m = String(d).match(/(\d+):(\d+)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number(d) || null;
};

const compact = (m) => ({
  id: m.id, season: m.season, round: m.round || "", ri: roundIndex(m.round),
  t: { id: m.tournament?.id, name: m.tournament?.name || "", surface: m.tournament?.surface || "Hard", start: m.tournament?.start_date || null, end: m.tournament?.end_date || null, cat: m.tournament?.category || "" },
  a: m.player1?.id, b: m.player2?.id, na: m.player1?.full_name || `${m.player1?.first_name || ""} ${m.player1?.last_name || ""}`.trim(), nb: m.player2?.full_name || `${m.player2?.first_name || ""} ${m.player2?.last_name || ""}`.trim(),
  ca: m.player1?.country_code || "", cb: m.player2?.country_code || "",
  w: m.winner?.id ? (m.winner.id === m.player1?.id ? "a" : "b") : null,
  sets: (m.set_scores || []).map((s) => [s.player1_games, s.player2_games, s.player1_tiebreak ?? null, s.player2_tiebreak ?? null]),
  score: m.score || "", min: minutes(m.duration), n: m.number_of_sets || null,
  st: m.is_live ? "L" : m.status_state === "final" || m.status_state === "post" ? "F" : /walkover|w\/o/i.test(m.match_status || "") ? "W" : /retir/i.test(m.match_status || "") ? "R" : m.status_state === "in_progress" ? "L" : "P",
  ms: m.match_status || "", gs: [m.player1_game_score ?? null, m.player2_game_score ?? null],
  // Heure programmée du match (ISO, UTC) et mention « pas avant … » du programme officiel
  at: /T00:00:00/.test(m.scheduled_time || "") ? m.scheduled_time.slice(0, 10) : m.scheduled_time || null, // minuit pile = jour connu, heure pas encore fixée
  nbt: m.not_before_text || "",
  srv: m.server == null ? null : typeof m.server === "object" ? (m.server.id === m.player1?.id ? 1 : m.server.id === m.player2?.id ? 2 : null) : m.server === m.player1?.id ? 1 : m.server === m.player2?.id ? 2 : Number(m.server) || null,
});

export async function loadAtp() {
  return (await store().get("state", { type: "json" })) || { seasons: {}, matches: {}, stats: {}, odds: {}, tours: [], tier: { matches: null, goat: null }, at: {} };
}
const save = (s) => store().setJSON("state", s);

/** Avance le chargement dans le temps imparti. Renvoie l'état à jour. */
export async function syncAtp(budgetMs = 6000) {
  if (!bdlKey()) return null;
  const t0 = Date.now(), left = () => budgetMs - (Date.now() - t0);
  const s = await loadAtp();
  const y = new Date().getUTCFullYear();
  let changed = false;
  try {
    // 1. Calendrier des tournois (gratuit), une fois par jour
    if (!s.at.tours || s.at.tours + 24 * 3600e3 < Date.now()) {
      const j = await get(`/atp/v1/tournaments?season=${y}&per_page=100`);
      s.tours = (j.data || []).map((t) => ({ id: t.id, name: t.name, surface: t.surface, start: t.start_date, end: t.end_date, cat: t.category })).filter((t) => t.start);
      s.at.tours = Date.now(); changed = true;
    }
    // 2. Matchs des deux dernières saisons, page par page
    if (s.tier.matches !== false) {
      for (const season of [y, y - 1]) {
        const st = (s.seasons[season] ||= { cursor: null, done: false });
        while (!st.done && left() > 2500) {
          const j = await get(`/atp/v1/matches?season=${season}&per_page=100${st.cursor ? "&cursor=" + st.cursor : ""}`);
          for (const m of j.data || []) s.matches[m.id] = compact(m);
          st.cursor = j.meta?.next_cursor || null; if (!st.cursor) st.done = true;
          s.tier.matches = true; changed = true;
        }
      }
      // 3. Tournois en cours : résultats, direct et matchs à venir, toutes les 2 minutes
      const today = new Date().toISOString().slice(0, 10);
      const cur = s.tours.filter((t) => t.start <= today && (t.end || t.start) >= addDays(today, -1));
      if (cur.length && (!s.at.live || s.at.live + 2 * 60e3 < Date.now()) && left() > 2000) {
        for (const t of cur.slice(0, 4)) {
          let cursor = null;
          do {
            const j = await get(`/atp/v1/matches?tournament_ids[]=${t.id}&season=${y}&per_page=100${cursor ? "&cursor=" + cursor : ""}`);
            for (const m of j.data || []) s.matches[m.id] = compact(m);
            cursor = j.meta?.next_cursor || null;
          } while (cursor && left() > 1500);
        }
        s.at.live = Date.now(); changed = true;
        await writeLive(s, cur).catch(() => {});
      }
      // 4. Statistiques de match (GOAT) : par lots, pour les matchs terminés qui n'en ont pas encore
      if (s.tier.goat !== false && left() > 2000) {
        const need = Object.values(s.matches).filter((m) => (m.st === "F" || m.st === "R") && !s.stats[m.id]).map((m) => m.id).slice(0, 200);
        for (let i = 0; i < need.length && left() > 1500; i += 50) {
          const ids = need.slice(i, i + 50);
          const j = await get(`/atp/v1/match_stats?set_number=0&per_page=100&${ids.map((x) => "match_ids[]=" + x).join("&")}`);
          for (const id of ids) s.stats[id] ||= {};
          for (const r of j.data || []) {
            if (r.set_number && r.set_number !== 0) continue;
            const mid = r.match?.id; if (!mid || !r.player?.id) continue;
            s.stats[mid][r.player.id] = {
              ace: r.aces, df: r.double_faults, f1: r.first_serve_pct, w1: r.first_serve_points_won_pct, w2: r.second_serve_points_won_pct,
              bps: r.break_points_saved_pct, r1: r.first_return_won_pct, r2: r.second_return_won_pct, bpc: r.break_points_converted_pct,
              spw: r.total_service_points_won_pct, rpw: r.total_return_points_won_pct, tpw: r.total_points_won_pct,
            };
          }
          s.tier.goat = true; changed = true;
        }
        // 5. Cotes des matchs à venir des tournois en cours (GOAT), toutes les 10 minutes
        if (cur.length && (!s.at.odds || s.at.odds + 10 * 60e3 < Date.now()) && left() > 1500) {
          const j = await get(`/atp/v1/odds?per_page=100&${cur.slice(0, 4).map((t) => "tournament_ids[]=" + t.id).join("&")}`);
          const by = {};
          for (const o of j.data || []) {
            if (!o.match_id || o.player1_odds == null || o.player2_odds == null) continue;
            (by[o.match_id] ||= []).push({ v: o.vendor, a: amToDec(o.player1_odds), b: amToDec(o.player2_odds), p1: o.player1?.id || null, at: o.updated_at });
          }
          for (const [k, v] of Object.entries(by)) s.odds[k] = v;
          s.at.odds = Date.now(); changed = true;
        }
      }
    }
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      // Formule insuffisante : on retient laquelle, et on réessaie dans 24 h
      if (s.tier.matches == null || !Object.keys(s.matches).length) s.tier.matches = false;
      else s.tier.goat = false;
      s.at.tierCheck = Date.now(); changed = true;
    }
  }
  if (s.at.tierCheck && s.at.tierCheck + 24 * 3600e3 < Date.now()) { s.tier = { matches: null, goat: null }; s.at.tierCheck = 0; changed = true; }
  if (changed) await save(s);
  return s;
}

/* ---------- Direct rapide ----------
   Petit relevé séparé (quelques dizaines de matchs) pour suivre les scores presque en temps réel
   sans recharger toute la base : matchs des tournois en cours uniquement. */
const curTours = (tours) => { const today = new Date().toISOString().slice(0, 10); return (tours || []).filter((t) => t.start <= today && (t.end || t.start) >= addDays(today, -1)).slice(0, 4); };
async function writeLive(s, cur) {
  const ids = new Set(cur.map((t) => t.id)), y = String(new Date().getUTCFullYear());
  const matches = {};
  for (const m of Object.values(s.matches)) if (ids.has(m.t.id) && (m.season == null || String(m.season) === y)) matches[m.id] = m;
  await store().setJSON("live", { at: Date.now(), toursAt: Date.now(), tours: cur.map((t) => ({ id: t.id, start: t.start, end: t.end })), matches });
}
export async function readLive() { return (await store().get("live", { type: "json" })) || null; }
/** Scores des tournois en cours, rafraîchis si le dernier relevé a plus de maxAgeMs. */
export async function liveAtp(maxAgeMs = 20e3) {
  if (!bdlKey()) return null;
  let L = await readLive();
  if (L && L.at + maxAgeMs > Date.now()) return L;
  try {
    if (!L || !L.tours || (L.toursAt || 0) + 3 * 3600e3 < Date.now()) {
      const s = await loadAtp();
      L = { at: 0, toursAt: Date.now(), tours: curTours(s.tours).map((t) => ({ id: t.id, start: t.start, end: t.end })), matches: L?.matches || {} };
    }
    const today = new Date().toISOString().slice(0, 10);
    const cur = L.tours.filter((t) => t.start <= today && (t.end || t.start) >= addDays(today, -1));
    const y = new Date().getUTCFullYear(), matches = {};
    for (const t of cur) {
      let cursor = null, pages = 0;
      do {
        const j = await get(`/atp/v1/matches?tournament_ids[]=${t.id}&season=${y}&per_page=100${cursor ? "&cursor=" + cursor : ""}`);
        for (const m of j.data || []) matches[m.id] = compact(m);
        cursor = j.meta?.next_cursor || null;
      } while (cursor && ++pages < 4);
    }
    L = { ...L, at: Date.now(), matches };
    await store().setJSON("live", L);
  } catch { /* on garde le dernier relevé */ }
  return L;
}

export const amToDec = (o) => (o > 0 ? 1 + o / 100 : 1 + 100 / Math.abs(o));
function addDays(d, n) { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }

/** Face-à-face complet (GOAT), mis en cache 1 jour. */
export async function headToHead(a, b) {
  if (!bdlKey()) return null;
  const k = `h2h-${Math.min(a, b)}-${Math.max(a, b)}`;
  const hit = await store().get(k, { type: "json" });
  if (hit && hit.t + 24 * 3600e3 > Date.now()) return hit.v;
  try {
    const j = await get(`/atp/v1/head_to_head?player1_id=${a}&player2_id=${b}`);
    const d = j.data || {};
    const v = { [d.player1?.id]: d.player1_wins ?? 0, [d.player2?.id]: d.player2_wins ?? 0 };
    await store().setJSON(k, { t: Date.now(), v });
    return v;
  } catch { return hit?.v || null; }
}
