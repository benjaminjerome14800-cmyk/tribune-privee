import { parisDate, addDays, meta } from "../lib/dates.mjs";
import { nbaDay, standings } from "../lib/nba.mjs";
import { analysisCards, goatEnabled } from "../lib/nba-goat.mjs";
import { cachedOdds, refreshOdds } from "../lib/tennis-odds.mjs";
import { activeBet, generateProposes, getProposes, MAX_PUB } from "../lib/proposes.mjs";
import { pushAll } from "../lib/push.mjs";
import { postBets } from "../lib/com.mjs";
import { combined } from "./tennis.mjs";
import { attachPapi } from "../lib/oddspapi.mjs";
import { addPlayerBets } from "../lib/player-bets.mjs";
import { addHomeBets } from "../lib/home-bets.mjs";

/** Fenêtre de publication des paris NBA de la nuit : de 11 h à 21 h UTC (12 h-22 h à Paris en hiver, 13 h-23 h en été). */
export const nbaCatchUp = (now) => now.getUTCHours() >= 11 && now.getUTCHours() <= 21;

const announce = async (date, before, n) => {
  if (n <= before) return;
  await postBets([date]).catch(() => {}); // annoncé sur Telegram (accroche seulement si le canal est public)
  await pushAll({ title: "Nouveau pari proposé", body: `${n - before} pari${n - before > 1 ? "s" : ""} publié${n - before > 1 ? "s" : ""} · un pari par match`, url: "/#proposes", tag: "prop-" + date }).catch(() => {});
};

async function nbaCards(date, odds, table) {
  const day = await nbaDay(date).catch(() => null);
  if (!day || day.message || (table?.message && !goatEnabled())) return [];
  const games = (day.games || []).filter((g) => g.status === "scheduled");
  return games.length ? analysisCards(games, table?.message ? [] : table?.teams || [], odds?.events || []) : [];
}

export default async () => {
  const now = new Date(), date = parisDate(now), t0 = Date.now();
  const before = (await getProposes(date)).list.filter(activeBet).length;
  let odds = await cachedOdds("nba").catch(() => null);

  /* Paris NBA de la nuit prochaine, publiés dans la journée (avant 15 h à Paris).
     Les matchs NBA du soir commencent après minuit à Paris : ils appartiennent à la date du lendemain
     (même clé que leur règlement), mais sont analysés et publiés dès midi. */
  const next = addDays(date, 1);
  if (nbaCatchUp(now)) {
    const nightBefore = (await getProposes(next)).list.filter(activeBet).length;
    const nightGames = ((await nbaDay(next).catch(() => null))?.games || []).filter((g) => g.status === "scheduled");
    if (nightGames.length && nightBefore < MAX_PUB) {
      // Aucune cote NBA récente : on relève les cotes françaises une fois (créneau horaire réservé dans refreshOdds)
      if (!odds?.events?.length) { await refreshOdds("nba", now).catch(() => {}); odds = await cachedOdds("nba").catch(() => null); }
      if (goatEnabled() || odds?.events?.length) {
        const table = await standings().catch(() => null);
        const cards = await nbaCards(next, odds, table);
        // D'abord les paris offerts sur l'accueil (environ 75 % de chances, vraie cote à 1,50 ou plus)
        await addHomeBets(next, date, cards).catch((e) => console.log("paris accueil : erreur", String(e).slice(0, 200)));
        const n = await generateProposes(next, cards, [], 0.5, 13000, []);
        await meta().setJSON("proposesRunNight", { t: Date.now(), date: next, before: nightBefore, after: n }).catch(() => {});
        await announce(next, nightBefore, n);
      }
      // Paris joueurs de la nuit (stats du jour US = date de Paris d'aujourd'hui), sur les seuls chiffres
      const np = await addPlayerBets(next, date).catch((e) => { console.log("paris joueurs : erreur", String(e).slice(0, 200)); return 0; });
      const night = (await getProposes(next)).list.filter(activeBet);
      console.log("proposes-cron nuit", next, JSON.stringify({ equipes: night.filter((p) => p.legs[0].fam !== "player").length, joueurs: night.filter((p) => p.legs[0].fam === "player").length, nouveaux_joueurs: np, paris: night.map((p) => p.legs.map((l) => l.market).join(" + ")) }));
      if (np) await announce(next, 0, np);
    }
  }

  if (before >= MAX_PUB) return;
  const table = goatEnabled() || odds?.events?.length ? await standings().catch(() => null) : null;
  const cards = table || goatEnabled() ? await nbaCards(date, odds, table) : [];
  let atpRows = [], players = [];
  try { const t = await combined("atp"); if (t?.today) { atpRows = t.today || []; players = t.players || []; } } catch {}
  try { await attachPapi(atpRows, 9000); } catch {} // toutes les cotes tennis (OddsPapi), si la clé est réglée
  const n = await generateProposes(date, cards, atpRows, 0.5, Math.max(6000, 24000 - (Date.now() - t0)), players);
  await meta().setJSON("proposesRun", { t: Date.now(), before, after: n }).catch(() => {});
  await announce(date, before, n);
};

export const config = { schedule: "*/10 * * * *" };
