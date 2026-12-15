import { activeBet, refreshProposesSummary } from "./proposes.mjs";
import { getStore } from "@netlify/blobs";
import { statsStart } from "./core.mjs";
import { audit } from "./audit.mjs";

/** Lit tous les paris proposés (lecture seule), lance l'analyse et garde le dernier rapport. */
export async function runAudit() {
  const src = getStore("proposes");
  const { blobs } = await src.list();
  const days = [];
  for (const { key } of blobs) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const d = await src.get(key, { type: "json" });
    if (d) days.push({ ...d, list: (d.list || []).filter(activeBet), date: d.date || key });
  }
  const report = audit(days, statsStart());
  await refreshProposesSummary();
  await getStore("audit").setJSON("last", report);
  return report;
}
export const lastAudit = async () => (await getStore("audit").get("last", { type: "json" })) || null;
