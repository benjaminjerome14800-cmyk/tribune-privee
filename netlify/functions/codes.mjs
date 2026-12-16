import { getStore } from "@netlify/blobs";
import { json, guard, readBody, listAll, normCode, clip, makeCode } from "../lib/core.mjs";
import { accounts, accountKey, normalizeEmail, validEmail } from "../lib/accounts.mjs";
import crypto from "node:crypto";

const sendMail = (to, subject, html) => process.env.RESEND_API_KEY ? fetch("https://api.resend.com/emails", { method: "POST", headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ from: process.env.FROM_EMAIL || "Jeu Décisif <onboarding@resend.dev>", to: [to], subject, html }) }).then((r) => r.ok).catch(() => false) : Promise.resolve(false);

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
    // Lien de réinitialisation du mot de passe, à envoyer soi-même si l'envoi d'e-mails n'est pas branché
    if (b.action === "reset-link") {
      const email = normalizeEmail(b.email);
      if (!validEmail(email) || !(await accounts().get(accountKey(email)))) return json({ error: "Aucun compte avec cet e-mail." }, 404);
      const token = crypto.randomBytes(24).toString("hex");
      await accounts().setJSON("reset:" + token, { email, expires: Date.now() + 24 * 3600e3 });
      return json({ link: `${new URL(req.url).origin}/?reset=${token}` });
    }
    const days = Math.min(Math.max(Number(b.days) || 30, 1), 366);
    const admin = b.role === "admin"; // code admin personnel (associé) : sans date d'expiration, révocable
    const email = normalizeEmail(b.email);
    if (admin && !validEmail(email)) return json({ error: "Indique l'e-mail de l'admin." }, 400);
    const mk = () => (admin ? "AD" + makeCode().slice(2) : makeCode());
    let code = mk();
    while (await store.get(code)) code = mk();
    const rec = {
      code,
      ...(admin ? { role: "admin" } : {}),
      label: clip(b.label, 60) || (admin ? email : ""), // pseudo Telegram de l'abonné (ou nom de l'admin), pour savoir à qui il a été envoyé
      ...(admin ? { email } : {}),
      createdAt: Date.now(),
      expires: admin ? null : Date.now() + days * 864e5,
      revoked: false,
      logins: 0,
    };
    await store.setJSON(code, rec);
    let mailed = false;
    if (admin) {
      // Si cet e-mail a déjà un compte, il devient admin aussi avec son mot de passe
      const acc = await accounts().get(accountKey(email), { type: "json" });
      if (acc) await accounts().setJSON(accountKey(email), { ...acc, role: "admin", updatedAt: Date.now() });
      mailed = await sendMail(email, "Ton accès admin Jeu Décisif", `<p>Ton code admin Jeu Décisif : <b>${code}</b></p><p>Sur le site, clique sur « Connexion », puis « Se connecter avec un code », et entre ton e-mail et ce code. L'accès reste ouvert sur cet appareil.</p>`);
    }
    return json({ code: rec, mailed }, 201);
  }

  if (req.method === "DELETE") {
    const code = normCode(new URL(req.url).searchParams.get("code"));
    const rec = await store.get(code, { type: "json" });
    if (!rec) return json({ error: "Code introuvable" }, 404);
    await store.setJSON(code, { ...rec, revoked: true, sid: null });
    if (rec.role === "admin" && rec.email) { const acc = await accounts().get(accountKey(rec.email), { type: "json" }); if (acc?.role === "admin") await accounts().setJSON(accountKey(rec.email), { ...acc, role: "member", updatedAt: Date.now() }); }
    return json({ ok: true });
  }

  return json({ error: "Méthode non autorisée" }, 405);
};

export const config = { path: "/api/codes" };
