import { json, guard } from "../lib/core.mjs";
import { runAudit, lastAudit } from "../lib/audit-run.mjs";

/* Analyse des paris proposés, réservée aux admins (lecture seule).
   GET /api/audit : dernier rapport ; GET /api/audit?refresh=1 : refait l'analyse maintenant. */
export default async (req) => {
  const { error } = await guard(req, "admin");
  if (error) return error;
  try {
    const refresh = new URL(req.url).searchParams.get("refresh") === "1";
    return json((!refresh && (await lastAudit())) || (await runAudit()));
  } catch (e) {
    return json({ error: e.message || "Analyse impossible" }, 502);
  }
};

export const config = { path: "/api/audit" };
