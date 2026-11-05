import { json } from "../lib/core.mjs";
import { meta } from "../lib/football.mjs";
import { runSync } from "../lib/sync.mjs";

/** Fait avancer la synchronisation quand quelqu'un visite le site (au plus une fois toutes les 4 minutes). */
export default async (req) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  const last = await meta().get("lastSync", { type: "json" });
  if (last && last.at + 4 * 60e3 > Date.now()) return json({ skipped: "recent" });
  const out = await runSync({ maxCalls: 3, budgetMs: 7000 });
  return json(out);
};

export const config = { path: "/api/sync" };
