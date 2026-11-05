import { getStore } from "@netlify/blobs";
import { LEAGUES } from "./football.mjs";

/* football-data.org (plan gratuit, 10 appels/minute) : calendrier et résultats complets de la saison
   pour les grands championnats. Sert aux classements et aux fiches équipes sur toute la saison. */

const BASE = "https://api.football-data.org/v4";
const CODES = { 61: "FL1", 39: "PL", 140: "PD", 135: "SA", 78: "BL1", 2: "CL", 40: "ELC", 88: "DED", 94: "PPL" };
const TTL = 3 * 3600e3;
const store = () => getStore("fd");

export const fdEnabled = () => !!process.env.FOOTBALL_DATA_KEY;
export const fdCode = (league) => CODES[league];

const STATUS = { FINISHED: "FT", AWARDED: "FT", IN_PLAY: "LIVE", PAUSED: "HT", LIVE: "LIVE", POSTPONED: "PST", SUSPENDED: "SUSP", CANCELLED: "CANC" };

function compactFd(m, league, leagueName) {
  const t = (x) => ({ id: x.id, name: x.shortName || x.name, full: x.name, logo: x.crest || null });
  const ts = Math.floor(new Date(m.utcDate).getTime() / 1000);
  return {
    id: "fd" + m.id, src: "fd", date: m.utcDate, ts, status: STATUS[m.status] || "NS", elapsed: null,
    league, leagueName, round: m.matchday ? `Journée ${m.matchday}` : m.stage || "", stage: m.stage || "",
    home: t(m.homeTeam), away: t(m.awayTeam),
    gh: m.score?.fullTime?.home ?? null, ga: m.score?.fullTime?.away ?? null,
    hth: m.score?.halfTime?.home ?? null, hta: m.score?.halfTime?.away ?? null,
  };
}

async function fdApi(path) {
  const r = await fetch(BASE + path, { headers: { "X-Auth-Token": (process.env.FOOTBALL_DATA_KEY || "").trim() } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`football-data.org : ${j.message || r.status}`);
  return j;
}

/** Matchs de la saison en cours d'un championnat, mis en cache 3 h. */
export async function fdLeague(league) {
  const code = CODES[league];
  if (!code || !fdEnabled()) return null;
  const key = String(league);
  const hit = await store().get(key, { type: "json" });
  if (hit && hit.t + TTL > Date.now()) return hit;
  try {
    const j = await fdApi(`/competitions/${code}/matches`);
    const name = LEAGUES().find((l) => l.id === league)?.name || { 94: "Liga Portugal", 88: "Eredivisie", 40: "Championship" }[league] || j.competition?.name || code;
    const data = { t: Date.now(), season: j.filters?.season || null, matches: (j.matches || []).filter((m) => m.homeTeam?.id && m.awayTeam?.id).map((m) => compactFd(m, league, name)) };
    await store().setJSON(key, data);
    return data;
  } catch (e) {
    if (hit) return hit;
    throw e;
  }
}

/** Classement des buteurs de la saison (si la formule football-data.org le permet ; sinon null). */
export async function fdScorers(league) {
  const code = CODES[league];
  if (!code || !fdEnabled()) return null;
  const key = "scorers-" + league;
  const hit = await store().get(key, { type: "json" });
  if (hit && hit.t + 6 * 3600e3 > Date.now()) return hit.list;
  try {
    const j = await fdApi(`/competitions/${code}/scorers?limit=20`);
    const list = (j.scorers || []).map((x) => ({
      name: x.player?.name, nationality: x.player?.nationality || "", position: x.player?.section || x.player?.position || "",
      team: { id: x.team?.id, name: x.team?.shortName || x.team?.name, logo: x.team?.crest || null },
      goals: x.goals ?? 0, assists: x.assists ?? null, penalties: x.penalties ?? null, played: x.playedMatches ?? null,
    }));
    await store().setJSON(key, { t: Date.now(), list });
    return list;
  } catch {
    await store().setJSON(key, { t: Date.now(), list: hit?.list || null });
    return hit?.list || null;
  }
}

/** Matchs de janvier à fin de saison précédente, pour couvrir toute l'année civile en cours (cache 7 jours). */
export async function fdLeaguePrev(league) {
  const code = CODES[league];
  if (!code || !fdEnabled()) return null;
  const now = new Date();
  const y = now.getUTCFullYear(), m = now.getUTCMonth() + 1;
  if (m < 7) return null; // en début d'année, la saison en cours couvre déjà l'année civile
  const key = "prev-" + league + "-" + y;
  const hit = await store().get(key, { type: "json" });
  if (hit && hit.t + 7 * 24 * 3600e3 > Date.now()) return hit;
  try {
    const j = await fdApi(`/competitions/${code}/matches?season=${y - 1}`);
    const name = LEAGUES().find((l) => l.id === league)?.name || code;
    const data = { t: Date.now(), matches: (j.matches || []).filter((x) => x.homeTeam?.id && x.awayTeam?.id && x.utcDate >= `${y}-01-01`).map((x) => ({ ...compactFd(x, league, name), prev: true })) };
    await store().setJSON(key, data);
    return data;
  } catch {
    const data = { t: Date.now(), matches: hit?.matches || [] };
    await store().setJSON(key, data);
    return data;
  }
}

/** Tous les matchs de l'année civile (saison précédente depuis janvier + saison en cours). */
export async function fdYearIndex(leagues) {
  const fixtures = {};
  for (const l of leagues) {
    const [cur, prev] = await Promise.all([fdLeague(l), fdLeaguePrev(l)]);
    for (const m of [...(prev?.matches || []), ...(cur?.matches || [])]) fixtures[m.id] = m;
  }
  return { fixtures };
}

/** Confrontations directes entre deux équipes (identifiants football-data). */
export function headToHead(idx, a, b) {
  return Object.values(idx.fixtures)
    .filter((f) => f.gh != null && ((f.home.id === a && f.away.id === b) || (f.home.id === b && f.away.id === a)))
    .sort((x, y) => y.ts - x.ts)
    .map((f) => `${f.date.slice(0, 10)} ${f.home.name} ${f.gh}-${f.ga} ${f.away.name} (${f.leagueName})`);
}

/** Index au même format que celui d'API-Football, pour réutiliser les calculs de stats. */
export async function fdIndex(leagues) {
  const fixtures = {};
  for (const l of leagues) {
    const d = await fdLeague(l);
    for (const m of d?.matches || []) fixtures[m.id] = m;
  }
  return { fixtures };
}

/* Rapprochement des équipes entre les deux sources par le nom. */
const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\b(fc|cf|ac|sc|as|ss|ssc|afc|rc|og|ogc|sv|vfb|vfl|tsg|bsc|fk|sk|club|de|of|the|calcio|football|1\.|1)\b/g, " ")
  .replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 1);
export function teamScore(fdTeam, c) {
  const a = new Set([...norm(fdTeam.full), ...norm(fdTeam.name)]);
  const b = norm(c.name);
  if (!b.length || !a.size) return 0;
  const inter = b.filter((w) => a.has(w) || [...a].some((x) => x.length >= 4 && w.length >= 4 && (x.startsWith(w) || w.startsWith(x)))).length;
  return inter / Math.max(1, Math.min(a.size, b.length));
}
/** Meilleure correspondance dans une liste (le meilleur score gagne : "Real Madrid" ne se confond pas avec "Real Betis"). */
export function matchTeam(fdTeam, candidates) {
  let best = null, score = 0;
  for (const c of candidates) {
    const s = teamScore(fdTeam, c);
    if (s > score) { score = s; best = c; }
  }
  return score >= 0.5 ? best : null;
}
