import { json, guard } from "../lib/core.mjs";
import { runAudit, lastAudit } from "../lib/audit-run.mjs";
import { asText } from "../lib/audit.mjs";

/* Analyse des paris proposés, réservée aux admins (lecture seule).
   GET /api/audit : dernier rapport ; GET /api/audit?refresh=1 : refait l'analyse maintenant ; &format=texte : rapport lisible. */
export default async (req) => {
  const { error } = await guard(req, "admin");
  if (error) return error;
  try {
    const u = new URL(req.url);
    const r = (u.searchParams.get("refresh") !== "1" && (await lastAudit())) || (await runAudit());
    if (u.searchParams.get("format") === "texte") return new Response(asText(r), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    return json(r);
  } catch (e) {
    return json({ error: e.message || "Analyse impossible" }, 502);
  }
};

export const config = { path: "/api/audit" };
