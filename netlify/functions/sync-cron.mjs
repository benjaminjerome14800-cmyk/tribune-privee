import { runSync } from "../lib/sync.mjs";

/** Synchronisation automatique toutes les 15 minutes, même sans visiteur. */
export default async () => {
  await runSync({ maxCalls: 40, budgetMs: 22000 });
};

export const config = { schedule: "*/15 * * * *" };
