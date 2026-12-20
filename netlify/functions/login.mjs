import { getStore } from "@netlify/blobs";
import { json, readBody, normCode, sessionCookie, ADMIN_DAYS, isAdminAccount, adminEligible, clearCookie, newId, siteCode, codeTag, clientIp, deviceSwitches } from "../lib/core.mjs";
import { accounts, accountKey, normalizeEmail, validEmail, hashPassword, verifyPassword } from "../lib/accounts.mjs";
import crypto from "node:crypto";

/* Limite d'essais : 10 codes faux par IP sur 15 minutes, puis blocage jusqu'à la fin de la fenêtre. */
const MAX_FAILS = 10;
const WINDOW_MS = 15 * 60e3;
const failKey = (ip) => "fail:" + ip.replace(/[^a-zA-Z0-9:._-]/g, "_").slice(0, 80);
async function failures(store, ip) {
  const rec = await store.get(failKey(ip), { type: "json" }).catch(() => null);
  return rec && rec.t + WINDOW_MS > Date.now() ? rec : { t: Date.now(), n: 0 };
}
/** Compteur générique : renvoie true si la limite est déjà atteinte, sinon compte cette demande. */
async function overLimit(store, key, max, windowMs) {
  const rec = await store.get(key, { type: "json" }).catch(() => null);
  const cur = rec && rec.t + windowMs > Date.now() ? rec : { t: Date.now(), n: 0 };
  if (cur.n >= max) return true;
  await store.setJSON(key, { t: cur.t, n: cur.n + 1 }).catch(() => {});
  return false;
}
const ipKey = (prefix, ip) => prefix + ip.replace(/[^a-zA-Z0-9:._-]/g, "_").slice(0, 80);
const TOO_MANY = () => json({ error: "Trop de demandes. Réessaie dans un moment." }, 429);

/** Lien de confirmation d'adresse, envoyé avant d'ouvrir les droits admin (au plus un toutes les 5 minutes). */
async function sendVerify(store, email, origin) {
  const key = accountKey(email);
  const last = await store.get("verify-sent:" + key, { type: "json" }).catch(() => null);
  if (last && last.t + 5 * 60e3 > Date.now()) return true;
  if (!process.env.RESEND_API_KEY) return false;
  const token = crypto.randomBytes(24).toString("hex");
  await store.setJSON("verify:" + token, { email, expires: Date.now() + 24 * 3600e3 });
  await store.setJSON("verify-sent:" + key, { t: Date.now() });
  const link = `${origin}/?verify=${token}`;
  const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ from: process.env.FROM_EMAIL || "Jeu Décisif <onboarding@resend.dev>", to: [email], subject: "Confirme ton adresse pour l'accès admin", html: `<p>Confirme ton adresse pour activer ton accès admin Jeu Décisif :</p><p><a href="${link}">${link}</a></p><p>Ce lien expire dans 24 heures. Si tu n'es pas à l'origine de cette demande, ignore cet e-mail.</p>` }) }).catch(() => ({ ok: false }));
  if (!res.ok) console.error("Resend a refusé l'e-mail de confirmation", res.status);
  return !!res.ok;
}
const VERIFY_MSG = "Accès admin en attente : clique sur le lien de confirmation envoyé à ton adresse e-mail.";

