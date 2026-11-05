import { syncSeason, espnAllowed } from "../lib/espn-tennis.mjs";
import { tennisOdds } from "../lib/tennis-odds.mjs";
import { syncAtp, bdlKey } from "../lib/bdl-atp.mjs";

/** Charge toute la saison de tennis (ATP + WTA) puis garde les résultats et le direct à jour, même sans visiteur. */
export default async () => {
  if (bdlKey()) { await syncAtp(7000).catch(() => {}); return; } // ATP complet : matchs, stats de match, cotes (BALLDONTLIE)
  if (!espnAllowed()) return;
  await syncSeason(6000);
  for (const t of ["atp", "wta"]) await tennisOdds(t).catch(() => {});
};

export const config = { schedule: "*/10 * * * *" };
