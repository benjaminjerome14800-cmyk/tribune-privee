import { parisDate, meta } from "../lib/dates.mjs";
import { nbaDay, standings } from "../lib/nba.mjs";
import { analysisCards, goatEnabled } from "../lib/nba-goat.mjs";
import { cachedOdds, refreshOdds } from "../lib/tennis-odds.mjs";
import { activeBet, generateProposes, getProposes, MAX_PUB } from "../lib/proposes.mjs";
import { pushAll } from "../lib/push.mjs";
import { postBets } from "../lib/com.mjs";
import { combined } from "./tennis.mjs";
import { attachPapi } from "../lib/oddspapi.mjs";
export default async () => {
  const date = parisDate();
  const before = (await getProposes(date)).list.filter(activeBet).length;
  if (before >= MAX_PUB) return;
  const t0 = Date.now();
  let odds = await cachedOdds("nba").catch(() => null);
  // Paris NBA publiés avant 15 h (heure de Paris) : si aucune cote NBA récente n'est en cache alors que des matchs
  // sont prévus ce soir, on relève les cotes françaises une fois (créneau horaire réservé dans refreshOdds).
  if (!odds?.events?.length && nbaCatchUp(new Date())) {
    const games = (await nbaDay(date).catch(() => null))?.games || [];
    if (games.some((g) => g.status === "scheduled")) { await refreshOdds("nba").catch(() => {}); odds = await cachedOdds("nba").catch(() => null); }
  }
  const [day, table] = goatEnabled() || odds?.events?.length ? await Promise.all([nbaDay(date), standings()]).catch(() => []) : [];
  const cards = day?.message || (table?.message && !goatEnabled()) ? [] : await analysisCards((day?.games || []).filter(g=>g.status==="scheduled"), table?.message ? [] : table?.teams || [], odds?.events || []);
  let atpRows = [], players = [];
  try { const t = await combined("atp"); if (t?.today) { atpRows = t.today || []; players = t.players || []; } } catch {}
  try { await attachPapi(atpRows, 9000); } catch {} // toutes les cotes tennis (OddsPapi), si la clé est réglée
  const n = await generateProposes(date, cards, atpRows, 0.5, Math.max(9000, 22000 - (Date.now() - t0)), players);
  await meta().setJSON("proposesRun", { t: Date.now(), before, after: n }).catch(() => {});
  if (n > before) await postBets([date]).catch(() => {}); // annoncé sur Telegram (accroche seulement si le canal est public)
  if (n > before) await pushAll({ title: "Nouveau pari proposé", body: `${n - before} pari${n - before > 1 ? "s" : ""} publié${n - before > 1 ? "s" : ""} · un pari par match`, url: "/#proposes", tag: "prop-" + date }).catch(() => {});
};

/** Rattrapage des cotes NBA entre 11 h et 21 h UTC (12 h-22 h à Paris en hiver), avant les matchs du soir. */
export const nbaCatchUp = (now) => now.getUTCHours() >= 11 && now.getUTCHours() <= 21;

export const config = { schedule: "3,33 * * * *" };
