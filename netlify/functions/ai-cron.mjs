import { parisDate, FINISHED } from "../lib/football.mjs";
import { buildCards, aiMatch, aiSummary, getMatchAi, getSummary, tennisPicks, aiEnabled, slim } from "../lib/report.mjs";
import { generatePicks, settlePicks, enrichPicks, reviewPicks, captureClosing, publishLiveBet } from "../lib/picks.mjs";
import { generateMatchPicks, settleMatchPicks } from "../lib/matchpicks.mjs";
import { generateProposes, settleProposes } from "../lib/proposes.mjs";
import { footInPlay, tennisInPlay, valueAlerts, getAlerts } from "../lib/inplay.mjs";
import { pushAll } from "../lib/push.mjs";
import { settleValues, backfillFromAlerts, refreshValueSummary } from "../lib/valtrack.mjs";
import { refreshSummary as refreshMatchSummary } from "../lib/matchpicks.mjs";
import { statsStart } from "../lib/core.mjs";
import { recordCards, modelWeight } from "../lib/calibration.mjs";
import { fetchDayOdds } from "../lib/odds.mjs";
import { meta, addDays, LIVE } from "../lib/football.mjs";
import { combined } from "./tennis.mjs";

/* Publication automatique : toutes les 10 minutes en journée, l'agent récupère les cotes,
   rédige l'analyse des matchs du jour (2 par passage pour rester dans la limite gratuite), puis le rapport. */
export default async () => {
  const t0 = Date.now();
  const left = () => 24000 - (Date.now() - t0); // tâche planifiée : 30 s maximum chez Netlify, on garde de la marge
  const date = parisDate();
  // Économie : hors des périodes de match, un passage sur trois seulement (toutes les 15 minutes)
  const dayFx = (await meta().get(`day:${date}`, { type: "json" }))?.fixtures || [];
  const now = Date.now();
  const hot = dayFx.some((f) => LIVE.has(f.status) || (f.status === "NS" && f.ts * 1000 - now < 45 * 60e3 && f.ts * 1000 - now > -150 * 60e3))
    || !!(await meta().get("atpLive", { type: "json" }))?.live;
  if (!hot && new Date().getUTCMinutes() % 15 >= 5) return;
  // Nouveau départ des statistiques : bilans recalculés une fois quand la date de départ change
  try { if ((await meta().get("statsStartApplied")) !== statsStart()) { await refreshValueSummary(); await refreshMatchSummary(); await meta().set("statsStartApplied", statsStart()); } } catch {}
  // Suivi des values : reprise des values déjà affichées (une fois), puis règlement des matchs terminés
  try { for (const d of [addDays(date, -1), date]) await backfillFromAlerts(d); await settleValues([addDays(date, -3), addDays(date, -2), addDays(date, -1), date]); } catch {}
  // Cotes de tous les matchs du jour en quelques requêtes, avant de construire les fiches
  try { await fetchDayOdds(date, dayFx.filter((f) => f.status === "NS").map((f) => f.id), 9000); } catch {}
  // Rapport du jour (Claude Sonnet, ~20 s) : passage dédié, sur les données déjà en cache, dès qu'il y a de quoi l'écrire puis toutes les 2 h
  if (aiEnabled()) {
    const sum = await getSummary(date);
    if (!sum || !sum.ready || sum.t + 8 * 3600e3 < Date.now()) { // 2 rapports par jour environ
      const cached = await buildCards(date, { maxOddsFetch: 0 });
      const ready = cached.filter((c) => c.fixture.status === "NS" && (c.model || c.odds)).length;
      if (ready) {
        let tennis = [];
        try { tennis = tennisPicks(await combined("atp")); } catch {}
        try { await aiSummary(date, cached, tennis, ready); return; } catch {} // en cas d'échec, le passage continue normalement
      }
    }
  }
  const cards = await buildCards(date, { maxOddsFetch: 12 });
  await meta().setJSON("aiRun", { t: Date.now(), cards: cards.length, models: cards.filter((c) => c.model).length, odds: cards.filter((c) => c.odds).length, values: cards.reduce((s, c) => s + (c.values?.length || 0), 0) }).catch(() => {});
  const w = await modelWeight();
  try { const y = (await meta().get(`day:${addDays(date, -1)}`, { type: "json" }))?.fixtures || []; await recordCards(cards, y); } catch {}
  try { await settlePicks(); } catch {}
  try { await reviewPicks(cards, w); } catch {}
  try { await captureClosing(3); } catch {}
  let atpRows = [], atpPlayers = [];
  try { const t = await combined("atp"); if (t?.engine) { atpRows = t.today || []; atpPlayers = t.players || []; } } catch {}
  // Direct : but du non-favori (foot) et break du non-favori (tennis)
  const tStart = Date.now();
  try { await footInPlay(date, cards, publishLiveBet); } catch {}
  try { await tennisInPlay(date, atpRows); } catch {}
  try { await valueAlerts(date, cards, atpRows); } catch {}
  // Notifications sur les téléphones abonnés : chaque nouvelle alerte (3 au plus par passage, la suite est regroupée)
  try {
    const fresh = (await getAlerts(date)).filter((a) => a.t >= tStart);
    for (const a of fresh.slice(0, 3)) await pushAll({ title: `${a.kind === "value" ? "Value" : "Direct"} · ${a.sport}`, body: `${a.match}${a.score ? " (" + a.score + ")" : ""}\n${a.event}${a.bet ? "\nPari publié : " + a.bet : ""}`, url: "/#alertes", tag: String(a.fid || a.t) });
    if (fresh.length > 3) await pushAll({ title: "Jeu Décisif", body: `${fresh.length - 3} autres alertes`, url: "/#alertes" });
  } catch {}
  try {
    const ids = await generatePicks(date, cards, slim, w, atpRows);
    if (Array.isArray(ids) && ids.length) await pushAll({ title: "Paris du jour publiés", body: `${ids.length} pari${ids.length > 1 ? "s" : ""} du jour : Safe, Fun, Ultra fun.`, url: "/#paris", tag: "picks-" + date });
  } catch {}
  try {
    const before = (await import("../lib/proposes.mjs").then((x) => x.getProposes(date))).list.length;
    const n = await generateProposes(date, cards, atpRows, w, slim, 7000, atpPlayers);
    if (n > before) await pushAll({ title: "Nos paris proposés", body: `${n - before} nouveau${n - before > 1 ? "x" : ""} pari${n - before > 1 ? "s" : ""} proposé${n - before > 1 ? "s" : ""} (buteurs, jeux, aces, buts…)`, url: "/#proposes", tag: "prop-" + date });
  } catch {}
  try { await settleProposes([addDays(date, -3), addDays(date, -2), addDays(date, -1), date]); } catch {}
  try { await generateMatchPicks(date, cards, atpRows, w); } catch {}
  try { await settleMatchPicks([addDays(date, -3), addDays(date, -2), addDays(date, -1), date]); } catch {}
  if (!aiEnabled() || left() < 4000) return;
  try { await enrichPicks(cards, slim); } catch {}
  if (left() < 4000) return;
  // Analyses de match : plus rédigées automatiquement (économie) ; elles sont faites à la demande, quand un membre clique, puis gardées en cache.
};

export const config = { schedule: "*/5 6-22 * * *" }; // de 7 h à minuit (heure de Paris en hiver), pour couvrir les matchs du soir
