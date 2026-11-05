import { runSync } from "../lib/sync.mjs";

/** Synchronisation automatique toutes les 20 minutes, même sans visiteur. */
export default async () => {
  await runSync({ maxCalls: 4, budgetMs: 20000 });
};

export const config = { schedule: "*/20 * * * *" };
