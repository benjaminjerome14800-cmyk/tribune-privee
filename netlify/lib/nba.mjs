import { nbaFetch } from "./nba-rate.mjs";
import { addDays, parisDate, meta } from "./dates.mjs";

const path = "sports/basketball/nba";
async function request(url, headers) {
  const r = await (headers?.Authorization ? nbaFetch : fetch)(url, { headers, signal: AbortSignal.timeout(3500) });
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

async function cached(key, ttl, read) {
  const store = meta();
  const prev = await store.get(key, { type: "json" });
  if (prev?.until > Date.now()) return prev;
  let data;
  try {
    const value = await read();
    data = { ...value, at: Date.now(), until: Date.now() + ttl * 60000 };
  } catch {
    data = { ...prev, until: Date.now() + 120000, message: prev?.at ? "Dernières données disponibles, mise à jour impossible." : "Données NBA momentanément indisponibles." };
  }
  await store.setJSON(key, data);
  return data;
}

const score = x => x == null || x === "" || !Number.isFinite(+x) ? null : +x;
const state = (label, live, final) => /cancel|postpon/i.test(label) ? "void" : final ? "final" : live ? "live" : "scheduled";
function espnGame(e) {
  const c = e.competitions?.[0];
  const side = key => c?.competitors?.find(x => x.homeAway === key);
  const h = side("home"), a = side("away"), t = (e.status || c?.status)?.type;
  if (!h || !a || !t) return null;
  return { id: "espn-" + e.id, date: e.date, home: h.team.displayName, away: a.team.displayName,
    hs: score(h.score), as: score(a.score), detail: t.shortDetail, status: state(t.name, t.state === "in", t.completed || t.state === "post") };
}

function bdlGame(g) {
  return { id: "bdl-" + g.id, date: g.datetime, home: g.home_team.full_name, away: g.visitor_team.full_name,
    hs: score(g.home_team_score), as: score(g.visitor_team_score), detail: g.time || g.status,
    status: state(g.status, g.period > 0, /^Final/i.test(g.status)) };
}

// Une journée parisienne recouvre deux dates américaines.
export async function nbaDay(date) {
  const start = addDays(date, -1);
  const data = await cached("nba-" + date, date === parisDate() ? 1.5 : 30, async () => {
    let games, source;
    try {
      const res = await request(`https://site.api.espn.com/apis/site/v2/${path}/scoreboard?dates=${start.replaceAll("-", "")}-${date.replaceAll("-", "")}&limit=100`);
      games = res.events.map(espnGame).filter(Boolean);
      if (res.events.length && !games.length) throw new Error("Format ESPN");
      source = "ESPN";
    } catch (err) {
      const key = process.env.BALLDONTLIE_KEY?.trim();
      if (!key) throw err;
      const res = await request(`https://api.balldontlie.io/v1/games?start_date=${start}&end_date=${date}&per_page=100`, { Authorization: key });
      games = res.data.map(bdlGame);
      source = "BALLDONTLIE";
    }
    return { source, games: games.filter(g => g.home && g.away && Number.isFinite(Date.parse(g.date)) && parisDate(new Date(g.date)) === date)
      .sort((a,b) => Date.parse(a.date) - Date.parse(b.date)) };
  });
  return { games: [], date, ...data };
}

export async function standings() {
  return cached("nba-standings", 180, async () => {
    const res = await request(`https://site.api.espn.com/apis/v2/${path}/standings`);
    const teams = res.children.flatMap(c => c.standings.entries.map(e => {
      const stat = (name, abbr) => score(e.stats.find(s => s.name === name || (abbr && s.abbreviation === abbr))?.value);
      const wins = stat("wins"), losses = stat("losses"), played = wins + losses;
      const average = (name, abbr, total) => stat(name, abbr) ?? (played && stat(total) != null ? stat(total) / played : null);
      return { conference: c.name, name: e.team.displayName, wins, losses,
        pct: stat("winPercent") ?? (played ? wins/played : null),
        pf: average("avgPointsFor", "PPG", "pointsFor"), pa: average("avgPointsAgainst", "OPP PPG", "pointsAgainst") };
    }));
    if (!teams.length) throw new Error("Classement vide");
    return { teams: teams.sort((a,b) => b.pct - a.pct) };
  });
}

/** Retrouve le match ESPN à partir des équipes et de la date (matchs venant d'une autre source que ESPN). */
async function espnEventId(home, away, date) {
  const nick = (n) => String(n || "").trim().split(" ").pop().toLowerCase();
  if (!home || !away || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) return null;
  const d0 = new Date(date + "T12:00:00Z");
  for (const shift of [0, -1, 1]) {
    const d = new Date(d0.getTime() + shift * 864e5).toISOString().slice(0, 10).replaceAll("-", "");
    const res = await request(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${d}`).catch(() => null);
    const ev = (res?.events || []).find((e) => { const c = e.competitions?.[0]?.competitors || []; const h = c.find((x) => x.homeAway === "home")?.team?.displayName, a = c.find((x) => x.homeAway === "away")?.team?.displayName; return nick(h) === nick(home) && nick(a) === nick(away); });
    if (ev) return ev.id;
  }
  return null;
}

export async function nbaDetail(id, ctx = {}) {
  let raw = String(id || "").replace(/^espn-/, "");
  if (!/^\d+$/.test(raw)) raw = (await espnEventId(ctx.home, ctx.away, ctx.date)) || "";
  if (!/^\d+$/.test(raw)) return { error: "La feuille de match n'est pas encore disponible." };
  const res = await request(`https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=${raw}`);
  const box = res.boxscore?.players || [];
  const players = box.flatMap(team => {
    const teamName = team.team?.displayName || "";
    const stats = team.statistics?.[0];
    const labels = stats?.labels || [];
    return (team.statistics?.[0]?.athletes || []).map(a => {
      const vals = a.stats || [];
      const at = label => { const i = labels.indexOf(label); return i >= 0 ? vals[i] : null; };
      return { team: teamName, name: a.athlete?.displayName || "", starter: !!a.starter, minutes: at("MIN"), points: at("PTS"), rebounds: at("REB"), assists: at("AST"), fg: at("FG%"), three: at("3P%") };
    }).filter(p => p.name);
  });
  return { id: raw, players, leaders: [...players].sort((a,b) => Number(b.points||0)-Number(a.points||0)).slice(0, 10), source: "ESPN" };
}

const norm = s => s?.toLowerCase().replace(/^la clippers$/, "los angeles clippers");
export function sameGame(g, home, away, date) {
  return norm(g.home) === norm(home) && norm(g.away) === norm(away) && Math.abs(Date.parse(g.date) - Date.parse(date)) < 3 * 3600000;
}

// Estimation indicative d'après les moyennes de points marqués et encaissés.
export function nbaCards(games, teams, events) {
  return games.map(g => {
    const team = name => teams.find(t => norm(t.name) === norm(name));
    const home = team(g.home), away = team(g.away);
    const projected = [home, away].every(t => t?.pf > 0 && t.pa > 0 && t.wins + t.losses >= 5)
      ? [(home.pf + away.pa)/2, (away.pf + home.pa)/2] : null;
    const odds = events.find(e => sameGame(g, e.home_team, e.away_team, e.commence_time));
    return { game: g, home, away, projected, odds };
  });
}

function margin(type, side, line, h, a) {
  if (type === "totals") return (h + a - line) * (side === "over" ? 1 : -1);
  return (side === "home" ? h - a : a - h) + line;
}

export function nbaCandidates(cards, eligible = () => true) {
  const out = [];
  for (const {game:g, projected, odds} of cards) {
    if (g.status !== "scheduled" || !odds || !projected) continue;
    const groups = new Map();
    for (const book of odds.bookmakers || []) for (const {key:type, outcomes} of book.markets || []) {
      if (!["h2h","spreads","totals"].includes(type) || outcomes?.length !== 2 || !outcomes.every(o => Number.isFinite(o.price) && o.price > 1)) continue;
      const total = type === "totals";
      const [x,y] = outcomes;
      if (type !== "h2h" && (!Number.isFinite(x.point) || y.point !== (total ? x.point : -x.point))) continue;
      const names = total ? ["Over","Under"] : [odds.home_team, odds.away_team];
      if (!names.every(n => outcomes.some(o => o.name === n))) continue;
      for (const o of outcomes) {
        const first = o.name === names[0], line = type === "h2h" ? 0 : o.point;
        const side = total ? (first ? "over" : "under") : (first ? "home" : "away");
        const key = [type, side, line].join(":");
        const market = total ? (first ? "Plus de " : "Moins de ") + line + " points"
          : type === "h2h" ? "Victoire " + g[side] : "Handicap " + g[side] + " " + (line > 0 ? "+" : "") + line;
        const group = groups.get(key) || { key, market, sum: 0, nbooks: 0, odd: 0, delta: margin(type,side,line,...projected) };
        group.sum += 100 / o.price / (1/x.price + 1/y.price);
        group.nbooks++;
        if (o.price > group.odd && eligible(book.title)) Object.assign(group, { odd: o.price, book: book.title });
        groups.set(key, group);
      }
    }
    for (const {sum, delta, ...p} of groups.values()) {
      if (!p.odd) continue;
      const market_pct = sum / p.nbooks;
      // Approximation logistique non calibrée, échelles en points (total, écart).
      const model = 100 / (1 + Math.exp(-delta / (p.key.startsWith("totals") ? 11 : 8)));
      out.push({ ...p, market_pct, prob: Math.round((model + market_pct)/2), fid: "nba-" + g.id,
        sport: "NBA", fam: "nba", league: "NBA", match: g.home + " – " + g.away, kickoff: g.date, data: "modele+cote" });
    }
  }
  return out;
}

export function settleNba(leg, games) {
  const g = games.find(x => "nba-" + x.id === leg.fid) || games.find(x => sameGame(x, ...leg.match.split(" – "), leg.kickoff));
  if (g?.status === "void") return {status: "void"};
  if (g?.status !== "final" || g.hs == null || g.as == null || g.hs === g.as) return null;
  const [type,side,line] = leg.key.split(":");
  const d = margin(type,side,Number(line),g.hs,g.as);
  return { status: d === 0 ? "void" : d > 0 ? "won" : "lost", result: g.hs + "-" + g.as };
}
