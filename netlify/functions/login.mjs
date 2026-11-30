import { getStore } from "@netlify/blobs";
import { json, readBody, normCode, adminCodes, sessionCookie, clearCookie, newId, siteCode, codeTag, clientIp } from "../lib/core.mjs";

/* Limite d'essais : 10 codes faux par IP sur 15 minutes, puis blocage jusqu'à la fin de la fenêtre. */
const MAX_FAILS = 10;
const WINDOW_MS = 15 * 60e3;
const failKey = (ip) => "fail:" + ip.replace(/[^a-zA-Z0-9:._-]/g, "_").slice(0, 80);
async function failures(store, ip) {
  const rec = await store.get(failKey(ip), { type: "json" }).catch(() => null);
  return rec && rec.t + WINDOW_MS > Date.now() ? rec : { t: Date.now(), n: 0 };
}

export default async (req) => {
  if (req.method === "DELETE") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  if ((process.env.SESSION_SECRET || "").length < 32) return json({ error: "Connexion indisponible : configuration du site incomplète." }, 503);

  const { code } = await readBody(req);
  const c = normCode(code);
  if (!c) return json({ error: "Entre un code." }, 400);

  const limits = getStore("login-limits");
  const ip = clientIp(req);
  const f = await failures(limits, ip);
  if (f.n >= MAX_FAILS) return json({ error: "Trop d'essais. Réessaie dans 15 minutes." }, 429);
  const fail = async (msg) => {
    await limits.setJSON(failKey(ip), { t: f.t, n: f.n + 1 }).catch(() => {});
    return json({ error: msg }, 401);
  };

  const admins = adminCodes();
  const adminIndex = admins.indexOf(c);
  if (adminIndex !== -1) {
    return json({ ok: true, role: "admin" }, 200, {
      "set-cookie": sessionCookie({ role: "admin", code: `Admin ${adminIndex + 1}`, at: codeTag(c) }),
    });
  }

  // Code commun facultatif (SITE_CODE) : accès membre seulement, jamais admin.
  const sc = siteCode();
  if (sc && c === sc) {
    return json({ ok: true, role: "member" }, 200, {
      "set-cookie": sessionCookie({ role: "member", code: "Membre", at: codeTag(sc) }),
    });
  }

  const store = getStore("codes");
  const rec = await store.get(c, { type: "json" });
  if (!rec || rec.revoked) return fail("Code invalide.");
  if (rec.expires && rec.expires < Date.now()) return fail("Code expiré. Renouvelle ton accès.");

  // Code admin personnel (créé depuis la page Admin) : accès admin complet, utilisable sur plusieurs appareils.
  if (rec.role === "admin") {
    await store.setJSON(c, { ...rec, lastLogin: Date.now(), logins: (rec.logins || 0) + 1 });
    return json({ ok: true, role: "admin" }, 200, {
      "set-cookie": sessionCookie({ role: "admin", code: "Admin · " + (rec.label || "associé"), ac: c }),
    });
  }

  // Un code = un appareil : une nouvelle connexion déconnecte l'appareil précédent.
  // Les changements d'appareil sont comptés : au-delà de 3 en 7 jours, le code est signalé dans la page Admin.
  const sid = newId();
  const week = Date.now() - 7 * 864e5;
  const switches = [...(rec.switches || []).filter((t) => t > week), ...(rec.sid ? [Date.now()] : [])].slice(-20);
  await store.setJSON(c, { ...rec, sid, switches, shared: switches.length > 3, lastLogin: Date.now(), logins: (rec.logins || 0) + 1 });
  return json({ ok: true, role: "vip" }, 200, {
    "set-cookie": sessionCookie({ role: "vip", code: c, sid }),
  });
};

export const config = { path: "/api/login" };
