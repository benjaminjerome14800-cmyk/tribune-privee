import { json, guard, readBody } from "../lib/core.mjs";
import { meta, parisDate, addDays, leagueIds, FINISHED } from "../lib/football.mjs";
import { loadIndex, getDetails, getTeamPlayers } from "../lib/sync.mjs";
import { teamProfile, squad } from "../lib/stats.mjs";
import { fdEnabled, fdIndex, fdYearIndex, headToHead } from "../lib/fd.mjs";
import { scorerPicks, findSeasonTeam } from "../lib/scorers.mjs";
import { aiEnabled, analyse, allowQuestion, allowDaily, agentAvailable, agentRun } from "../lib/ai.mjs";
import { TOOLS, runTool } from "../lib/expert.mjs";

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

async function askDossier(question) {
  const today = parisDate();
  const season = await seasonIndex();
  const matches = [...(await dayList(today)), ...(await dayList(addDays(today, 1)))].filter((f) => !FINISHED.has(f.status)).slice(0, 14);
  const ctx = [];
  for (const f of matches) {
    const sh = fdEnabled() ? findSeasonTeam(f.home, season, f.league) : f.home;
    const sa = fdEnabled() ? findSeasonTeam(f.away, season, f.league) : f.away;
    ctx.push({ match: `${f.home.name} – ${f.away.name}`, competition: f.leagueName, date: f.date, statut: f.status, domicile: mini(season, sh, true), exterieur: mini(season, sa, false) });
  }
  // Fiches complètes des équipes citées dans la question
  const q = question.toLowerCase();
  const teams = {};
  for (const f of Object.values(season.fixtures)) { teams[f.home.id] = f.home; teams[f.away.id] = f.away; }
  const named = Object.values(teams).filter((t) => t.name && t.name.length > 3 && q.includes(t.name.toLowerCase())).slice(0, 2);
  return { data: { matchs_a_venir: ctx, equipes_citees: named.map((t) => profile(season, t)).filter(Boolean) }, ask: `Question de l'utilisateur : « ${question} ». Réponds uniquement avec les données fournies. Si elles ne permettent pas de répondre, dis-le et indique quelle donnée manque.` };
}

export default async (req) => {
  const { user, error } = await guard(req);
  if (error) return error;
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  if (!aiEnabled()) return json({ error: "L'agent IA n'est pas encore activé : ajoute la clé ANTHROPIC_API_KEY dans Netlify." }, 503);
  const b = await readBody(req);
  // Plus d'agent à qui poser des questions : l'IA travaille seule en arrière-plan (stats et paris)
  if (b.mode === "chat" || b.mode === "ask") return json({ error: "L'agent n'est plus disponible." }, 410);
  // Agent expert : réponse envoyée en direct (étapes de calcul, puis analyse). Limite d'exécution : 60 s.
  if (b.mode === "chat" && agentAvailable()) {
    const ip = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "anon";
    if (!(await allowQuestion(ip))) return json({ error: "Limite atteinte : 12 questions par heure. Réessaie un peu plus tard." }, 429);
    if (user.role !== "admin" && !(await allowDaily(user.code || ip))) return json({ error: `Limite du jour atteinte : ${process.env.AGENT_DAILY || 10} questions par jour. À demain !` }, 429);
    const history = (Array.isArray(b.history) ? b.history : []).slice(-8).map((m) => ({ role: m.role === "ai" ? "ai" : "user", text: String(m.text || "").slice(0, 2000) }));
    if (!history.length || history[history.length - 1].role !== "user") return json({ error: "Question manquante." }, 400);
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      async start(ctrl) {
        const send = (o) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
        try {
          const text = await agentRun(history, TOOLS, runTool, (step) => send({ type: "step", text: step }));
          send({ type: "answer", text });
        } catch (e) { send({ type: "error", text: e.message }); }
        ctrl.close();
      },
    });
    return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
  }
  if (b.mode === "chat") { b.mode = "ask"; b.question = (Array.isArray(b.history) ? b.history : []).slice(-1)[0]?.text || ""; }
  try {
    let d = null, ttl = 3 * 3600e3;
    if (b.mode === "match") d = await matchDossier(b.id);
    else if (b.mode === "team") { d = await teamDossier(b.id); ttl = 12 * 3600e3; }
    else if (b.mode === "tennis") {
      const raw = JSON.stringify(b.data || {});
      d = { key: null, data: { face_a_face: raw.length < 14000 ? JSON.parse(raw) : {} }, ask: "Analyse ce duel de tennis comme un analyste expert : probabilité finale et ses deux composantes (Elo et modèle point par point), service et retour de chaque joueur (points gagnés, 1res et 2es balles, balles de break), projection (score en sets, nombre de jeux, tie-break), surface, forme, fatigue si indiquée, bilan selon le niveau des adversaires et confrontations. Dis ce qui va pour et contre chaque joueur. N'invente aucune statistique absente des données." };
      d.key = "tn:" + (b.data?.a?.id || "") + ":" + (b.data?.b?.id || "") + ":" + parisDate();
    } else if (b.mode === "tplayer") {
      const raw = JSON.stringify(b.data || {});
      d = { key: "tp:" + String(b.data?.nom || "").slice(0, 60) + ":" + parisDate(), data: { joueur: raw.length < 12000 ? JSON.parse(raw) : {} }, ask: "Fais le portrait d'analyste de ce joueur de tennis : son style de jeu et ce qu'il implique, ses forces et faiblesses chiffrées (service, retour, balles de break, tie-breaks, sets décisifs), ses meilleures et pires surfaces, sa forme récente, les profils d'adversaires qui le gênent ou lui conviennent (bilan face aux styles), et ce qu'il faut regarder avant de parier sur lui. Court et concret. N'invente aucune statistique absente des données." };
      ttl = 12 * 3600e3;
    } else if (b.mode === "ask") {
      const question = String(b.question || "").trim().slice(0, 400);
      if (question.length < 4) return json({ error: "Pose une question un peu plus précise." }, 400);
      const ip = req.headers.get("x-nf-client-connection-ip") || req.headers.get("x-forwarded-for") || "anon";
      if (!(await allowQuestion(ip))) return json({ error: "Limite atteinte : 12 questions par heure. Réessaie un peu plus tard." }, 429);
      d = await askDossier(question);
      d.key = null;
    }
    if (!d) return json({ error: "Pas assez de données pour cette analyse." }, 404);
    const content = `${d.ask}\n\nDonnées (JSON) :\n${JSON.stringify(d.data)}`;
    const out = await analyse(d.key, ttl, content);
    return json(out);
  } catch (e) {
    return json({ error: e.message }, 502);
  }
};

export const config = { path: "/api/agent" };
