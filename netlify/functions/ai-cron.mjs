import { parisDate, FINISHED } from "../lib/football.mjs";
import { buildCards, aiMatch, aiSummary, getMatchAi, getSummary, tennisPicks, aiEnabled, slim } from "../lib/report.mjs";
import { generatePicks, settlePicks, enrichPicks, reviewPicks, captureClosing, publishLiveBet } from "../lib/picks.mjs";
import { generateMatchPicks, settleMatchPicks } from "../lib/matchpicks.mjs";
import { footInPlay, tennisInPlay } from "../lib/inplay.mjs";
import { recordCards, modelWeight } from "../lib/calibration.mjs";
import { meta, addDays, LIVE } from "../lib/football.mjs";
import { combined } from "./tennis.mjs";

/* Publication automatique : toutes les 10 minutes en journée, l'agent récupère les cotes,
   rédige l'analyse des matchs du jour (2 par passage pour rester dans la limite gratuite), puis le rapport. */
export default async () => {
  const t0 = Date.now();
  const left = () => 8500 - (Date.now() - t0); // les fonctions s'arrêtent vers 10 s : on garde de la marge
  const date = parisDate();
  // Économie : hors des périodes de match, un passage sur trois seulement (toutes les 15 minutes)
  const dayFx = (await meta().get(`day:${date}`, { type: "json" }))?.fixtures || [];
  const now = Date.now();
  const hot = dayFx.some((f) => LIVE.has(f.status) || (f.status === "NS" && f.ts * 1000 - now < 45 * 60e3 && f.ts * 1000 - now > -150 * 60e3))
    || !!(await meta().get("atpLive", { type: "json" }))?.live;
  if (!hot && new Date().getUTCMinutes() % 15 >= 5) return;
  const cards = await buildCards(date, { maxOddsFetch: 3 });
  const w = await modelWeight();
  try { const y = (await meta().get(`day:${addDays(date, -1)}`, { type: "json" }))?.fixtures || []; await recordCards(cards, y); } catch {}
  try { await settlePicks(); } catch {}
  try { await reviewPicks(cards, w); } catch {}
  try { await captureClosing(3); } catch {}
  let atpRows = [];
  try { const t = await combined("atp"); if (t?.engine) atpRows = t.today || []; } catch {}
  // Direct : but du non-favori (foot) et break du non-favori (tennis)
  try { await footInPlay(date, cards, publishLiveBet); } catch {}
  try { await tennisInPlay(date, atpRows); } catch {}
  try { await generatePicks(date, cards, slim, w, atpRows); } catch {}
  try { await generateMatchPicks(date, cards, atpRows, w); } catch {}
  try { await settleMatchPicks([addDays(date, -3), addDays(date, -2), addDays(date, -1), date]); } catch {}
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

export const config = { schedule: "*/5 6-22 * * *" }; // de 7 h à minuit (heure de Paris en hiver), pour couvrir les matchs du soir
