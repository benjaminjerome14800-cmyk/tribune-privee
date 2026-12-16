import { refreshOdds } from "../lib/tennis-odds.mjs";
import { bdlKey } from "../lib/bdl-atp.mjs";
import { nbaDay } from "../lib/nba.mjs";
import { addDays, parisDate } from "../lib/dates.mjs";

// Quatre créneaux fixes. Le cinquième utilise les crédits libérés par l'ATP.
export function oddsSlot(now) {
  const h = now.getUTCHours();
  if (h === 6) return "tennis";
  if ([0,16,22].includes(h)) return "nba"; // 2 h UTC retiré (matchs en cours) : remplacé par le rattrapage de proposes-cron avant 15 h
  if (h === 19 && bdlKey() && ![1,4].includes(now.getUTCDay())) return "nba";
}

async function upcoming(now) {
  const today = parisDate(now);
  const days = await Promise.all([today,addDays(today,1)].map(nbaDay));
  return days.some(d=>d.message || d.games.some(g=>{
    const delay = Date.parse(g.date)-now.getTime();
    return g.status==="scheduled" && delay>0 && delay<12*3600000;
  }));
}

export default async () => {
  const now = new Date(), sport = oddsSlot(now);
  if (!sport || !process.env.ODDS_API_KEY?.trim()) return;
  if (sport==="nba" && !await upcoming(now).catch(()=>true)) return;
  await refreshOdds(sport,now);
};
export const config = { schedule: "48 0,6,16,19,22 * * *" };
