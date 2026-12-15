import crypto from "node:crypto";
import { json, guard, readBody, clientIp } from "../lib/core.mjs";
import { meta, parisDate, addDays, leagueIds, FINISHED } from "../lib/football.mjs";
import { loadIndex, getDetails, getTeamPlayers } from "../lib/sync.mjs";
import { teamProfile, squad } from "../lib/stats.mjs";
import { fdEnabled, fdIndex, fdYearIndex, headToHead } from "../lib/fd.mjs";
import { scorerPicks, findSeasonTeam } from "../lib/scorers.mjs";
import { aiEnabled, analyse, allowDaily, isCached } from "../lib/ai.mjs";

/* Agent IA : construit un dossier de statistiques compact, puis demande l'analyse au modèle. */

async function seasonIndex() {
  if (fdEnabled()) { try { const fi = await fdIndex([...leagueIds()]); if (Object.keys(fi.fixtures).length) return fi; } catch {} }
  return loadIndex();
}
const side = (s) => s && { matchs: s.p, victoires_pct: s.winPct, nuls_pct: s.drawPct, buts_marques_par_match: s.gfAvg, buts_encaisses_par_match: s.gaAvg, plus_2_5_buts_pct: s.o25Pct, les_deux_marquent_pct: s.bttsPct, clean_sheets_pct: s.csPct, sans_marquer_pct: s.ftsPct };
function profile(idx, team) {
  if (!team) return null;
  const p = teamProfile(idx, team.id);
  if (!p.all.p) return null;
  return {
    equipe: p.team.name, forme_5_derniers: p.form, saison: side(p.all), a_domicile: side(p.home), a_l_exterieur: side(p.away),
    mi_temps: { mene_a_la_pause: p.halfTime.lead, gagne_quand_mene_pct: p.halfTime.leadWonPct, mene_au_score_a_la_pause: p.halfTime.behind, points_recuperes: p.halfTime.behindPts },
    derniers_matchs: p.recent.slice(0, 6).map((r) => `${r.res} ${r.gf}-${r.ga} ${r.home ? "vs" : "à"} ${r.opp.name}`),
  };
}
const mini = (idx, team, home) => {
  const p = team && teamProfile(idx, team.id);
  if (!p || !p.all.p) return null;
  const s = home ? p.home : p.away;
  return { forme: p.form, matchs: p.all.p, victoires_pct: p.all.winPct, [home ? "dom" : "ext"]: { matchs: s.p, victoires_pct: s.winPct, marques: s.gfAvg, encaisses: s.gaAvg, plus_2_5_pct: s.o25Pct, btts_pct: s.bttsPct } };
};
async function topPlayers(apiTeamId) {
  const sq = squad(await getTeamPlayers(apiTeamId));
  return sq.slice(0, 8).map((p) => ({ joueur: p.name, poste: p.pos, matchs: p.all.matches, minutes: p.all.minutes, buts: p.all.goals, passes: p.all.assists, tirs_cadres: p.all.shotsOn, note: p.all.rating, buts_dom: p.home.goals, buts_ext: p.away.goals }));
}
async function dayList(date) { return (await meta().get(`day:${date}`, { type: "json" }))?.fixtures || []; }

async function matchDossier(id) {
  const today = parisDate();
  const pool = [...(await dayList(today)), ...(await dayList(addDays(today, 1))), ...(await dayList(addDays(today, -1)))];
  const idx = await loadIndex();
  const f = pool.find((x) => String(x.id) === String(id)) || idx.fixtures[id];
  if (!f) return null;
  const season = await seasonIndex();
  const sh = fdEnabled() ? findSeasonTeam(f.home, season, f.league) : f.home;
  const sa = fdEnabled() ? findSeasonTeam(f.away, season, f.league) : f.away;
  const [picks] = FINISHED.has(f.status) ? [null] : await scorerPicks([f], season);
  const det = FINISHED.has(f.status) && idx.details[f.id] > 0 ? await getDetails(f.id) : null;
  let year = null;
  if (fdEnabled() && sh && sa) {
    try {
      const yi = await fdYearIndex([...leagueIds()]);
      const yp = (t) => { const p = teamProfile(yi, t.id); return p.all.p ? { matchs: p.all.p, saison_et_annee: side(p.all), a_domicile: side(p.home), a_l_exterieur: side(p.away) } : null; };
      year = { [`${f.home.name}_annee_${new Date().getUTCFullYear()}`]: yp(sh), [`${f.away.name}_annee_${new Date().getUTCFullYear()}`]: yp(sa), confrontations_directes_annee: headToHead(yi, sh.id, sa.id).slice(0, 6) };
    } catch {}
  }
  return {
    key: `m:${f.id}:${f.status}:${f.gh}-${f.ga}`,
    data: {
      match: { domicile: f.home.name, exterieur: f.away.name, competition: f.leagueName, date: f.date, statut: f.status, score: f.gh == null ? null : `${f.gh}-${f.ga}` },
      equipe_domicile: profile(season, sh), equipe_exterieur: profile(season, sa),
      joueurs_domicile: await topPlayers(f.home.id), joueurs_exterieur: await topPlayers(f.away.id),
      buteurs_probables_modele: picks?.picks?.slice(0, 6).map((p) => ({ joueur: p.name, equipe: p.team.name, probabilite_estimee_pct: p.prob, fiabilite: p.level, raisons: p.reasons })) || null,
      stats_du_match: det?.stats ? { [f.home.name]: det.stats[f.home.id], [f.away.name]: det.stats[f.away.id] } : null,
      annee_civile: year,
    },
    ask: FINISHED.has(f.status)
      ? "Analyse ce match terminé : ce que les statistiques du match révèlent, s'il est conforme aux tendances de la saison des deux équipes, et les joueurs marquants."
      : "Analyse ce match à venir : forces et faiblesses chiffrées des deux équipes (en tenant compte du lieu), tendance sur le nombre de buts (+2,5, les deux équipes marquent), scénario le plus probable selon les chiffres, et les buteurs les plus cohérents avec les données.",
  };
}

