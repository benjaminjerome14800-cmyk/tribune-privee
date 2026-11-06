import { runSync } from "../lib/sync.mjs";
import { ensureTheme } from "../lib/theme.mjs";

/** Synchronisation automatique toutes les 15 minutes, même sans visiteur. */
export default async () => {
  await runSync({ maxCalls: 40, budgetMs: 22000 });
  // Couleurs du site : favori de la Ligue des champions, recalculé une fois par jour
  try { await ensureTheme(); } catch {}
};

export const config = { schedule: "*/15 * * * *" };
