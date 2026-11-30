import { runAudit } from "../lib/audit-run.mjs";

/* Refait l'analyse des paris proposés chaque lundi à 7 h (UTC). Une seule exécution par semaine. */
export default async () => { await runAudit(); };

export const config = { schedule: "0 7 * * 1" };
