import { getStore } from "@netlify/blobs";

/* Accès API-Football compatible avec le plan gratuit.
   Le plan gratuit refuse la saison en cours et le paramètre "last", mais accepte les matchs par date
   et le détail des matchs : on construit donc nos propres statistiques à partir des matchs. */

const BASE = "https://v3.football.api-sports.io";

const LEAGUE_NAMES = {
  5: "Ligue des nations", 32: "Qualif. Coupe du monde (Europe)", 6: "Coupe d'Afrique", 9: "Copa América",
  61: "Ligue 1", 62: "Ligue 2", 39: "Premier League", 140: "LaLiga", 135: "Serie A",
  78: "Bundesliga", 2: "Ligue des champions", 3: "Ligue Europa", 848: "Ligue Conférence", 94: "Liga Portugal", 88: "Eredivisie", 40: "Championship",
};

export const LEAGUES = () =>
  (process.env.LEAGUES || "61,39,140,135,78,2,3,848,62,94,88,40")
    .split(",").map((s) => Number(s.trim())).filter(Boolean)
    .map((id) => ({ id, name: LEAGUE_NAMES[id] || `Compétition ${id}` }));
export const leagueIds = () => new Set(LEAGUES().map((l) => l.id));
/** Compétitions suivies uniquement pour les paris « marché » (pas de statistiques de saison) : Ligue des nations, matchs de sélections…
    Pendant les trêves internationales, ce sont les seuls matchs. Réglable avec MARKET_LEAGUES (vide pour désactiver). */
export const marketLeagueIds = () => new Set((process.env.MARKET_LEAGUES ?? "5,32,29,30,31,33,34,6,9").split(",").map((x) => Number(x.trim())).filter(Boolean).filter((id) => !leagueIds().has(id)));

export const media = () => process.env.SHOW_MEDIA !== "false";
/** Fréquence du direct, en secondes. Formule gratuite (100 requêtes/jour) : 30 min. Formule payante détectée
    automatiquement (quota du jour annoncé par API-Football) : environ 30 % du quota réservé au direct, 20 s minimum.
    LIVE_REFRESH_SECONDS dans Netlify force une valeur. */
export const LIVE_REFRESH = (limit = 100) => {
  if (process.env.LIVE_REFRESH_SECONDS) return Math.max(15, Number(process.env.LIVE_REFRESH_SECONDS));
  return limit > 100 ? Math.max(20, Math.round(86400 / (limit * 0.3))) : 1800;
};
export const isPaid = async () => (await quota()).limit > 100;
const DAILY_LIMIT = () => Number(process.env.DAILY_LIMIT || 100);
const LIVE_RESERVE = () => Number(process.env.LIVE_RESERVE || 25);

export const FINISHED = new Set(["FT", "AET", "PEN"]);
export const LIVE = new Set(["1H", "HT", "2H", "ET", "BT", "P", "LIVE", "INT", "SUSP"]);

export const parisDate = (d = new Date()) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(d);
export const addDays = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export function seasonStart() {
  if (process.env.SEASON_START) return process.env.SEASON_START;
  const t = parisDate();
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  return `${m >= 7 ? y : y - 1}-08-01`;
}

export const meta = () => getStore("meta");

/* ----- Quota quotidien (remis à zéro à minuit UTC par API-Football) ----- */
const utcDay = () => new Date().toISOString().slice(0, 10);
export async function quota() {
  const q = await meta().get("quota", { type: "json" });
  if (!q || q.day !== utcDay()) { const lim = q?.limit || DAILY_LIMIT(); return { day: utcDay(), used: 0, limit: lim, remaining: lim }; }
  return q;
}
async function noteQuota(res) {
  const q = await quota();
  const lim = Number(res.headers.get("x-ratelimit-requests-limit")) || q.limit || DAILY_LIMIT();
  const rem = Number(res.headers.get("x-ratelimit-requests-remaining"));
  const used = q.used + 1;
  await meta().setJSON("quota", { day: utcDay(), used, limit: lim, remaining: Number.isFinite(rem) && res.headers.get("x-ratelimit-requests-remaining") !== null ? rem : Math.max(0, lim - used), at: Date.now() });
}
/** "live" garde toujours quelques requêtes ; la synchro laisse une réserve pour le Direct. */
export async function canSpend(purpose) {
  const q = await quota();
  // Formule payante : 35 % du quota du jour restent réservés au direct, même pendant le chargement de la saison
  const reserve = Math.max(LIVE_RESERVE(), q.limit > 100 ? Math.round(q.limit * 0.35) : 0);
  return q.remaining > (purpose === "live" ? 3 : reserve);
}

/** Comme api(), mais renvoie aussi la pagination (pour les listes sur plusieurs pages). */
export async function apiPaged(path) {
  const key = (process.env.API_FOOTBALL_KEY || "").trim();
  if (!key) throw new Error("API_FOOTBALL_KEY manquante dans les réglages Netlify");
  const r = await fetch(BASE + path, { headers: { "x-apisports-key": key } });
  await noteQuota(r).catch(() => {});
  if (!r.ok) throw new Error(`API-Football a répondu ${r.status}`);
  const j = await r.json();
  const errs = j.errors && (Array.isArray(j.errors) ? j.errors : Object.values(j.errors));
  if (errs && errs.length) throw new Error("API-Football : " + errs.join(" / "));
  return { response: j.response || [], paging: j.paging || { current: 1, total: 1 } };
}

export async function api(path) {
  const key = (process.env.API_FOOTBALL_KEY || "").trim();
  if (!key) throw new Error("API_FOOTBALL_KEY manquante dans les réglages Netlify");
  const r = await fetch(BASE + path, { headers: { "x-apisports-key": key } });
  await noteQuota(r).catch(() => {});
  if (!r.ok) throw new Error(`API-Football a répondu ${r.status}`);
  const j = await r.json();
  const errs = j.errors && (Array.isArray(j.errors) ? j.errors : Object.values(j.errors));
  if (errs && errs.length) throw new Error("API-Football : " + errs.join(" / "));
  return j.response || [];
}

/** Version compacte d'un match, gardée dans l'index. */
export function compact(x) {
  const t = (s) => ({ id: s.id, name: s.name, logo: s.logo || null });
  return {
    id: x.fixture.id, date: x.fixture.date, ts: x.fixture.timestamp,
    status: x.fixture.status?.short, elapsed: x.fixture.status?.elapsed ?? null,
    venue: x.fixture.venue?.name || "", referee: x.fixture.referee || "",
    league: x.league.id, leagueName: x.league.name, leagueLogo: x.league.logo || null, round: x.league.round || "",
    home: t(x.teams.home), away: t(x.teams.away),
    gh: x.goals.home, ga: x.goals.away,
    hth: x.score?.halftime?.home ?? null, hta: x.score?.halftime?.away ?? null,
  };
}

/** Retire les images si SHOW_MEDIA=false. */
export function stripMedia(obj) {
  if (media()) return obj;
  return JSON.parse(JSON.stringify(obj, (k, v) => (k === "logo" || k === "photo" || k === "leagueLogo" ? null : v)));
}
