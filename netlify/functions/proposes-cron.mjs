import { parisDate, meta } from "../lib/football.mjs";
import { buildCards, slim } from "../lib/report.mjs";
import { modelWeight } from "../lib/calibration.mjs";
import { generateProposes, getProposes, MAX_PUB } from "../lib/proposes.mjs";
import { pushAll } from "../lib/push.mjs";
import { postBets } from "../lib/com.mjs";
import { combined } from "./tennis.mjs";
import { attachPapi } from "../lib/oddspapi.mjs";
import { attachFrOdds } from "../lib/fr-odds.mjs";

/* « Nos paris proposés » : toutes les 30 minutes de 8 h à 23 h, l'agent cherche les paris qui passent sur le papier
   (simples et combinés), les fait vérifier par l'IA avec toutes les données, et publie ceux qu'elle valide. */
export default async () => {
  const date = parisDate();
  const before = (await getProposes(date)).list.filter((p) => p.legs).length;
  if (before >= MAX_PUB) return;
  const cards = await buildCards(date, { maxOddsFetch: 0 }); // cotes déjà relevées par l'autre tâche
  // Seules les cotes réellement jouables chez les bookmakers français agréés (Betclic, Winamax, Unibet, PMU, NetBet) comptent.
  // Sans clé ODDS_API_KEY, aucun pari foot n'est proposé (FR_ONLY=0 pour revenir à l'ancien comportement).
  if (process.env.FR_ONLY !== "0") { try { await attachFrOdds(cards, { budgetMs: 5000 }); } catch { for (const c of cards) if (c.odds) { c.odds.best = {}; c.odds.frOnly = true; } } }
  let atpRows = [], players = [];
  const t0 = Date.now();
  try { const t = await combined("atp"); if (t?.engine) { atpRows = t.today || []; players = t.players || []; } } catch {}
  try { await attachPapi(atpRows, 9000); } catch {} // toutes les cotes tennis (OddsPapi), si la clé est réglée
  const n = await generateProposes(date, cards, atpRows, await modelWeight(), slim, Math.max(9000, 22000 - (Date.now() - t0)), players);
  await meta().setJSON("proposesRun", { t: Date.now(), before, after: n }).catch(() => {});
  if (n > before) await postBets([date]).catch(() => {}); // annoncé sur Telegram (accroche seulement si le canal est public)
  if (n > before) await pushAll({ title: "Nouveau pari proposé", body: `${n - before} pari${n - before > 1 ? "s" : ""} publié${n - before > 1 ? "s" : ""} · un pari par match`, url: "/#proposes", tag: "prop-" + date }).catch(() => {});
};

export const config = { schedule: "*/30 7-22 * * *" };
