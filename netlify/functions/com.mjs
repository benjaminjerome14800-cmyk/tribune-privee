import { json, guard, readBody } from "../lib/core.mjs";
import { comStatus, runCom, checkAccounts } from "../lib/com.mjs";

/* Agent communication (admin) : GET = tableau de bord ; POST {action:"run", kind:"matin"|"soir"|"semaine", publish} ou {action:"check"}. */
export default async (req) => {
  const { error } = await guard(req, "admin");
  if (error) return error;
  if (req.method === "GET") return json(await comStatus());
  const b = (await readBody(req)) || {};
  try {
    if (b.action === "check") return json(await checkAccounts());
    if (b.action === "run" && ["matin", "soir", "semaine"].includes(b.kind)) return json(await runCom(b.kind, { publish: b.publish !== false }));
  } catch (e) { return json({ error: String(e.message || e) }, 500); }
  return json({ error: "Action inconnue" }, 400);
};

export const config = { path: "/api/com" };
