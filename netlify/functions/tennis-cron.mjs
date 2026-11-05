import { syncSeason } from "../lib/espn-tennis.mjs";
import { tennisOdds } from "../lib/tennis-odds.mjs";

/** Charge toute la saison de tennis (ATP + WTA) puis garde les résultats et le direct à jour, même sans visiteur. */
export default async () => {
  await syncSeason(6000);
  for (const t of ["atp", "wta"]) await tennisOdds(t).catch(() => {});
};

export const config = { schedule: "*/10 * * * *" };
