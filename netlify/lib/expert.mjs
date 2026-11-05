import { parisDate, addDays, FINISHED, meta } from "./football.mjs";
import { buildCards, seasonIdx } from "./report.mjs";
import { teamProfile } from "./stats.mjs";
import { combined } from "../functions/tennis.mjs";
import { predict, tennisFairMarkets } from "./tennis-model.mjs";
import { loadCalib, calibReport } from "./calibration.mjs";
import { listAll } from "./core.mjs";

/* Outils de l'agent IA : chaque outil calcule à partir des données et des modèles du site.
   L'IA choisit les outils à appeler, puis rédige sa réponse uniquement avec leurs résultats. */

const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim();
const like = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x.includes(y) || y.includes(x) || y.split(" ").filter((w) => w.length > 3).some((w) => x.includes(w))); };
const r1 = (v) => Math.round(v * 10) / 10;

/* ----- Marchés foot calculés sur la matrice des scores (combinés du même match : corrélations exactes) ----- */
const FOOT_MARKETS = {
  victoire_domicile: (i, j) => i > j, nul: (i, j) => i === j, victoire_exterieur: (i, j) => i < j,
  domicile_ou_nul: (i, j) => i >= j, nul_ou_exterieur: (i, j) => i <= j, pas_de_nul: (i, j) => i !== j,
  plus_0_5: (i, j) => i + j > 0, plus_1_5: (i, j) => i + j > 1, plus_2_5: (i, j) => i + j > 2, plus_3_5: (i, j) => i + j > 3, plus_4_5: (i, j) => i + j > 4,
  moins_1_5: (i, j) => i + j < 2, moins_2_5: (i, j) => i + j < 3, moins_3_5: (i, j) => i + j < 4,
  les_deux_marquent: (i, j) => i > 0 && j > 0, une_equipe_ne_marque_pas: (i, j) => i === 0 || j === 0,
  domicile_marque: (i) => i > 0, exterieur_marque: (i, j) => j > 0, domicile_plus_1_5: (i) => i > 1, exterieur_plus_1_5: (i, j) => j > 1,
  domicile_gagne_par_2_ou_plus: (i, j) => i - j >= 2, exterieur_gagne_par_2_ou_plus: (i, j) => j - i >= 2,
  domicile_sans_encaisser: (i, j) => j === 0, exterieur_sans_encaisser: (i) => i === 0,
};
const exactScore = (m) => { const x = String(m).match(/^score_(\d+)_(\d+)$/); return x ? (i, j) => i === Number(x[1]) && j === Number(x[2]) : null; };
function matrixProb(mat, preds) {
  let p = 0;
  for (let i = 0; i < mat.length; i++) for (let j = 0; j < mat[i].length; j++) if (preds.every((f) => f(i, j))) p += mat[i][j];
  return p;
}

let cache = null;
async function cards() {
  if (cache && cache.t + 60e3 > Date.now()) return cache.v;
  const today = parisDate();
  const [a, b] = await Promise.all([buildCards(today, { maxOddsFetch: 0 }), buildCards(addDays(today, 1), { maxOddsFetch: 0 }).catch(() => [])]);
  cache = { t: Date.now(), v: [...a, ...b] };
  return cache.v;
}
let tcache = null;
async function atp() {
  if (tcache && tcache.t + 60e3 > Date.now()) return tcache.v;
  tcache = { t: Date.now(), v: await combined("atp").catch(() => null) };
  return tcache.v;
}
const cardSummary = (c) => ({
  id: c.fixture.id, match: `${c.fixture.home.name} – ${c.fixture.away.name}`, competition: c.fixture.leagueName, heure: c.fixture.date, statut: c.fixture.status,
  score: c.fixture.gh == null ? null : `${c.fixture.gh}-${c.fixture.ga}`,
  proba_pct: c.model && { domicile: c.model.home, nul: c.model.draw, exterieur: c.model.away, plus_2_5: c.model.over25, les_deux_marquent: c.model.bttsYes },
  cotes: c.odds && { domicile: c.odds.home, nul: c.odds.draw, exterieur: c.odds.away, plus_2_5: c.odds.over25, moins_2_5: c.odds.under25 },
  values: c.values?.map((v) => `${v.market} à ${v.odd} (nous ${v.prob} %, cote ${v.implied} %, +${v.edge} %)`),
});

