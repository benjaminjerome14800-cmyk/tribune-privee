import { getStore as getStoreCom0 } from "@netlify/blobs";
const getStoreCom = () => getStoreCom0("com");
import { json, guard, siteCode, adminCodes } from "../lib/core.mjs";
import { meta, parisDate } from "../lib/dates.mjs";
import { nbaDay } from "../lib/nba.mjs";
import { oddsQuota } from "../lib/tennis-odds.mjs";
import { loadSeason, progress } from "../lib/espn-tennis.mjs";

/* Diagnostic réservé aux admins : indique quelles clés sont configurées et si chaque source répond.
   Aucune valeur secrète n'est renvoyée. Réservé car chaque appel interroge des services payants ou limités. */
export const VERSION = "2026-12-15-nba";

export default async (req) => {
  const { error } = await guard(req, "admin");
  if (error) return error;
  const keys = {
    GROQ_API_KEY: !!process.env.GROQ_API_KEY,
    BALLDONTLIE_KEY: !!process.env.BALLDONTLIE_KEY,
    ODDS_API_KEY: !!(process.env.ODDS_API_KEY || "").trim(),
    ODDSPAPI_KEY: !!(process.env.ODDSPAPI_KEY || "").trim(),
    ANTHROPIC_API_KEY: !!(process.env.ANTHROPIC_API_KEY || "").trim(),
    SESSION_SECRET: (process.env.SESSION_SECRET || "").length >= 32,
    SITE_CODE_commun_actif: !!siteCode(),
    ADMIN_CODES: adminCodes().length,
  };
  const out = { version: VERSION, keys, sources: {} };
  out.sources.nba = await nbaDay(parisDate()).then(d => ({ source: d.source, matchs: d.games.length, message: d.message })).catch(() => null);
  if (process.env.GROQ_API_KEY) {
    try {
      const r = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY.trim()}` } });
      const j = await r.json().catch(() => ({}));
      out.sources.groq = r.ok ? { ok: true, modeles: (j.data || []).length } : { ok: false, erreur: j.error?.message || String(r.status) };
    } catch (e) { out.sources.groq = { ok: false, erreur: e.message }; }
  }
  try { const se = await loadSeason(); out.sources.tennisEspn = { chargement: progress(se), matchs_atp: Object.keys(se.atp || {}).length, matchs_wta: Object.keys(se.wta || {}).length, classement_atp: (se.ranks?.atp || []).length }; } catch (e) { out.sources.tennisEspn = { erreur: e.message }; }
  try { out.sources.theOddsApi = await oddsQuota(); } catch {}
  try { const { papiStatus } = await import("../lib/oddspapi.mjs"); out.sources.coteTennisOddsPapi = await papiStatus(); } catch {}
  try { const { aiSpend, aiBudget, dailyAllowance } = await import("../lib/ai.mjs"); const s = await aiSpend(); const a = await dailyAllowance(); out.sources.iaMois = { depense_usd: Math.round(s.usd * 1000) / 1000, appels: s.calls, budget_usd: aiBudget(), part_du_jour_usd: Math.round(a.cap * 1000) / 1000, depense_aujourdhui_usd: Math.round(a.today * 1000) / 1000 }; } catch {}
  try { out.sources.tennisIa = await meta().get("tennisAi", { type: "json" }); } catch {}
  try { const pr = await getStoreCom0("proposes").get(new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date()), { type: "json" }); out.sources.parisProposes = { publies: (pr?.list || []).filter((p) => p.legs).length, refuses_par_la_verification: (pr?.rejected || []).length, derniers_refus: (pr?.why || []).slice(0, 6), dernier_passage: await meta().get("proposesRun", { type: "json" }) }; } catch {}
  try { const c = getStoreCom(); const last = await c.get("last", { type: "json" }); const { blobs } = await c.list({ prefix: "kit:" }); out.sources.agentCom = { dernier_passage: last, kits: blobs.map((b) => b.key).sort().slice(-6) }; } catch {}
  return json(out);
};

export const config = { path: "/api/health" };
