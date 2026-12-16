/* Paiement par Stripe, sans SDK ni clé secrète : un lien de paiement Stripe (Payment Link) encaisse,
   et Stripe prévient le site par webhook. Le site crée alors le code d'accès de l'abonné et le prolonge
   à chaque mois payé, ou le coupe quand l'abonnement se termine.

   Variables Netlify :
   - STRIPE_PAYMENT_LINK   lien https://buy.stripe.com/... affiché sur le bouton « S'abonner »
   - STRIPE_WEBHOOK_SECRET clé whsec_... du webhook (sans elle, aucun paiement n'est pris en compte)
   - STRIPE_PORTAL_URL     lien https://billing.stripe.com/p/login/... où l'abonné gère et résilie son abonnement
   - STRIPE_PAIEMENT_UNIQUE=1 si le lien de paiement est un achat unique (pas un abonnement) : pas de renouvellement,
                           l'accès Premium repasse tout seul en gratuit à la fin de la période
   - STRIPE_DUREE_JOURS    durée d'accès d'un achat unique, en jours (1 à 400, défaut 30 ; 92 = 3 mois) */
import crypto from "node:crypto";
import { accounts, accountKey, normalizeEmail } from "./accounts.mjs";

const DAY = 864e5;
const TOLERANCE_S = 300; // Stripe recommande de refuser un événement signé il y a plus de 5 minutes
export const GRACE_DAYS = 2; // marge après la date de renouvellement, le temps que Stripe encaisse
export const FIRST_DAYS = 33; // premier mois : couvre un mois de 31 jours + la marge, prolongé au premier renouvellement
export const ONE_TIME_DAYS = 30;

const okUrl = (v, prefix) => { const s = String(v || "").trim(); return s.startsWith(prefix) && s.length < 300 ? s : ""; };
export const paymentLink = () => okUrl(process.env.STRIPE_PAYMENT_LINK, "https://buy.stripe.com/");
export const portalUrl = () => okUrl(process.env.STRIPE_PORTAL_URL, "https://billing.stripe.com/");
export const isSubscription = () => process.env.STRIPE_PAIEMENT_UNIQUE !== "1";
/** Durée d'un achat unique (jours), réglable par STRIPE_DUREE_JOURS. */
export const oneTimeDays = () => {
  const n = Number(String(process.env.STRIPE_DUREE_JOURS || "").trim());
  return Number.isInteger(n) && n >= 1 && n <= 400 ? n : ONE_TIME_DAYS;
};

/** Vérifie la signature Stripe (en-tête Stripe-Signature : t=...,v1=...). Renvoie l'événement, ou null. */
export function verifyEvent(payload, header, secret, now = Date.now()) {
  if (!secret || !header) return null;
  const t = (header.match(/(?:^|,)t=(\d+)/) || [])[1];
  const sigs = [...header.matchAll(/(?:^|,)v1=([a-f0-9]{64})/g)].map((m) => m[1]);
  if (!t || !sigs.length || Math.abs(now / 1000 - Number(t)) > TOLERANCE_S) return null;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  const ok = sigs.some((s) => crypto.timingSafeEqual(Buffer.from(s, "hex"), Buffer.from(expected, "hex")));
  if (!ok) return null;
  try { return JSON.parse(payload); } catch { return null; }
}

/** Signature au format Stripe (utilisée par les tests). */
export const signPayload = (payload, secret, t = Math.floor(Date.now() / 1000)) =>
  `t=${t},v1=${crypto.createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;

/* Identifiant d'abonnement d'une facture : ancien format (invoice.subscription)
   ou format des versions d'API récentes (invoice.parent.subscription_details.subscription). */
const invoiceSub = (inv) => inv.subscription?.id || inv.subscription || inv.parent?.subscription_details?.subscription || null;
const idOf = (v) => (v && typeof v === "object" ? v.id : v) || null;

/**
 * Applique un événement Stripe. `codes` et `pay` sont deux magasins (get(key, {type:"json"}), setJSON(key, v)) :
 * codes = les codes d'accès du site, pay = le lien paiement ↔ code. `makeCode` fabrique un code libre.
 * Renvoie une courte description de ce qui a été fait (journal).
 */
export async function applyEvent(ev, { codes, pay, makeCode, now = Date.now() }) {
  const o = ev?.data?.object || {};

  if (ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") {
    if (!["paid", "no_payment_required"].includes(o.payment_status)) return "paiement pas encore encaissé";
    const done = await pay.get("cs:" + o.id, { type: "json" });
    if (done?.code) return "déjà traité"; // Stripe renvoie parfois le même événement
    const sub = o.mode === "subscription" ? idOf(o.subscription) : null;
    const email = String(o.customer_details?.email || o.customer_email || "").slice(0, 120);
    const accountStore = accounts();
    const account = email && await accountStore.get(accountKey(normalizeEmail(email)), { type: "json" });
    const code = await makeCode();
    // Achat unique : les jours s'ajoutent à un accès encore valable (repayer avant la fin ne fait rien perdre).
    const left = account?.premium && account.expires > now ? account.expires : now;
    const rec = {
      code,
      label: (email || "abonné Stripe").slice(0, 60),
      source: "stripe",
      email,
      ...(sub ? { sub } : {}),
      customer: idOf(o.customer),
      createdAt: now,
      expires: sub ? now + FIRST_DAYS * DAY : left + oneTimeDays() * DAY,
      revoked: false,
      logins: 0,
    };
    await codes.setJSON(code, rec);
    await pay.setJSON("cs:" + o.id, { code, t: now });
    if (sub) await pay.setJSON("sub:" + sub, { code });
    if (account) await accountStore.setJSON(accountKey(account.email), { ...account, premium: true, expires: rec.expires, sub: sub || account.sub || null, updatedAt: now });
    return `code ${code} créé`;
  }

  if (ev.type === "invoice.paid") {
    const sub = idOf(invoiceSub(o));
    const link = sub && (await pay.get("sub:" + sub, { type: "json" }));
    if (!link) return "abonnement inconnu (premier paiement : le code vient du paiement)";
    const rec = await codes.get(link.code, { type: "json" });
    if (!rec) return "code introuvable";
    const end = Math.max(0, ...((o.lines?.data || []).map((l) => Number(l.period?.end) || 0))) * 1000;
    if (!end) return "facture sans période";
    const expires = Math.max(rec.expires || 0, end + GRACE_DAYS * DAY);
    await codes.setJSON(link.code, { ...rec, expires }); // un code révoqué à la main reste révoqué
    if (rec.email) {
      const key = accountKey(normalizeEmail(rec.email));
      const account = await accounts().get(key, { type: "json" });
      if (account) await accounts().setJSON(key, { ...account, premium: true, expires, updatedAt: now });
    }
    return `code ${link.code} prolongé`;
  }

  if (ev.type === "customer.subscription.deleted") {
    const link = await pay.get("sub:" + o.id, { type: "json" });
    if (!link) return "abonnement inconnu";
    const rec = await codes.get(link.code, { type: "json" });
    if (!rec) return "code introuvable";
    await codes.setJSON(link.code, { ...rec, expires: Math.min(rec.expires || now, now), ended: now });
    if (rec.email) {
      const key = accountKey(normalizeEmail(rec.email));
      const account = await accounts().get(key, { type: "json" });
      if (account) await accounts().setJSON(key, { ...account, premium: false, expires: now, updatedAt: now });
    }
    return `code ${link.code} arrêté (abonnement terminé)`;
  }

  return "ignoré";
}
