import { json, guard, readBody } from "../lib/core.mjs";
import { vapidKeys, addSub, removeSub } from "../lib/push.mjs";

/* Abonnement aux notifications (membres et admin). GET : clé publique du site ; POST : abonner cet appareil ; DELETE : désabonner. */
export default async (req) => {
  const { user, error } = await guard(req, "vip");
  if (error) return error;
  if (req.method === "GET") return json({ key: (await vapidKeys()).pub });
  const b = await readBody(req);
  if (req.method === "DELETE") { await removeSub(b?.endpoint, user.code || user.role, user.role === "admin"); return json({ ok: true }); }
  if (req.method === "POST") {
    try { await addSub(b?.sub, user.code || user.role, user.role); } catch (e) { return json({ error: e.message }, 400); }
    return json({ ok: true });
  }
  return json({ error: "Méthode non prise en charge" }, 405);
};

export const config = { path: "/api/push" };
