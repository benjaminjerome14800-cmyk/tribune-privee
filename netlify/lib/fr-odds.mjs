import { getStore } from "@netlify/blobs";

/* Vraies cotes des bookmakers français agréés ANJ pour le foot : The Odds API, région « fr »
   (Betclic, Winamax, Unibet, PMU, NetBet), même clé ODDS_API_KEY que le tennis.
   - Marchés principaux (1N2, plus/moins de buts) : une requête par championnat = 2 crédits (2 marchés × 1 région).
     12 championnats toutes les 6 h ≈ 100 crédits par jour ≈ 3 000 par mois.
   - Marchés additionnels (double chance, les deux marquent) : une requête par match = 2 crédits ; seulement avec
     FR_ODDS_EXTRA=1, pour les matchs des 30 prochaines heures, une fois par relevé. Compter ≈ 3 000 à 4 000 crédits par mois de plus.
   - Arrêt automatique sous FR_ODDS_MIN_LEFT crédits restants (100 par défaut), pour laisser de la marge au tennis.
   La formule gratuite (500 crédits) ne suffit pas : prendre au moins « 20K » (30 $ par mois). */

const BASE = "https://api.the-odds-api.com/v4";
const st = () => getStore("fr-odds");
const quotaStore = () => getStore("tennis-odds"); // quota partagé avec le tennis (même clé)
const key = () => (process.env.ODDS_API_KEY || "").trim();
export const frOddsEnabled = () => !!key();
const TTL = Number(process.env.FR_ODDS_TTL_MIN || 360) * 60e3;
const MIN_LEFT = Number(process.env.FR_ODDS_MIN_LEFT || 100);

/** Championnats suivis (identifiants API-Football) → clés The Odds API. */
export const LEAGUE_KEYS = {
  61: "soccer_france_ligue_one", 62: "soccer_france_ligue_two", 39: "soccer_epl", 40: "soccer_efl_champ",
  140: "soccer_spain_la_liga", 135: "soccer_italy_serie_a", 78: "soccer_germany_bundesliga",
  94: "soccer_portugal_primeira_liga", 88: "soccer_netherlands_eredivisie",
  2: "soccer_uefa_champs_league", 3: "soccer_uefa_europa_league", 848: "soccer_uefa_europa_conference_league",
};

/** Nom affiché du bookmaker : « Winamax (FR) » → « Winamax ». */
export const bookName = (b) => String(b?.title || b?.key || "").replace(/\s*\(FR\)\s*$/i, "").replace(/_fr$/i, "") || null;

/** Meilleure cote française de chaque marché d'un match, avec son bookmaker, à partir de la réponse The Odds API. */
export function bestFr(event) {
  const best = {};
  const put = (k, odd, b) => { if (odd > 1 && (!best[k] || odd > best[k].odd)) best[k] = { odd, book: bookName(b) }; };
  for (const b of event.bookmakers || []) {
    for (const m of b.markets || []) {
      for (const o of m.outcomes || []) {
        if (m.key === "h2h") put(o.name === event.home_team ? "home" : o.name === event.away_team ? "away" : /draw/i.test(o.name) ? "draw" : "?", o.price, b);
        else if (m.key === "totals" && [1.5, 2.5, 3.5].includes(o.point)) put(`${/over/i.test(o.name) ? "over" : "under"}${String(o.point).replace(".", "")}`, o.price, b);
        else if (m.key === "btts") put(/yes/i.test(o.name) ? "bttsYes" : "bttsNo", o.price, b);
        else if (m.key === "double_chance") {
          const n = o.name.toLowerCase(), h = event.home_team.toLowerCase(), a = event.away_team.toLowerCase();
          const hasH = n.includes(h), hasA = n.includes(a), hasD = /draw/.test(n);
          put(hasH && hasD ? "dc1X" : hasA && hasD ? "dcX2" : hasH && hasA ? "dc12" : "?", o.price, b);
        }
      }
    }
  }
  delete best["?"];
  return best;
}

async function get(path) {
  const r = await fetch(`${BASE}${path}${path.includes("?") ? "&" : "?"}apiKey=${encodeURIComponent(key())}`);
  const rem = Number(r.headers.get("x-requests-remaining"));
  if (Number.isFinite(rem)) await quotaStore().setJSON("quota", { remaining: rem, at: Date.now() });
  if (!r.ok) throw new Error(`The Odds API : ${r.status}`);
  return r.json();
}
const lowQuota = async () => { const q = await quotaStore().get("quota", { type: "json" }); return !!q && q.remaining < MIN_LEFT && q.at + 24 * 3600e3 > Date.now(); };

