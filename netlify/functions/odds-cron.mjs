import { refreshOdds } from "../lib/tennis-odds.mjs";

// 2 × 3 crédits NBA + 3 × au plus 3 tournois = 15 par jour.
export default async () => refreshOdds([12,22].includes(new Date().getUTCHours()) ? "nba" : "tennis");
export const config = { schedule: "48 6,12,13,19,22 * * *" };
