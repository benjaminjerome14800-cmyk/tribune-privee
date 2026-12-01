import { getStore } from "@netlify/blobs";
import { json, guard, readBody, listAll, normCode, clip, makeCode } from "../lib/core.mjs";

/** Gestion des codes VIP, réservée aux admins. */
export default async (req) => {
  const { error } = await guard(req, "admin");
  if (error) return error;
  const store = getStore("codes");

  if (req.method === "GET") {
    const week = Date.now() - 7 * 864e5;
    const codes = (await listAll("codes")).map(({ sid, switches, ...c }) => {
      const n = (switches || []).filter((t) => t > week).length;
      return { ...c, switches: n, shared: n > 3, active: !c.revoked && (!c.expires || c.expires > Date.now()) };
    });
    codes.sort((a, b) => b.createdAt - a.createdAt);
    return json({ codes });
  }

  if (req.method === "POST") {
    const b = await readBody(req);
    const days = Math.min(Math.max(Number(b.days) || 30, 1), 366);
    const admin = b.role === "admin"; // code admin personnel (associé) : sans date d'expiration, révocable
    if (admin && !clip(b.label, 60)) return json({ error: "Indique le nom de l'admin." }, 400);
    const mk = () => (admin ? "AD" + makeCode().slice(2) : makeCode());
    let code = mk();
    while (await store.get(code)) code = mk();
    const rec = {
      code,
      ...(admin ? { role: "admin" } : {}),
      label: clip(b.label, 60), // pseudo Telegram de l'abonné (ou nom de l'admin), pour savoir à qui il a été envoyé
      createdAt: Date.now(),
      expires: admin ? null : Date.now() + days * 864e5,
      revoked: false,
      logins: 0,
    };
    await store.setJSON(code, rec);
    return json({ code: rec }, 201);
  }

  if (req.method === "DELETE") {
    const code = normCode(new URL(req.url).searchParams.get("code"));
    const rec = await store.get(code, { type: "json" });
    if (!rec) return json({ error: "Code introuvable" }, 404);
    await store.setJSON(code, { ...rec, revoked: true, sid: null });
    return json({ ok: true });
  }

  return json({ error: "Méthode non autorisée" }, 405);
};

export const config = { path: "/api/codes" };
