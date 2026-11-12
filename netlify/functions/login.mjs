import { getStore } from "@netlify/blobs";
import { json, readBody, normCode, adminCodes, sessionCookie, clearCookie, newId, siteCode } from "../lib/core.mjs";

export default async (req) => {
  if (req.method === "DELETE") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);

  const { code } = await readBody(req);
  const c = normCode(code);
  // petit délai fixe pour ralentir les essais en rafale
  await new Promise((r) => setTimeout(r, 600));
  if (!c) return json({ error: "Entre un code." }, 400);

  const admins = adminCodes();
  const adminIndex = admins.indexOf(c);
  if (adminIndex !== -1) {
    const label = `Admin ${adminIndex + 1}`;
    return json({ ok: true, role: "admin" }, 200, {
      "set-cookie": sessionCookie({ role: "admin", code: label }),
    });
  }

  if (c === siteCode()) {
    // Sans code admin configuré dans Netlify, le code du site donne l'accès admin (gestion des paris et des codes VIP).
    if (!admins.length) return json({ ok: true, role: "admin" }, 200, { "set-cookie": sessionCookie({ role: "admin", code: "Admin" }) });
    return json({ ok: true, role: "member" }, 200, {
      "set-cookie": sessionCookie({ role: "member", code: "Membre", v: siteCode().length + ":" + siteCode().slice(-2) }),
    });
  }

  const store = getStore("codes");
  const rec = await store.get(c, { type: "json" });
  if (!rec || rec.revoked) return json({ error: "Code invalide." }, 401);
  if (rec.expires && rec.expires < Date.now()) return json({ error: "Code expiré. Renouvelle ton accès sur Telegram." }, 401);

  // Code admin personnel (créé depuis la page Admin) : accès admin complet, utilisable sur plusieurs appareils.
  if (rec.role === "admin") {
    await store.setJSON(c, { ...rec, lastLogin: Date.now(), logins: (rec.logins || 0) + 1 });
    return json({ ok: true, role: "admin" }, 200, {
      "set-cookie": sessionCookie({ role: "admin", code: "Admin · " + (rec.label || "associé"), ac: c }),
    });
  }

  // Un code = un appareil : une nouvelle connexion déconnecte l'appareil précédent.
  const sid = newId();
  await store.setJSON(c, { ...rec, sid, lastLogin: Date.now(), logins: (rec.logins || 0) + 1 });
  return json({ ok: true, role: "vip" }, 200, {
    "set-cookie": sessionCookie({ role: "vip", code: c, sid }),
  });
};

export const config = { path: "/api/login" };
