import { syncPlayers } from "../lib/nba-players.mjs";

/* Stats des joueurs NBA : récupère les matchs terminés jour par jour puis reconstruit l'agrégat.
   Toutes les 5 minutes : la saison se charge en quelques passages, ensuite rien à faire jusqu'au lendemain. */
export default async () => {
  const r = await syncPlayers(12000).catch((e) => ({ ok: false, error: String(e) }));
  console.log("players-cron", JSON.stringify(r));
};

export const config = { schedule: "*/5 * * * *" };
