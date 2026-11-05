import { parisDate, FINISHED } from "../lib/football.mjs";
import { buildCards, aiMatch, aiSummary, getMatchAi, getSummary, tennisPicks, aiEnabled, slim } from "../lib/report.mjs";
import { generatePicks, settlePicks, enrichPicks, reviewPicks, captureClosing } from "../lib/picks.mjs";
import { recordCards, modelWeight } from "../lib/calibration.mjs";
import { meta, addDays } from "../lib/football.mjs";
import { combined } from "./tennis.mjs";

/* Publication automatique : toutes les 10 minutes en journée, l'agent récupère les cotes,
   rédige l'analyse des matchs du jour (2 par passage pour rester dans la limite gratuite), puis le rapport. */
export default async () => {
  const t0 = Date.now();
  const left = () => 8500 - (Date.now() - t0); // les fonctions s'arrêtent vers 10 s : on garde de la marge
  const date = parisDate();
  const cards = await buildCards(date, { maxOddsFetch: 3 });
  const w = await modelWeight();
  try { const y = (await meta().get(`day:${addDays(date, -1)}`, { type: "json" }))?.fixtures || []; await recordCards(cards, y); } catch {}
  try { await settlePicks(); } catch {}
  try { await reviewPicks(cards, w); } catch {}
  try { await captureClosing(3); } catch {}
  let atpRows = [];
  try { const t = await combined("atp"); if (t?.engine) atpRows = t.today || []; } catch {}
  try { await generatePicks(date, cards, slim, w, atpRows); } catch {}
  if (!aiEnabled() || left() < 4000) return;
  try { await enrichPicks(cards, slim); } catch {}
  if (left() < 4000) return;
  for (const c of cards) {
    if (FINISHED.has(c.fixture.status) || c.fixture.status !== "NS") continue;
    if (await getMatchAi(date, c.fixture.id)) continue;
    try { await aiMatch(date, c); } catch {}
    return; // une analyse de match par passage
  }
  const sum = await getSummary(date);
  if ((!sum || sum.t + 3 * 3600e3 < Date.now()) && left() > 4000) {
    let tennis = [];
    try { tennis = tennisPicks(await combined("atp")); } catch {}
    try { await aiSummary(date, cards, tennis); } catch {}
  }
};

export const config = { schedule: "*/5 6-21 * * *" };
