import { syncPlayers } from "../lib/nba-players.mjs";

/* Stats des joueurs NBA : récupère les matchs terminés jour par jour puis reconstruit l'agrégat.
   Le premier passage reprend toute la saison en plusieurs fois ; ensuite un seul jour par passage. */
export default async () => {
  const r = await syncPlayers(24000).catch((e) => ({ ok: false, error: String(e) }));
  console.log("players-cron", JSON.stringify(r));
};

export const config = { schedule: "20 * * * *" };
