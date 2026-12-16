import { cachedOdds } from "../lib/tennis-odds.mjs";
import crypto from "node:crypto";
import { json, guard, readBody, clientIp } from "../lib/core.mjs";
import { parisDate, addDays } from "../lib/dates.mjs";
import { nbaDay, standings } from "../lib/nba.mjs";
import { analysisCards, goatEnabled } from "../lib/nba-goat.mjs";
import { aiEnabled, analyse, allowDaily, isCached } from "../lib/ai.mjs";

/* Agent IA : construit un dossier de statistiques compact, puis demande l'analyse au modèle. */

export default async (req) => {
  // Analyse à la demande réservée aux admins : les visiteurs ne déclenchent jamais d'appel IA (crédits).
  const { user, error } = await guard(req, "admin");
  if (error) return error;
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  if (!aiEnabled()) return json({ error: "L'agent IA n'est pas encore activé : configure GROQ_API_KEY ou ANTHROPIC_API_KEY dans Netlify." }, 503);
  const b = await readBody(req);
  try {
    let d = null, ttl = 3 * 3600e3;
    if (b.mode === "nba") {
      const date = [-1,0,1].map(n => addDays(parisDate(),n)).find(x => x === b.date);
      if (!date) return json({error:"Date invalide"},400);
      const g = (await nbaDay(date)).games.find(x => x.id === b.id);
      if (g) {
        const teams = (await standings()).teams || [];
        const odds = goatEnabled() && await cachedOdds("nba").catch(()=>null);
        const [card] = await analysisCards([g], teams, odds?.events || []);
        const version = goatEnabled() ? ":" + crypto.createHash("sha256").update(JSON.stringify(card)).digest("hex").slice(0,16) : "";
        d = { key: "nba:" + g.id + ":" + g.status + ":" + g.hs + ":" + g.as + version, data: card, ask: "Analyse ce match NBA, le bilan et les points marqués et encaissés par équipe. Présente les limites des projections et les risques. Ne suppose aucune absence ni cote." + (card.goat ? " Explique la projection, le rythme, les ratings récents, le repos, les points et minutes des meilleurs marqueurs et l’effet des absences signalées. Distingue cinq probable et confirmé. Compare aux marchés disponibles, sans présenter les props comme des prévisions." : "") };
      }
    }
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