/** Relevé des cotes françaises des championnats suivis (mis en cache FR_ODDS_TTL_MIN minutes). */
export async function frFootOdds(leagueIds, { budgetMs = 8000 } = {}) {
  if (!frOddsEnabled()) return null;
  const cache = (await st().get("foot", { type: "json" })) || { at: 0, events: [] };
  if (cache.at + TTL > Date.now() || (await lowQuota())) return cache;
  const t0 = Date.now(), events = [];
  const to = new Date(Date.now() + 48 * 3600e3).toISOString().replace(/\.\d+Z$/, "Z");
  try {
    for (const id of leagueIds) {
      const k = LEAGUE_KEYS[id];
      if (!k || Date.now() - t0 > budgetMs) continue;
      const list = await get(`/sports/${k}/odds?regions=fr&markets=h2h,totals&oddsFormat=decimal&commenceTimeTo=${to}`);
      for (const e of list) events.push({ id: e.id, sport: k, home: e.home_team, away: e.away_team, commence: e.commence_time, best: bestFr(e) });
    }
    if (process.env.FR_ODDS_EXTRA === "1") {
      const soon = Date.now() + 30 * 3600e3;
      for (const e of events) {
        if (Date.now() - t0 > budgetMs || new Date(e.commence).getTime() > soon || (await lowQuota())) continue;
        const d = await get(`/sports/${e.sport}/events/${e.id}/odds?regions=fr&markets=btts,double_chance&oddsFormat=decimal`).catch(() => null);
        if (d) Object.assign(e.best, bestFr({ ...d, home_team: e.home, away_team: e.away }));
      }
    }
    const data = { at: Date.now(), events };
    await st().setJSON("foot", data);
    return data;
  } catch {
    cache.at = Date.now() - TTL + 30 * 60e3; // nouvel essai dans 30 min
    await st().setJSON("foot", cache);
    return cache;
  }
}

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\b(fc|cf|ac|as|sc|afc|ssc|us|rc|sv|vfb|vfl|tsg|bsc|ogc|club|de|la|le|calcio|football)\b/g, " ").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2);
/** Deux noms d'équipe désignent-ils le même club ? (« Paris Saint Germain » / « Paris Saint-Germain », « Man City » / « Manchester City »…) */
// Mots équivalents : identiques, l'un préfixe de l'autre (« Lyon » / « Lyonnais »), ou même début pour les noms traduits (« München » / « Munich »)
const wordEq = (w, v) => w === v || (w.length >= 4 && v.length >= 4 && (w.startsWith(v) || v.startsWith(w))) || (w.length >= 6 && v.length >= 6 && w.slice(0, 3) === v.slice(0, 3));
/** Ressemblance entre deux noms d'équipe : nombre de mots en commun ; 0 si chaque nom garde un mot propre
    (« Manchester United » / « Manchester City » : même ville, clubs différents). */
export function teamScore(a, b) {
  const x = norm(a), y = norm(b);
  const common = x.filter((w) => y.some((v) => wordEq(w, v))).length;
  const restX = x.some((w) => !y.some((v) => wordEq(w, v))), restY = y.some((v) => !x.some((w) => wordEq(w, v)));
  return restX && restY ? 0 : common;
}
export const sameTeam = (a, b) => teamScore(a, b) > 0;

/** Retrouve un match API-Football dans le relevé : coup d'envoi à 3 h près, les deux équipes reconnues, le plus ressemblant. */
export function findFr(data, f) {
  const t = new Date(f.date).getTime();
  let best = null, top = 0;
  for (const e of data?.events || []) {
    if (Math.abs(new Date(e.commence).getTime() - t) >= 3 * 3600e3) continue;
    const h = teamScore(e.home, f.home?.name), a = teamScore(e.away, f.away?.name);
    if (h && a && h + a > top) { top = h + a; best = e; }
  }
  return best;
}

/** Remplace les cotes « à jouer » des cartes par les vraies cotes françaises. frOnly : sans cote française, aucune cote à jouer. */
export async function attachFrOdds(cards, { frOnly = true, budgetMs = 8000 } = {}) {
  const ids = [...new Set((cards || []).map((c) => c.fixture?.league).filter((x) => LEAGUE_KEYS[x]))];
  const data = ids.length ? await frFootOdds(ids, { budgetMs }) : null;
  let n = 0;
  for (const c of cards || []) {
    if (!c.odds) continue;
    const e = findFr(data, c.fixture);
    c.odds.best = e?.best || {};
    c.odds.frOnly = frOnly;
    if (e) n++;
  }
  return n;
}