/* ----- Définition des outils (format Claude) ----- */
export const TOOLS = [
  { name: "matchs_du_jour", description: "Liste les matchs de foot d'aujourd'hui et de demain (avec probabilités du modèle, cotes et values) et les matchs ATP en cours (probabilités, cotes, values). À utiliser pour toute question sur les matchs à venir, ce soir, demain, ou pour trouver l'identifiant d'un match.", input_schema: { type: "object", properties: { sport: { type: "string", enum: ["foot", "tennis", "tous"] } } } },
  { name: "analyse_match_foot", description: "Dossier complet d'un match de foot : probabilités du modèle sur tous les marchés, buts attendus, scores les plus probables, cotes, values, absences et compositions, repos, buteurs probables et leurs raisons, profils des deux équipes. Paramètre : id du match (via matchs_du_jour) ou noms des équipes.", input_schema: { type: "object", properties: { match_id: { type: "string" }, equipes: { type: "string", description: "ex. 'PSG Marseille'" } } } },
  { name: "fiche_equipe", description: "Statistiques de la saison d'une équipe : bilans global, domicile, extérieur, buts, +2,5, les deux marquent, clean sheets, forme, derniers matchs.", input_schema: { type: "object", properties: { equipe: { type: "string" } }, required: ["equipe"] } },
  { name: "duel_tennis", description: "Duel ATP entre deux joueurs : probabilité finale (Elo + modèle point par point), service et retour, projection (score en sets, nombre de jeux, tie-break, handicap) et toutes les cotes justes (sans marge).", input_schema: { type: "object", properties: { joueur_a: { type: "string" }, joueur_b: { type: "string" }, surface: { type: "string", enum: ["Hard", "Clay", "Grass"] }, sets_gagnants: { type: "integer", enum: [3, 5], description: "3 = au meilleur des 3 sets, 5 = des 5 sets" } }, required: ["joueur_a", "joueur_b"] } },
  { name: "cote_juste_combine", description: "Calcule la probabilité et la cote juste d'un combiné. Pour plusieurs paris du MÊME match de foot, la corrélation est calculée exactement sur la matrice des scores (ex. victoire + plus de 2,5 buts). Marchés foot possibles : " + Object.keys(FOOT_MARKETS).join(", ") + ", ou score_X_Y. Pour le tennis : marche = 'victoire_a' ou 'victoire_b' avec les joueurs.", input_schema: { type: "object", properties: { selections: { type: "array", items: { type: "object", properties: { sport: { type: "string", enum: ["foot", "tennis"] }, match_id: { type: "string" }, equipes: { type: "string" }, joueur_a: { type: "string" }, joueur_b: { type: "string" }, marche: { type: "string" } }, required: ["marche"] } }, cote_proposee: { type: "number", description: "cote du bookmaker pour le combiné, si l'utilisateur la donne" } }, required: ["selections"] } },
  { name: "verifier_value", description: "Compare une probabilité et une cote : espérance (EV), probabilité implicite, seuil de rentabilité, et mise indicative en unités (Kelly fractionné au quart, plafonné à 2 unités).", input_schema: { type: "object", properties: { probabilite_pct: { type: "number" }, cote: { type: "number" } }, required: ["probabilite_pct", "cote"] } },
  { name: "tendance_saison", description: "Fréquence réelle d'un événement sur toute la saison (ex. % de matchs à +2,5 buts d'une équipe à domicile, % de victoires à l'extérieur…), avec l'échantillon et la cote juste équivalente. Marchés : victoire, nul, defaite, plus_1_5, plus_2_5, plus_3_5, les_deux_marquent, clean_sheet, marque.", input_schema: { type: "object", properties: { equipe: { type: "string" }, marche: { type: "string" }, lieu: { type: "string", enum: ["tous", "domicile", "exterieur"] }, derniers_matchs: { type: "integer" } }, required: ["equipe", "marche"] } },
  { name: "values_du_moment", description: "Toutes les values détectées en ce moment (foot et tennis), triées par écart.", input_schema: { type: "object", properties: {} } },
  { name: "nos_resultats", description: "Bilan des paris publiés par le site : réussite, rendement par catégorie, CLV (comparaison à la cote de clôture), et fiabilité du modèle (calibration).", input_schema: { type: "object", properties: {} } },
];

