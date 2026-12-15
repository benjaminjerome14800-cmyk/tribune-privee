import { refreshOdds } from "../lib/tennis-odds.mjs";

// 2 × 3 crédits NBA + 3 × au plus 3 tournois = 15 par jour.
import { goatEnabled, goatMarkets } from "../lib/nba-goat.mjs";
import { nbaDay } from "../lib/nba.mjs";
import { frBook } from "../lib/proposes.mjs";
import { addDays, parisDate } from "../lib/dates.mjs";

async function covered() {
  const today = parisDate();
  const days = await Promise.all([today,addDays(today,1)].map(nbaDay));
  if (days.some(d=>d.message)) return false;
  const games = days.flatMap(d=>d.games).filter(g=>g.status==="scheduled" && Date.parse(g.date)<Date.now()+12*3600000);
  const markets = await goatMarkets(games);
  return markets.every(({event})=>event?.bookmakers.some(b=>frBook(b.title)));
}

export default async () => {
  if (![12,22].includes(new Date().getUTCHours())) return refreshOdds("tennis");
  if (goatEnabled() && await covered().catch(()=>false)) return;
  return refreshOdds("nba");
};
export const config = { schedule: "48 6,12,13,19,22 * * *" };
