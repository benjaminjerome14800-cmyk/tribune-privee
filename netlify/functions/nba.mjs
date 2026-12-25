import { bdlKey } from "../lib/bdl-atp.mjs";
import { json, guard } from "../lib/core.mjs";
import { nbaDay, standings, nbaDetail } from "../lib/nba.mjs";
import { parisDate, addDays } from "../lib/dates.mjs";
import { getProposes, activeBet, proposesSummary } from "../lib/proposes.mjs";
import { playersDay, syncStatus } from "../lib/nba-players.mjs";
import { goatEnabled } from "../lib/nba-goat.mjs";
import { oddsEnabled, cachedOdds } from "../lib/tennis-odds.mjs";

export default async req => {
  const params = new URL(req.url).searchParams, r = params.get("r");
  const { user, error } = await guard(req, r === "bilan" ? "admin" : r === "proposes" || r === "players" ? "vip" : "public");
  if (error) return error;
  try {
    const date = parisDate();
    if (r === "standings") return json(await standings());
    if (r === "detail") return json(await nbaDetail(params.get("id"), { home: params.get("home"), away: params.get("away"), date: params.get("date") }));
    if (r === "day") {
      const offset = Number(params.get("offset"));
      if ([-1,0,1].includes(offset)) return json(await nbaDay(addDays(date, offset)));
    }
    if (r === "bilan") return json({ summary: await proposesSummary() });
    if (r === "players-status") return json(await syncStatus()); // avancement du chargement, sans données joueurs
    if (r === "players") { const d = params.get("date"); return json(await playersDay(/^\d{4}-\d{2}-\d{2}$/.test(d || "") ? d : date)); }
    // Pari gratuit du jour : les paris `offert` (environ 75 % de chances, cote à 1,50 ou plus), sinon le premier pari publié de la journée, visible par tous tant que son match n'a pas commencé
    // Cote minimum 1,50 (18/12/2026) : un pari encore en attente sous 1,50 n'est plus affiché (il reste dans le bilan)
    const oddOk = (p) => (p.odd || p.fair || 0) >= ODD_SHOW_MIN;
    const shown = (p) => activeBet(p) && (p.status !== "pending" || oddOk(p));
    if (r === "gratuit") {
      // Paris offerts d'une journée de matchs (un match et un joueur au plus ; à défaut le premier pari publié), choisis sans regarder son statut : une fois son match commencé
      // il disparaît, et n'est jamais remplacé par un autre pari réservé aux membres.
      const offer = async d => {
        const all = (await getProposes(d)).list
          .filter(p => activeBet(p) && oddOk(p) && p.legs.every(l => startOf(l) !== null))
          .sort((a, b) => (a.at || 0) - (b.at || 0));
        const home = all.filter(p => p.offert);
        return home.length ? home : all.slice(0, 1);
      };
      const playable = p => p?.status === "pending" && p.legs.every(l => startOf(l) > Date.now());
      // Les paris NBA de la nuit prochaine (publiés dans la journée) passent avant ceux du jour
      const offers = [await offer(addDays(date, 1)), await offer(date)];
      const paris = offers.map(l => l.filter(playable)).find(l => l.length) || [];
      return json({ today: paris[0] || null, paris, started: !paris.length && offers.some(l => l.length) });
    }
    if (r === "proposes") {
      const day = async (d, all) => ({ date: d, list: (await getProposes(d)).list.filter(all ? activeBet : shown) });
      const [nba, atp] = await Promise.all([cachedOdds("nba"), cachedOdds("atp")]);
      const message = !oddsEnabled() && !goatEnabled() ? "The Odds API est désactivée. Sans cote récente, aucun pari ne peut être proposé." :
        [!goatEnabled() && !nba?.events?.length && "Aucune cote NBA récente.", !bdlKey() && !atp?.events?.length && "Aucune cote ATP récente chez The Odds API."].filter(Boolean).join(" ");
      return json({ tonight: await day(addDays(date, 1)), today: await day(date), yesterday: await day(addDays(date,-1), true), summary: user.role === "admin" ? await proposesSummary() : undefined, message }); // statistiques : admins seulement
    }
    return json({error:"Requête inconnue"},400);
  } catch {
    return json({error:"Données momentanément indisponibles."},502);
  }
};
const ODD_SHOW_MIN = Number(process.env.ODD_SHOW_MIN || 1.5);
/** Heure de début d'une sélection (ms), ou null si l'horaire exact n'est pas connu. */
const startOf = l => { const t = /T\d{2}:/.test(String(l.kickoff)) ? Date.parse(l.kickoff) : NaN; return Number.isNaN(t) ? null : t; };
export const config = { path: "/api/nba" };