/* ----- Exécution des outils ----- */
async function findCard(input) {
  const list = await cards();
  if (input.match_id) { const c = list.find((x) => String(x.fixture.id) === String(input.match_id)); if (c) return c; }
  if (input.equipes) {
    const words = norm(input.equipes).split(" ").filter((w) => w.length > 2);
    let best = null, score = 0;
    for (const c of list) {
      const n = norm(`${c.fixture.home.name} ${c.fixture.away.name}`);
      const s = words.filter((w) => n.includes(w)).length;
      if (s > score) { score = s; best = c; }
    }
    return best;
  }
  return null;
}
async function findPlayer(name) {
  const d = await atp();
  if (!d?.players) return null;
  return d.players.find((p) => norm(p.name) === norm(name)) || d.players.find((p) => like(p.name, name)) || null;
}
const teamSide = (s) => s && { matchs: s.p, victoires_pct: s.winPct, nuls_pct: s.drawPct, marques_par_match: s.gfAvg, encaisses_par_match: s.gaAvg, plus_2_5_pct: s.o25Pct, les_deux_marquent_pct: s.bttsPct, clean_sheets_pct: s.csPct };
async function findTeam(name) {
  const idx = await seasonIdx();
  const teams = {};
  for (const f of Object.values(idx.fixtures)) { teams[f.home.id] = f.home; teams[f.away.id] = f.away; }
  const all = Object.values(teams);
  const t = all.find((x) => norm(x.name) === norm(name)) || all.find((x) => like(x.full || x.name, name) || like(x.name, name));
  return t ? { idx, team: t } : null;
}

