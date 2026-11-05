import { squad, teamProfile } from "./stats.mjs";
import { getTeamPlayers } from "./sync.mjs";
import { teamScore } from "./fd.mjs";

/* Modèle « qui mettre buteur » : pour chaque joueur, estimation de la probabilité de marquer
   à partir de ses buts et tirs par 90 minutes, de son temps de jeu, de l'attaque de son équipe
   et de la défense adverse au même lieu (domicile / extérieur). Les raisons affichées sont les chiffres utilisés. */

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const fr = (v, d = 1) => Number(v).toFixed(d).replace(".", ",");

export function findSeasonTeam(apiTeam, seasonIdx, league) {
  const cands = {};
  for (const f of Object.values(seasonIdx.fixtures)) {
    if (league && f.league !== league) continue;
    cands[f.home.id] = f.home; cands[f.away.id] = f.away;
  }
  let best = null, score = 0;
  for (const c of Object.values(cands)) {
    const s = Math.max(teamScore({ full: apiTeam.name, name: apiTeam.name }, { name: c.full || c.name }), teamScore({ full: apiTeam.name, name: apiTeam.name }, { name: c.name }));
    if (s > score) { score = s; best = c; }
  }
  return score >= 0.5 ? best : null;
}

function leagueGoalAvg(seasonIdx, league) {
  let g = 0, n = 0;
  for (const f of Object.values(seasonIdx.fixtures)) {
    if (f.league !== league || f.gh == null || !["FT", "AET", "PEN"].includes(f.status)) continue;
    g += f.gh + f.ga; n += 2;
  }
  return n >= 20 ? g / n : 1.4; // buts par équipe et par match ; 1,4 par défaut si trop peu de matchs
}

function candidates(players) {
  return players.filter((p) => p.all.minutes >= 90 && p.pos !== "G").map((p) => {
    const a = p.all, min = a.minutes;
    // Lissage : avec peu de matchs, on se rapproche des moyennes habituelles du poste (évite les 60 % sur un seul match)
    const prior = { F: [0.35, 1.0, 2.4], M: [0.12, 0.45, 1.2], D: [0.05, 0.2, 0.6] }[p.pos] || [0.12, 0.45, 1.2];
    const K = 4, n90 = min / 90;
    const g90 = (a.goals + prior[0] * K) / (n90 + K), son90 = (a.shotsOn + prior[1] * K) / (n90 + K), sh90 = (a.shots + prior[2] * K) / (n90 + K);
    const rawG90 = (a.goals / min) * 90, rawSon90 = (a.shotsOn / min) * 90;
    const xg90 = 0.55 * g90 + 0.13 * son90 + 0.035 * sh90; // estimation des buts attendus par 90 min
    const avgMin = min / a.matches;
    const share = Math.min(1, avgMin / 90) * (0.6 + 0.4 * (a.starts / a.matches));
    const scoredRecent = p.last.slice(0, 3).filter((l) => l.g > 0).length;
    return { p, g90, son90, sh90, xg90, share, avgMin, scoredRecent, rawG90, rawSon90 };
  });
}

