import { syncSeason, espnAllowed } from "../lib/espn-tennis.mjs";
import { tennisOdds } from "../lib/tennis-odds.mjs";
import { syncAtp, bdlKey } from "../lib/bdl-atp.mjs";
import { meta } from "../lib/football.mjs";

/** Charge toute la saison de tennis (ATP + WTA) puis garde les résultats et le direct à jour, même sans visiteur. */
export default async () => {
  if (bdlKey()) {
    // ATP complet : matchs, stats de match, cotes (BALLDONTLIE) ; signale s'il y a des matchs en direct
    const st = await syncAtp(7000).catch(() => null);
    if (st) await meta().setJSON("atpLive", { t: Date.now(), live: Object.values(st.matches || {}).some((m) => m.st === "L") });
    return;
  }
  if (!espnAllowed()) return;
  await syncSeason(6000);
  for (const t of ["atp", "wta"]) await tennisOdds(t).catch(() => {});
};

export const config = { schedule: "*/15 * * * *" };