export async function runTool(name, input = {}) {
  if (name === "matchs_du_jour") {
    const out = {};
    if (input.sport !== "tennis") out.foot = (await cards()).filter((c) => !FINISHED.has(c.fixture.status)).slice(0, 30).map(cardSummary);
    if (input.sport !== "foot") {
      const d = await atp();
      out.tennis_atp = d?.engine ? (d.today || []).map((m) => ({ id: m.id, match: `${m.n1} – ${m.n2}`, tournoi: m.t, tour: m.r, surface: m.s, statut: m.st, score: m.sc || null, proba_pct: m.prob != null ? { [m.n1]: m.prob, [m.n2]: 100 - m.prob } : null, proba_en_direct_pct: m.liveProb ?? null, cotes: m.odds && { [m.n1]: m.odds.o1, [m.n2]: m.odds.o2 }, value: m.value ? `${m.value.player} à ${m.value.odd} (+${m.value.ev} %)` : null })) : "données tennis complètes non disponibles (formule BALLDONTLIE)";
    }
    return out;
  }
  if (name === "analyse_match_foot") {
    const c = await findCard(input);
    if (!c) return { erreur: "Match introuvable aujourd'hui ou demain. Utilise matchs_du_jour pour voir la liste." };
    const idx = await seasonIdx();
    const prof = (t) => { const p = teamProfile(idx, t.id); return p.all.p ? { forme: p.form, saison: teamSide(p.all), domicile: teamSide(p.home), exterieur: teamSide(p.away) } : null; };
    const m = c.model;
    return {
      ...cardSummary(c),
      modele: m && { buts_attendus: `${m.xgHome} - ${m.xgAway}`, marches_pct: { domicile: m.home, nul: m.draw, exterieur: m.away, double_chance_1N: m.dc1X, double_chance_N2: m.dcX2, plus_1_5: m.over15, plus_2_5: m.over25, plus_3_5: m.over35, les_deux_marquent: m.bttsYes }, autres: m.extra, echantillon_matchs: m.sample, xg_utilises: m.xgUsed, repos_jours: m.rest, ajuste_absences: m.adjusted },
      absences_et_compos: c.avail || "non disponibles",
      buteurs_probables: c.picks?.map((p) => ({ joueur: p.name, equipe: p.team.name, proba_pct: p.prob, fiabilite: p.level, cote: p.odd, raisons: p.reasons })),
      equipe_domicile: prof(c.fixture.home), equipe_exterieur: prof(c.fixture.away),
    };
  }
  if (name === "fiche_equipe") {
    const f = await findTeam(input.equipe);
    if (!f) return { erreur: "Équipe introuvable dans les championnats suivis." };
    const p = teamProfile(f.idx, f.team.id);
    return { equipe: p.team.name, forme_5_derniers: p.form, saison: teamSide(p.all), domicile: teamSide(p.home), exterieur: teamSide(p.away), derniers_matchs: p.recent.slice(0, 8).map((r) => `${r.date.slice(0, 10)} ${r.res} ${r.gf}-${r.ga} ${r.home ? "vs" : "à"} ${r.opp.name}`), prochains: p.upcoming.map((u) => `${u.date.slice(0, 10)} ${u.home ? "vs" : "à"} ${u.opp.name}`) };
  }
  if (name === "duel_tennis") {
    const d = await atp();
    if (!d?.engine) return { erreur: "Le moteur tennis complet demande la formule BALLDONTLIE avec les matchs." };
    const [A, B] = await Promise.all([findPlayer(input.joueur_a), findPlayer(input.joueur_b)]);
    if (!A || !B) return { erreur: `Joueur introuvable : ${!A ? input.joueur_a : input.joueur_b}` };
    const surface = input.surface || "Hard", bestOf = input.sets_gagnants === 5 ? 5 : 3;
    const pr = predict(A, B, { surface, bestOf, avg: d.avg });
    if (!pr) return { erreur: "Pas assez de données sur ces joueurs." };
    const sv = (p) => ({ joueur: p.name, classement: p.rank, elo: p.elo, elo_surface: p.eloS?.[surface], bilan: `${p.w}-${p.l}`, surfaces: p.surf, service_retour: p.serve, forme: p.form, tie_breaks: p.tb, sets_decisifs: p.dec, selon_niveau_adverse: p.tiers });
    return { surface, sets_gagnants: bestOf, probabilite_finale_pct: { [A.name]: pr.prob, [B.name]: 100 - pr.prob }, composantes_pct: { elo: pr.elo, point_par_point: pr.point }, projection: pr.proj && { points_gagnes_au_service_pct: { [A.name]: pr.proj.pointA, [B.name]: pr.proj.pointB }, jeux_de_service_tenus_pct: { [A.name]: Math.round(pr.proj.holdA * 100), [B.name]: Math.round(pr.proj.holdB * 100) }, score_en_sets_pct: pr.proj.sets, jeux_attendus: pr.proj.expectedGames, tie_break_pct: pr.proj.tiebreak }, cotes_justes: pr.proj ? tennisFairMarkets(pr.proj, A.name, B.name, bestOf) : null, joueur_a: sv(A), joueur_b: sv(B) };
  }
  if (name === "cote_juste_combine") {
    const groups = new Map(); const notes = [];
    for (const s of input.selections || []) {
      if (s.sport === "tennis") {
        const d = await atp();
        const [A, B] = await Promise.all([findPlayer(s.joueur_a), findPlayer(s.joueur_b)]);
        if (!d?.engine || !A || !B) return { erreur: "Sélection tennis introuvable." };
        const live = (d.today || []).find((m) => (m.p1 === A.id && m.p2 === B.id) || (m.p1 === B.id && m.p2 === A.id));
        const pr = predict(A, B, { surface: live?.s || "Hard", bestOf: live?.bestOf || 3, avg: d.avg });
        const pA = (pr?.prob ?? 50) / 100;
        groups.set("t" + A.id + B.id + Math.random(), { label: `${s.marche === "victoire_b" ? B.name : A.name} gagne`, p: s.marche === "victoire_b" ? 1 - pA : pA });
        continue;
      }
      const c = await findCard(s);
      if (!c?.model?._m) return { erreur: `Match introuvable ou sans modèle : ${s.equipes || s.match_id}` };
      const f = FOOT_MARKETS[s.marche] || exactScore(s.marche);
      if (!f) return { erreur: `Marché inconnu : ${s.marche}` };
      const g = groups.get(c.fixture.id) || { label: `${c.fixture.home.name} – ${c.fixture.away.name}`, preds: [], names: [], mat: c.model._m };
      g.preds.push(f); g.names.push(s.marche); groups.set(c.fixture.id, g);
    }
    let p = 1; const legs = [];
    for (const g of groups.values()) {
      const pg = g.preds ? matrixProb(g.mat, g.preds) : g.p;
      if (g.preds && g.preds.length > 1) { const indep = g.preds.reduce((acc, f) => acc * matrixProb(g.mat, [f]), 1); notes.push(`${g.label} : ${g.names.join(" + ")} = ${r1(pg * 100)} % ensemble (et non ${r1(indep * 100)} % en les multipliant : les deux paris sont liés)`); }
      legs.push({ selection: g.preds ? `${g.label} : ${g.names.join(" + ")}` : g.label, proba_pct: r1(pg * 100), cote_juste: Math.round((1 / pg) * 100) / 100 });
      p *= pg;
    }
    const out = { selections: legs, proba_combine_pct: r1(p * 100), cote_juste_combine: Math.round((1 / p) * 100) / 100, correlations: notes };
    if (input.cote_proposee) out.verification = await runTool("verifier_value", { probabilite_pct: p * 100, cote: input.cote_proposee });
    return out;
  }
  if (name === "verifier_value") {
    const p = Math.max(0.001, Math.min(0.999, Number(input.probabilite_pct) / 100)), o = Number(input.cote);
    if (!(o > 1)) return { erreur: "Cote invalide." };
    const ev = p * o - 1, kelly = (p * o - 1) / (o - 1);
    return { esperance_pct: r1(ev * 100), proba_implicite_cote_pct: r1(100 / o), cote_juste: Math.round((1 / p) * 100) / 100, value: ev > 0, mise_indicative_unites: ev > 0 ? Math.min(2, Math.round(kelly * 0.25 * 100 * 10) / 10) : 0, rappel: "Une unité = 1 % du budget dédié aux paris. Une espérance positive n'empêche pas de perdre ce pari." };
  }
  if (name === "tendance_saison") {
    const f = await findTeam(input.equipe);
    if (!f) return { erreur: "Équipe introuvable." };
    const id = f.team.id;
    let list = Object.values(f.idx.fixtures).filter((x) => FINISHED.has(x.status) && x.gh != null && (x.home.id === id || x.away.id === id));
    if (input.lieu === "domicile") list = list.filter((x) => x.home.id === id);
    if (input.lieu === "exterieur") list = list.filter((x) => x.away.id === id);
    list.sort((a, b) => b.ts - a.ts);
    if (input.derniers_matchs) list = list.slice(0, input.derniers_matchs);
    const test = { victoire: (gf, ga) => gf > ga, nul: (gf, ga) => gf === ga, defaite: (gf, ga) => gf < ga, plus_1_5: (gf, ga) => gf + ga > 1, plus_2_5: (gf, ga) => gf + ga > 2, plus_3_5: (gf, ga) => gf + ga > 3, les_deux_marquent: (gf, ga) => gf > 0 && ga > 0, clean_sheet: (gf, ga) => ga === 0, marque: (gf) => gf > 0 }[input.marche];
    if (!test) return { erreur: "Marché inconnu." };
    const hits = list.filter((x) => { const h = x.home.id === id; return test(h ? x.gh : x.ga, h ? x.ga : x.gh); }).length;
    const rate = list.length ? hits / list.length : 0;
    return { equipe: f.team.name, marche: input.marche, lieu: input.lieu || "tous", matchs: list.length, reussites: hits, frequence_pct: r1(rate * 100), cote_juste_equivalente: rate > 0 ? Math.round((1 / rate) * 100) / 100 : null, attention: list.length < 10 ? "échantillon petit : prudence" : null };
  }
  if (name === "values_du_moment") {
    const foot = (await cards()).filter((c) => c.fixture.status === "NS").flatMap((c) => (c.values || []).map((v) => ({ sport: "foot", match: `${c.fixture.home.name} – ${c.fixture.away.name}`, pari: v.market, cote: v.odd, nous_pct: v.prob, cote_pct: v.implied, ecart_pct: v.edge })));
    const d = await atp();
    const tennis = (d?.values || []).map((v) => ({ sport: "tennis", match: `${v.n1} – ${v.n2}`, pari: `Victoire ${v.player}`, cote: v.odd, nous_pct: v.prob, ecart_pct: v.ev }));
    return { values: [...foot, ...tennis].sort((a, b) => b.ecart_pct - a.ecart_pct).slice(0, 15) };
  }
  if (name === "nos_resultats") {
    const bets = await listAll("bets");
    const done = bets.filter((b) => b.status === "won" || b.status === "lost");
    const by = {};
    for (const b of done) { const k = b.cat; (by[k] ||= { paris: 0, gagnes: 0, unites: 0, profit: 0 }); by[k].paris++; if (b.status === "won") by[k].gagnes++; by[k].unites += b.units || 1; by[k].profit += b.status === "won" ? (b.units || 1) * (b.odds - 1) : -(b.units || 1); }
    const clv = bets.flatMap((b) => (b.auto?.selections || []).filter((s) => s.close).map((s) => s.odd / s.close - 1));
    return {
      par_categorie: Object.fromEntries(Object.entries(by).map(([k, v]) => [{ safe: "Safe", medium: "Fun", fun: "Ultra fun" }[k] || k, { paris: v.paris, reussite_pct: Math.round((v.gagnes / v.paris) * 100), rendement_pct: r1((v.profit / v.unites) * 100) }])),
      clv_moyenne_pct: clv.length ? r1((clv.reduce((a, b) => a + b, 0) / clv.length) * 100) : null, clv_echantillon: clv.length,
      fiabilite_modele: calibReport(await loadCalib()),
    };
  }
  return { erreur: "Outil inconnu." };
}
