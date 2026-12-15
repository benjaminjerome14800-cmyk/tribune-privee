import { addDays, parisDate } from "../lib/dates.mjs";
import { settleProposes, refreshProposesSummary, proposesSummary } from "../lib/proposes.mjs";
import { statsStart } from "../lib/core.mjs";
import { postBets } from "../lib/com.mjs";

export default async () => {
  const dates = [0,-1,-2,-3,-4,-5].map(n => addDays(parisDate(),n));
  await settleProposes(dates);
  if ((await proposesSummary())?.since !== statsStart()) await refreshProposesSummary();
  await postBets(dates.slice(0,2));
};
export const config = { schedule: "10,40 * * * *" };