function pickTeam({ team, opp, home, players, seasonTeam, seasonOpp, seasonIdx, league, avail }) {
  const avg = leagueGoalAvg(seasonIdx, league);
  const tProf = seasonTeam ? teamProfile(seasonIdx, seasonTeam.id) : null;
  const oProf = seasonOpp ? teamProfile(seasonIdx, seasonOpp.id) : null;
  const tSide = tProf ? (home ? tProf.home : tProf.away) : null;
  const oSide = oProf ? (home ? oProf.away : oProf.home) : null;
  const attack = tSide && tSide.p >= 3 ? tSide.gfAvg / avg : 1;
  const defense = oSide && oSide.p >= 3 ? oSide.gaAvg / avg : 1;
  const factor = Math.max(0.5, Math.min(1.8, Math.sqrt(attack * defense)));
  const absent = new Set(avail?.injuredIds || []);
  const starters = avail?.starters ? new Set(avail.starters) : null;
  return candidates(players).filter((c) => !absent.has(c.p.id)).map((c) => {
    const bench = starters && !starters.has(c.p.id);
    const lambda = c.xg90 * c.share * factor * (bench ? 0.3 : 1); // remplaçant : temps de jeu réduit
    if (bench) c.bench = true;
    const prob = 1 - Math.exp(-lambda);
    const a = c.p.all;
    const reasons = [];
    reasons.push(`${a.goals} but${a.goals > 1 ? "s" : ""} en ${a.matches} match${a.matches > 1 ? "s" : ""} (${fr(c.rawG90, 2)} par 90 min)`);
    if (a.shotsOn) reasons.push(`${fr(c.rawSon90)} tir${c.rawSon90 >= 2 ? "s" : ""} cadré${c.rawSon90 >= 2 ? "s" : ""} par 90 min`);
    reasons.push(a.starts === a.matches ? `titulaire à chaque match (${Math.round(c.avgMin)} min en moyenne)` : `titulaire ${a.starts} fois sur ${a.matches} (${Math.round(c.avgMin)} min en moyenne)`);
    if (starters) reasons.push(bench ? "remplaçant au coup d'envoi (compo officielle)" : "titulaire confirmé (compo officielle)");
    if (c.scoredRecent) reasons.push(`a marqué lors de ${c.scoredRecent} de ses 3 derniers matchs`);
    const side = home ? "à domicile" : "à l'extérieur";
    const oppSide = home ? "à l'extérieur" : "à domicile";
    if (tSide && tSide.p >= 3) reasons.push(`${team.name} marque ${fr(tSide.gfAvg, 2)} but/match ${side} (${tSide.p} matchs)`);
    if (oSide && oSide.p >= 3) reasons.push(`${opp.name} encaisse ${fr(oSide.gaAvg, 2)} but/match ${oppSide} (${oSide.p} matchs)`);
    const h = c.p.home, w = c.p.away, s = home ? h : w;
    if (s.matches >= 2) reasons.push(`${s.goals} but${s.goals > 1 ? "s" : ""} en ${s.matches} matchs ${side}`);
    return {
      id: c.p.id, name: c.p.name, photo: c.p.photo, pos: c.p.pos, team, prob: Math.round(prob * 100),
      sample: a.matches, goals: a.goals, rating: a.rating, reasons,
      level: a.matches >= 6 ? "solide" : a.matches >= 3 ? "moyen" : "faible",
    };
  }).filter((x) => x.prob >= 5).sort((a, b) => b.prob - a.prob).slice(0, 4);
}

/** Analyse buteurs pour une liste de matchs à venir (identifiants d'équipes API-Football). */
export async function scorerPicks(fixtures, seasonIdx, availById = {}) {
  const out = [];
  for (const f of fixtures) {
    const [hp, ap] = await Promise.all([getTeamPlayers(f.home.id), getTeamPlayers(f.away.id)]);
    const hs = squad(hp), as = squad(ap);
    if (!hs.length && !as.length) { out.push({ fixture: f, picks: [], note: "Pas encore assez de matchs analysés pour ces équipes." }); continue; }
    const sh = findSeasonTeam(f.home, seasonIdx, f.league), sa = findSeasonTeam(f.away, seasonIdx, f.league);
    const picks = [
      ...pickTeam({ team: f.home, opp: f.away, home: true, players: hs, seasonTeam: sh, seasonOpp: sa, seasonIdx, league: f.league, avail: availById[f.id]?.home }),
      ...pickTeam({ team: f.away, opp: f.home, home: false, players: as, seasonTeam: sa, seasonOpp: sh, seasonIdx, league: f.league, avail: availById[f.id]?.away }),
    ].sort((a, b) => b.prob - a.prob);
    out.push({ fixture: f, picks });
  }
  return out;
}

export { r1, r2 };
