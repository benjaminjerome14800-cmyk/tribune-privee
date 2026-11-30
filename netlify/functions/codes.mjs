import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { json, guard, readBody, listAll, normCode, clip } from "../lib/core.mjs";

// Lettres et chiffres sans ambiguïté (pas de O/0, I/1)
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function makeCode() {
  const bytes = crypto.randomBytes(8);
  const chars = [...bytes].map((b) => ALPHA[b % ALPHA.length]).join("");
  return `TP-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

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