async function teamDossier(id) {
  const season = await seasonIndex();
  const p = profile(season, { id: Number(id) });
  if (!p) return null;
  return { key: `t:${id}:${parisDate()}`, data: { fiche: p }, ask: "Analyse le profil statistique de cette équipe : points forts, points faibles, différences domicile / extérieur, tendances de buts, et dans quels types de paris ses chiffres sont les plus réguliers." };
}

export default async (req) => {
  const { user, error } = await guard(req);
  if (error) return error;
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  if (!aiEnabled()) return json({ error: "L'agent IA n'est pas encore activé : ajoute la clé ANTHROPIC_API_KEY dans Netlify." }, 503);
  const b = await readBody(req);
  try {
    let d = null, ttl = 3 * 3600e3;
    if (b.mode === "match") d = await matchDossier(b.id);
    else if (b.mode === "team") { d = await teamDossier(b.id); ttl = 12 * 3600e3; }
    else if (b.mode === "tennis" || b.mode === "tplayer") {
      // Les chiffres viennent du navigateur : le cache est indexé sur leur empreinte, pour qu'une donnée
      // modifiée par un visiteur ne produise jamais une analyse affichée aux autres.
      const raw = JSON.stringify(b.data || {});
      if (raw.length >= 14000) return json({ error: "Données trop volumineuses." }, 413);
      const h = crypto.createHash("sha256").update(raw).digest("hex").slice(0, 24);
      d = b.mode === "tennis"
        ? { key: "tn:" + h + ":" + parisDate(), data: { face_a_face: JSON.parse(raw) }, ask: "Analyse ce duel de tennis comme un analyste expert : probabilité finale et ses deux composantes (Elo et modèle point par point), service et retour de chaque joueur (points gagnés, 1res et 2es balles, balles de break), projection (score en sets, nombre de jeux, tie-break), surface, forme, fatigue si indiquée, bilan selon le niveau des adversaires et confrontations. Dis ce qui va pour et contre chaque joueur. N'invente aucune statistique absente des données." }
        : { key: "tp:" + h + ":" + parisDate(), data: { joueur: JSON.parse(raw) }, ask: "Fais le portrait d'analyste de ce joueur de tennis : son style de jeu et ce qu'il implique, ses forces et faiblesses chiffrées (service, retour, balles de break, tie-breaks, sets décisifs), ses meilleures et pires surfaces, sa forme récente, les profils d'adversaires qui le gênent ou lui conviennent (bilan face aux styles). Court et concret. N'invente aucune statistique absente des données." };
      if (b.mode === "tplayer") ttl = 12 * 3600e3;
    }
    if (!d) return json({ error: "Pas assez de données pour cette analyse." }, 404);
    // Limite du jour par membre, comptée seulement pour une analyse nouvelle (le cache ne coûte rien)
    if (user.role !== "admin" && !(await isCached(d.key, ttl)) && !(await allowDaily(user.code === "Membre" ? "ip:" + clientIp(req) : user.code || clientIp(req)))) {
      return json({ error: `Limite du jour atteinte : ${process.env.AGENT_DAILY || 10} analyses nouvelles par jour. À demain !` }, 429);
    }
    const content = `${d.ask}\n\nDonnées (JSON) :\n${JSON.stringify(d.data)}`;
    const out = await analyse(d.key, ttl, content);
    return json(out);
  } catch (e) {
    return json({ error: e.message }, 502);
  }
};

export const config = { path: "/api/agent" };
