import { getStore } from "@netlify/blobs";
import { analyse, aiEnabled } from "./ai.mjs";
import { predict } from "./tennis-model.mjs";
import { headToHead } from "./bdl-atp.mjs";

/* Analyses IA tennis rédigées automatiquement (sans clic) :
   - chaque match du jour pas encore commencé : analyse complète + une phrase « En bref » affichée sur la carte du match ;
   - chaque joueur engagé ce jour-là : portrait d'analyste, renouvelé une fois par semaine.
   Rédigées par Claude Haiku (économique) avec les chiffres du site uniquement, puis gardées en mémoire. */

const store = () => getStore("tai");
const today = () => new Date().toISOString().slice(0, 10);
const week = () => { const d = new Date(); const j = new Date(Date.UTC(d.getUTCFullYear(), 0, 1)); return d.getUTCFullYear() + "-" + Math.ceil(((d - j) / 864e5 + j.getUTCDay() + 1) / 7); };
const pairKey = (a, b) => "pair:" + [a, b].sort().join("|");

export const ASK_MATCH = "Analyse ce match de tennis comme un analyste expert. Commence par une seule ligne au format « En bref : … » (une phrase de 25 mots maximum qui dit qui part favori, pourquoi, et s'il y a une value ou non). Puis : probabilité finale et ses deux composantes (Elo et modèle point par point), service et retour de chaque joueur (points gagnés, 1res et 2es balles, balles de break), duel des styles de jeu (bilan de chacun face au style de l'autre), projection (score en sets, nombre de jeux, tie-break), surface, forme, fatigue si indiquée, confrontations. Dis ce qui va pour et contre chaque joueur. Ne parle de value que si l'écart est net ; sinon dis qu'il n'y a pas de value. N'invente aucune statistique absente des données.";
export const ASK_PLAYER = "Fais le portrait d'analyste de ce joueur de tennis : son style de jeu et ce qu'il implique, ses forces et faiblesses chiffrées (service, retour, balles de break, tie-breaks, sets décisifs), ses meilleures et pires surfaces, sa forme récente, les profils d'adversaires qui le gênent ou lui conviennent (bilan face aux styles), et ce qu'il faut regarder avant de parier sur lui. Court et concret. N'invente aucune statistique absente des données.";

export const pickPlayer = (p, surface) => ({ nom: p.name, classement: p.rank, points: p.points, elo: p.elo, elo_surface: surface ? p.eloS?.[surface] : p.eloS, bilan: `${p.w}-${p.l}`, victoires_pct: p.winPct, surfaces: p.surf, jeux_gagnes_pct: p.games, sets_gagnes_pct: p.sets, tie_breaks: p.tb, sets_decisifs: p.dec, apres_1er_set_perdu: p.comeback, selon_niveau_adverse: p.tiers, indices_0_100: p.idx, forme_10_derniers: p.form, service: p.serve || undefined, style_de_jeu: p.style || undefined, bilan_face_aux_styles: p.vsStyle || undefined });

async function matchContent(d, m, pa, pb) {
  const pr = d.engine && predict(pa, pb, { surface: m.s, bestOf: m.bestOf || 3, avg: d.avg });
  const career = d.engine && await headToHead(pa.bid, pb.bid).catch(() => null);
  const data = {
    tournoi: `${m.t} · ${m.r}`, surface_du_match: m.s, meilleur_des_sets: m.bestOf || 3,
    probabilite_pct: m.prob != null ? { [pa.name]: m.prob, [pb.name]: 100 - m.prob } : pr?.prob != null ? { [pa.name]: pr.prob, [pb.name]: 100 - pr.prob } : null,
    modele: pr ? { elo: pr.elo, point_par_point: pr.point, projection: pr.proj ? { sets: pr.proj.sets, jeux_attendus: pr.proj.expectedGames, tie_break_pct: pr.proj.tiebreak } : null } : null,
    cotes: m.odds ? { [pa.name]: m.odds.o1, [pb.name]: m.odds.o2 } : null, value: m.value || null, fatigue: m.fatigue || null,
    face_a_face_carriere: career ? { [pa.name]: career[pa.bid] ?? 0, [pb.name]: career[pb.bid] ?? 0 } : null,
    a: pickPlayer(pa, m.s), b: pickPlayer(pb, m.s),
  };
  return `${ASK_MATCH}\n\nDonnées (JSON) :\n${JSON.stringify(data).slice(0, 14000)}`;
}
function playerContent(p) {
  const data = { ...pickPlayer(p), derniers_matchs: (p.recent || []).slice(0, 10).map((m) => `${m.won ? "V" : "D"} ${m.sc} contre ${m.oppName} (${m.t}, ${m.s})`) };
  return `${ASK_PLAYER}\n\nDonnées (JSON) :\n${JSON.stringify(data).slice(0, 12000)}`;
}
const briefOf = (text) => { const m = /En bref\s*:\s*(.+)/i.exec(text || ""); return m ? m[1].replace(/\*+/g, "").trim().slice(0, 220) : null; };

/** Rédige ce qui manque, dans le temps imparti. Les matchs les plus proches d'abord, puis les portraits des joueurs. */
export async function generateTennisAI(d, budgetMs = 18000) {
  if (!aiEnabled() || !d?.today) return { matches: 0, players: 0 };
  const t0 = Date.now(), left = () => budgetMs - (Date.now() - t0);
  const byId = Object.fromEntries((d.players || []).map((p) => [p.id, p]));
  const rows = (d.today || []).filter((m) => m.st === "scheduled" && byId[m.p1] && byId[m.p2]).sort((a, b) => String(a.d).localeCompare(String(b.d)));
  const bk = "brief:" + today();
  const briefs = (await store().get(bk, { type: "json" })) || {};
  let nm = 0, np = 0, err = null;
  for (const m of rows) {
    if (left() < 9000) break;
    if (briefs[m.id]?.done) continue;
    const pa = byId[m.p1], pb = byId[m.p2];
    try {
      const { text } = await analyse(null, 0, await matchContent(d, m, pa, pb), "standard");
      const rec = { t: Date.now(), text, match: m.id };
      await store().setJSON("m:" + m.id, rec);
      await store().setJSON(pairKey(m.p1, m.p2), rec);
      briefs[m.id] = { done: true, brief: briefOf(text) };
      await store().setJSON(bk, briefs);
      nm++;
    } catch (e) { err = String(e.message || e).slice(0, 200); break; } // budget atteint ou erreur : on réessaie au prochain passage
  }
  const wk = week();
  for (const id of [...new Set(rows.flatMap((m) => [m.p1, m.p2]))]) {
    if (left() < 9000) break;
    const k = `pl:${id}:${wk}`;
    if (await store().get(k)) continue;
    try { const { text } = await analyse(null, 0, playerContent(byId[id]), "standard"); await store().setJSON(k, { t: Date.now(), text }); np++; } catch (e) { err = String(e.message || e).slice(0, 200); break; }
  }
  const pending = rows.filter((m) => !briefs[m.id]?.done).length;
  return { matches: nm, players: np, pending, date: today(), err };
}

export async function matchAi(a, b) { const r = await store().get(pairKey(a, b), { type: "json" }); return r && r.t + 36 * 3600e3 > Date.now() ? r : null; }
export async function playerAi(id) { return (await store().get(`pl:${id}:${week()}`, { type: "json" })) || null; }
export async function todayBriefs() { return (await store().get("brief:" + today(), { type: "json" })) || {}; }
