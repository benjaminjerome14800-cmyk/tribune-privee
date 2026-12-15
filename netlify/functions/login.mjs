import { getStore } from "@netlify/blobs";
import { json, readBody, normCode, adminCodes, sessionCookie, clearCookie, newId, siteCode, codeTag, clientIp, deviceSwitches } from "../lib/core.mjs";
import { accounts, accountKey, normalizeEmail, validEmail, hashPassword, verifyPassword } from "../lib/accounts.mjs";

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

  const body = await readBody(req);
  const { code } = body;
  const limits = getStore("login-limits");
  const ip = clientIp(req);
  const f = await failures(limits, ip);
  const failLogin = async (msg) => {
    if (f.n >= MAX_FAILS) return json({ error: "Trop d'essais. Réessaie dans 15 minutes." }, 429);
    await limits.setJSON(failKey(ip), { t: f.t, n: f.n + 1 }).catch(() => {});
    return json({ error: msg }, 401);
  };
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  if (email || password) {
    if (!validEmail(email) || password.length < 8) return failLogin("E-mail ou mot de passe invalide.");
    const store = accounts();
    const key = accountKey(email);
    const existing = await store.get(key, { type: "json" });
    if (body.action === "register") {
      if (existing) return json({ error: "Un compte existe déjà avec cet e-mail. Connecte-toi." }, 409);
      const pw = hashPassword(password);
      await store.setJSON(key, { email, ...pw, role: "member", premium: false, createdAt: Date.now(), updatedAt: Date.now() });
      return json({ ok: true, role: "member", registered: true });
    }
    if (!existing || !verifyPassword(password, existing)) return failLogin("E-mail ou mot de passe incorrect.");
    if (existing.premium && existing.expires && existing.expires < Date.now()) return json({ error: "Ton accès Premium a expiré." }, 403);
    const role = existing.role === "admin" ? "admin" : existing.premium ? "vip" : "member";
    await store.setJSON(key, { ...existing, lastLogin: Date.now() });
    return json({ ok: true, role }, 200, { "set-cookie": sessionCookie({ role, email }) });
  }
  const c = normCode(code);
  if (!c) return json({ error: "Entre ton e-mail et ton mot de passe." }, 400);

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
  // L'appareil est reconnu par un identifiant persistant (cookie d'un an, distinct de la session qui s'efface
  // à la fermeture du navigateur) : revenir sur le même téléphone ne compte pas comme un changement.
  // Au-delà de 3 changements d'appareil réels en 7 jours, le code est signalé « partage ? » dans la page Admin.
  const known = (req.headers.get("cookie") || "").match(/(?:^|;\s*)tp_dev=([a-f0-9]{16})(?:;|$)/);
  const dev = known ? known[1] : newId();
  const sid = newId();
  const switches = deviceSwitches(rec, dev);
  await store.setJSON(c, { ...rec, sid, dev, switches, shared: switches.length > 3, lastLogin: Date.now(), logins: (rec.logins || 0) + 1 });
  const headers = new Headers({ "content-type": "application/json", "cache-control": "no-store" });
  headers.append("set-cookie", sessionCookie({ role: "vip", code: c, sid }));
  headers.append("set-cookie", `tp_dev=${dev}; Path=/api/login; HttpOnly; Secure; SameSite=Strict; Max-Age=31536000`);
  return new Response(JSON.stringify({ ok: true, role: "vip" }), { status: 200, headers });
};

export const config = { path: "/api/login" };
