import { runSync } from "../lib/sync.mjs";

/** Synchronisation automatique toutes les 30 minutes, même sans visiteur. */
export default async () => {
  await runSync({ maxCalls: 30, budgetMs: 15000 });
};

export const config = { schedule: "*/30 * * * *" };
