import { addDays, parisDate } from "../lib/dates.mjs";
import { settleProposes, refreshProposesSummary, proposesSummary, fixPlayerBets, PUBLICS_V } from "../lib/proposes.mjs";
import { statsStart } from "../lib/core.mjs";
import { postBets } from "../lib/com.mjs";
import { getStore } from "@netlify/blobs";
import { fixDoubleStripe } from "../lib/stripe.mjs";

export default async () => {
  try { console.log("[results-cron] doublons Stripe : " + await fixDoubleStripe({ codes: getStore({ name: "codes", consistency: "strong" }), pay: getStore({ name: "stripe", consistency: "strong" }) })); } catch (e) { console.error("[results-cron] doublons Stripe : " + e.message); }
  const dates = [0,-1,-2,-3,-4,-5].map(n => addDays(parisDate(),n));
  await settleProposes(dates);
  try { console.log("[results-cron] paris joueurs : " + await fixPlayerBets(dates[0])); } catch (e) { console.error("[results-cron] paris joueurs : " + e.message); }
  const summary = await proposesSummary();
  if (summary?.since !== statsStart() || !summary?.publics || summary.publicsV !== PUBLICS_V) await refreshProposesSummary();
  await postBets(dates.slice(0,2));
};
export const config = { schedule: "10,40 * * * *" };
