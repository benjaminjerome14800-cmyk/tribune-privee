import { json, guard } from "../lib/core.mjs";
import { runAudit, lastAudit } from "../lib/audit-run.mjs";
import { asText, searchText } from "../lib/audit.mjs";

/* Analyse des paris proposés, réservée aux admins (lecture seule).
   GET /api/audit : dernier rapport ; GET /api/audit?refresh=1 : refait l'analyse maintenant ; &format=texte : rapport lisible ; &format=methodes : banc d'essai des méthodes seul. */
export default async (req) => {
  const { error } = await guard(req, "admin");
  if (error) return error;
  try {
    const u = new URL(req.url);
    const r = (u.searchParams.get("refresh") !== "1" && (await lastAudit())) || (await runAudit());
    const fmt = u.searchParams.get("format");
    if (fmt === "methodes" && r.methodes) return new Response(searchText(r.methodes).trim(), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    if (fmt === "texte") return new Response(asText(r), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    return json(r);
  } catch (e) {
    return json({ error: e.message || "Analyse impossible" }, 502);
  }
};

export const config = { path: "/api/audit" };
