import { runSync } from "../lib/sync.mjs";

/** Synchronisation automatique toutes les heures, même sans visiteur. */
export default async () => {
  await runSync({ maxCalls: 30, budgetMs: 15000 });
};

export const config = { schedule: "20 * * * *" }; // une fois par heure (le direct a son propre rafraîchissement)