export default async (req) => {
  if (req.method === "DELETE") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  if ((process.env.SESSION_SECRET || "").length < 32) return json({ error: "Connexion indisponible : configuration du site incomplète." }, 503);

  const body = await readBody(req);
  const limits = getStore("login-limits");
  const ip = clientIp(req);
  if (body.action === "reset-request") {
    if (!process.env.RESEND_API_KEY) return json({ error: "L'envoi d'e-mails n'est pas encore activé. Écris-nous à jeudecisif.contact@gmail.com pour recevoir un lien de réinitialisation." }, 503);
    const email = normalizeEmail(body.email);
    if (!validEmail(email)) return json({ ok: true });
    // Au plus 5 demandes par heure et par IP, et un e-mail toutes les 5 minutes par adresse (pas d'avalanche d'e-mails).
    if (await overLimit(limits, ipKey("reset-ip:", ip), 5, 3600e3)) return TOO_MANY();
    if (await overLimit(limits, "reset-mail:" + accountKey(email), 1, 5 * 60e3)) return json({ ok: true });
    const store = accounts(), existing = await store.get(accountKey(email), { type: "json" });
    if (existing) {
      const token = crypto.randomBytes(24).toString("hex");
      await store.setJSON("reset:" + token, { email, expires: Date.now() + 30 * 60e3 });
      const base = new URL(req.url).origin;
      const link = `${base}/?reset=${token}`;
      // Envoi par Resend : en cas de refus (adresse d'envoi non vérifiée, clé invalide…), l'erreur est notée dans les logs Netlify et affichée.
      const res = await fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ from: process.env.FROM_EMAIL || "Jeu Décisif <onboarding@resend.dev>", to: [email], subject: "Réinitialiser ton mot de passe", html: `<p>Réinitialise ton mot de passe Jeu Décisif :</p><p><a href="${link}">${link}</a></p><p>Ce lien expire dans 30 minutes.</p>` }) }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
      if (!res.ok) {
        console.error("Resend a refusé l'envoi", res.status, (await res.text().catch(() => "")).slice(0, 300));
        return json({ error: "L'e-mail n'a pas pu être envoyé. Écris-nous à jeudecisif.contact@gmail.com pour recevoir un lien." }, 502);
      }
    }
    return json({ ok: true });
  }
  if (body.action === "reset-password") {
    const token = String(body.token || ""), password = String(body.password || "");
    if (password.length < 8) return json({ error: "Mot de passe trop court." }, 400);
    const store = accounts(), rec = await store.get("reset:" + token, { type: "json" });
    if (!rec || rec.expires < Date.now()) return json({ error: "Lien invalide ou expiré." }, 400);
    const key = accountKey(rec.email), account = await store.get(key, { type: "json" });
    if (!account) return json({ error: "Compte introuvable." }, 400);
    // pwAt change : toutes les sessions ouvertes avant le nouveau mot de passe sont déconnectées.
    await store.setJSON(key, { ...account, ...hashPassword(password), pwAt: Date.now(), emailVerified: true, updatedAt: Date.now() }); await store.delete("reset:" + token); // le lien a été ouvert depuis la boîte mail : adresse confirmée
    return json({ ok: true });
  }
  if (body.action === "verify-email") {
    const token = String(body.token || ""), store = accounts();
    const rec = /^[a-f0-9]{48}$/.test(token) ? await store.get("verify:" + token, { type: "json" }) : null;
    if (!rec || rec.expires < Date.now()) return json({ error: "Lien de confirmation invalide ou expiré. Reconnecte-toi pour en recevoir un nouveau." }, 400);
    const key = accountKey(rec.email), account = await store.get(key, { type: "json" });
    if (!account) return json({ error: "Compte introuvable." }, 400);
    await store.setJSON(key, { ...account, emailVerified: true, updatedAt: Date.now() }); await store.delete("verify:" + token);
    return json({ ok: true, admin: adminEligible(account) });
  }
  const { code } = body;
  const f = await failures(limits, ip);
  const failLogin = async (msg) => {
    if (f.n >= MAX_FAILS) return json({ error: "Trop d'essais. Réessaie dans 15 minutes." }, 429);
    await limits.setJSON(failKey(ip), { t: f.t, n: f.n + 1 }).catch(() => {});
    return json({ error: msg }, 401);
  };
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  if (!body.code && (email || password)) {
    if (!validEmail(email) || password.length < 8) return failLogin("E-mail ou mot de passe invalide.");
    const store = accounts();
    const key = accountKey(email);
    const existing = await store.get(key, { type: "json" });
    if (body.action === "register") {
      if (await overLimit(limits, ipKey("register:", ip), 5, 3600e3)) return TOO_MANY(); // 5 comptes par heure et par IP
      if (existing) return json({ error: "Un compte existe déjà avec cet e-mail. Connecte-toi." }, 409);
      const pw = hashPassword(password);
      const invited = await store.get("admin-invite:" + key, { type: "json" }); // accès admin donné avant la création du compte
      // Jamais de droits admin à l'inscription : ils s'ouvrent quand le propriétaire de l'adresse clique sur le lien reçu.
      const acc = { email, ...pw, role: "member", adminInvited: !!invited, premium: false, createdAt: Date.now(), updatedAt: Date.now() };
      await store.setJSON(key, acc);
      if (invited) await store.delete("admin-invite:" + key);
      const pending = adminEligible(acc) ? (await sendVerify(store, email, new URL(req.url).origin), VERIFY_MSG) : undefined;
      return json({ ok: true, role: "member", registered: true, notice: pending }, 200, { "set-cookie": sessionCookie({ role: "member", email, pwAt: acc.pwAt || 0 }) });
    }
    // Limite vérifiée AVANT le mot de passe : après 10 échecs (par IP ou sur ce compte), même le bon mot de passe est refusé 15 minutes.
    const acctFail = "fail-acct:" + key;
    const fa = await limits.get(acctFail, { type: "json" }).catch(() => null);
    const faCur = fa && fa.t + WINDOW_MS > Date.now() ? fa : { t: Date.now(), n: 0 };
    if (f.n >= MAX_FAILS || faCur.n >= MAX_FAILS) return json({ error: "Trop d'essais. Réessaie dans 15 minutes." }, 429);
    if (!existing || !verifyPassword(password, existing)) {
      await limits.setJSON(acctFail, { t: faCur.t, n: faCur.n + 1 }).catch(() => {});
      return failLogin("E-mail ou mot de passe incorrect.");
    }
    // Accès Premium expiré : connexion acceptée en membre gratuit (contenu gratuit + offre pour repayer).
    const premium = !!existing.premium && !(existing.expires && existing.expires < Date.now());
    const role = isAdminAccount(existing) ? "admin" : premium ? "vip" : "member";
    await store.setJSON(key, { ...existing, lastLogin: Date.now() });
    const notice = role !== "admin" && adminEligible(existing) ? (await sendVerify(store, email, new URL(req.url).origin), VERIFY_MSG) : undefined;
    return json({ ok: true, role, notice }, 200, { "set-cookie": sessionCookie({ role, email, pwAt: existing.pwAt || 0 }, role === "admin" ? { days: ADMIN_DAYS } : {}) });
  }
  const c = normCode(code);
  if (!c) return json({ error: "Entre ton e-mail et ton mot de passe." }, 400);

  if (f.n >= MAX_FAILS) return json({ error: "Trop d'essais. Réessaie dans 15 minutes." }, 429);
  const fail = async (msg) => {
    await limits.setJSON(failKey(ip), { t: f.t, n: f.n + 1 }).catch(() => {});
    return json({ error: msg }, 401);
  };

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

  if (rec.role === "admin") return fail("Les codes admin ne sont plus acceptés : connecte-toi avec ton e-mail et ton mot de passe.");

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
