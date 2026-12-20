/* Paiement par Stripe, sans SDK ni clé secrète : un lien de paiement Stripe (Payment Link) encaisse,
   et Stripe prévient le site par webhook. Le site crée alors le code d'accès de l'abonné et le prolonge
   à chaque mois payé, ou le coupe quand l'abonnement se termine.

   Variables Netlify :
   - STRIPE_PAYMENT_LINK   lien https://buy.stripe.com/... affiché sur le bouton « S'abonner »
   - STRIPE_WEBHOOK_SECRET clé whsec_... du webhook (sans elle, aucun paiement n'est pris en compte)
   - STRIPE_PORTAL_URL     lien https://billing.stripe.com/p/login/... où l'abonné gère et résilie son abonnement
   - STRIPE_PAIEMENT_UNIQUE=1 si le lien de paiement est un achat unique (pas un abonnement) : pas de renouvellement,
                           l'accès Premium repasse tout seul en gratuit à la fin de la période
   - STRIPE_DUREE_JOURS    durée d'accès d'un achat unique, en jours (1 à 400, défaut 30 ; 92 = 3 mois)
   - VIP_PRICE             prix de l'offre de lancement (ex. « 8 € » pour STRIPE_DUREE_JOURS), vide = pas d'offre de lancement
                           (après tout changement de variable Netlify, redéployer le site : les fonctions lisent les variables du dernier déploiement)

   Paiement intégré (STRIPE_SECRET_KEY) : cinq offres au choix, prix fixés ici côté serveur
   (tarifs de base 1 mois / 3 mois / 6 mois / 1 an + offre de lancement VIP_PRICE). */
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

/** Clé secrète Stripe (paiement intégré), vide si absente ou mal formée. */
export const secretKey = () => { const k = String(process.env.STRIPE_SECRET_KEY || "").trim(); return /^(sk|rk)_(live|test)_[A-Za-z0-9]{10,}$/.test(k) ? k : ""; };
/** Montant en centimes lu dans VIP_PRICE (« 8 € », « 8,50 € », « 19.90 »), 0 si illisible. */
export const priceCents = (v = process.env.VIP_PRICE) => {
  const m = String(v || "").replace(/\s/g, "").match(/(\d{1,4})(?:[.,](\d{1,2}))?/);
  if (!m) return 0;
  const c = Number(m[1]) * 100 + Number((m[2] || "0").padEnd(2, "0"));
  return c >= 50 && c <= 100000 ? c : 0;
};
/** Libellé de la durée (« 3 mois ») pour la page Stripe. */
export const dureeLabel = (d = oneTimeDays()) => (d >= 89 && d <= 93 ? "3 mois" : d >= 28 && d <= 31 ? "1 mois" : d >= 180 && d <= 184 ? "6 mois" : d >= 365 && d <= 366 ? "1 an" : `${d} jours`);
/** Tarifs de base (centimes, jours d'accès). Le navigateur n'envoie que l'identifiant de l'offre. */
export const BASE_OFFERS = [
  { id: "1m", days: 31, cents: 1399 },
  { id: "3m", days: 92, cents: 3999 },
  { id: "6m", days: 183, cents: 7499 },
  { id: "12m", days: 365, cents: 13999 },
];
/** Offres proposées : l'offre de lancement (VIP_PRICE + STRIPE_DUREE_JOURS) en premier si elle est réglée, puis les tarifs de base. */
export const offers = () => {
  const promo = priceCents();
  const list = BASE_OFFERS.map((o) => ({ ...o, label: dureeLabel(o.days) }));
  return promo ? [{ id: "lancement", days: oneTimeDays(), cents: promo, label: dureeLabel(), promo: true }, ...list] : list;
};
/** Offre demandée (identifiant inconnu ou absent : l'offre de lancement si elle existe, sinon 1 mois). */
export const offerById = (id) => { const l = offers(); return l.find((o) => o.id === id) || l[0]; };
const STRIPE_API = "https://api.stripe.com/v1/";
async function stripeCall(path, { method = "GET", form } = {}) {
  const r = await fetch(STRIPE_API + path, {
    method,
    headers: { authorization: "Bearer " + secretKey(), ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `Stripe ${r.status}`);
  return j;
}
/** Crée la page de paiement Stripe (achat unique) pour un compte e-mail. Renvoie l'adresse où envoyer l'acheteur. */
export async function createCheckout({ email, origin, offre }) {
  const o = offerById(offre);
  const cents = o.cents;
  if (!secretKey() || !cents) throw new Error("Paiement pas encore configuré.");
  const s = await stripeCall("checkout/sessions", { method: "POST", form: {
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "eur",
    "line_items[0][price_data][unit_amount]": String(cents),
    "line_items[0][price_data][product_data][name]": `Jeu Décisif Premium · ${o.label}${o.promo ? " (offre de lancement)" : ""}`,
    "line_items[0][price_data][product_data][description]": "Accès aux analyses Premium, paiement unique sans renouvellement automatique. 18+",
    customer_email: email,
    client_reference_id: email.slice(0, 200),
    "metadata[email]": email,
    "metadata[jd]": "premium", // marque des paiements créés par le site : montant attendu vérifié au retour
    "metadata[cents]": String(cents),
    "metadata[offre]": o.id,
    locale: "fr",
    success_url: `${origin}/?paiement={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/#vip`,
  } });
  if (!String(s.url || "").startsWith("https://checkout.stripe.com/")) throw new Error("Réponse Stripe inattendue.");
  return s.url;
}
/** Relit une session de paiement chez Stripe (retour de l'acheteur, sans attendre le webhook). */
export const fetchCheckout = (id) => stripeCall("checkout/sessions/" + encodeURIComponent(id));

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
    // Seuls les paiements du site ouvrent le Premium : bon produit, bonne devise, montant complet.
    // (Un autre lien de paiement du même compte Stripe, un don ou un test à 1 € ne donne rien.)
    if (o.metadata?.jd === "premium") {
      const cents = Number(o.metadata.cents) || 0;
      if (String(o.currency || "").toLowerCase() !== "eur" || !cents || Number(o.amount_total) !== cents) return "montant ou devise inattendu : ignoré";
    } else if (!paymentLink() && !(o.mode === "payment" && String(o.currency || "").toLowerCase() === "eur" && priceCents() && Number(o.amount_total) === priceCents())) {
      return "paiement d'un autre produit : ignoré"; // sans marque du site : accepté seulement au prix exact de l'offre (paiements commencés avant cette version)
    }
    const done = await pay.get("cs:" + o.id, { type: "json" });
    if (done?.code) return "déjà traité"; // Stripe renvoie parfois le même événement
    // Paiement intégré : durée selon l'offre achetée (le montant a été vérifié plus haut).
    const offre = o.metadata?.offre ? offers().find((x) => x.id === o.metadata.offre) : null;
    if (o.metadata?.offre && !offre) return "offre inconnue";
    const days = offre ? offre.days : oneTimeDays();
    const sub = o.mode === "subscription" ? idOf(o.subscription) : null;
    const email = String(o.customer_details?.email || o.customer_email || "").slice(0, 120);
    const accountStore = accounts();
    const account = email && await accountStore.get(accountKey(normalizeEmail(email)), { type: "json" });
    // Un même paiement ne compte qu'une fois sur le compte, même si le retour sur le site et le webhook arrivent ensemble.
    if (account?.paid?.includes(o.id)) return "déjà traité (compte)";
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
      expires: sub ? now + FIRST_DAYS * DAY : left + days * DAY,
      revoked: false,
      logins: 0,
    };
    await codes.setJSON(code, rec);
    await pay.setJSON("cs:" + o.id, { code, t: now });
    if (sub) await pay.setJSON("sub:" + sub, { code });
    if (account) await accountStore.setJSON(accountKey(account.email), { ...account, premium: true, expires: rec.expires, sub: sub || account.sub || null, paid: [...(account.paid || []).slice(-30), o.id], updatedAt: now });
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

/**
 * Correction unique (20/12) : avant cette version, un même paiement pouvait être compté deux fois
 * (retour sur le site + nouvelle vérification avant que la première écriture soit visible), ce qui doublait la durée.
 * Deux codes Stripe du même e-mail créés à moins de 30 minutes d'écart = le même paiement : on retire le doublon.
 */
export async function fixDoubleStripe({ codes, pay, accountStore = accounts(), now = Date.now() }) {
  const FLAG = "fix:double-1220";
  if (await pay.get(FLAG, { type: "json" })) return "déjà fait";
  const { blobs } = await codes.list();
  const recs = (await Promise.all(blobs.map((b) => codes.get(b.key, { type: "json" })))).filter((r) => r?.source === "stripe" && r.email && !r.sub);
  const byEmail = new Map();
  for (const r of recs) { const k = normalizeEmail(r.email); byEmail.set(k, [...(byEmail.get(k) || []), r]); }
  const fixed = [];
  for (const [email, list] of byEmail) {
    list.sort((a, b) => a.createdAt - b.createdAt);
    let keep = list[0], end = keep.expires;
    for (const r of list.slice(1)) {
      if (r.createdAt - keep.createdAt < 30 * 60e3) { await codes.setJSON(r.code, { ...r, expires: keep.expires, doublon: true }); continue; }
      keep = r; end = Math.max(end, r.expires);
    }
    const key = accountKey(email), acc = await accountStore.get(key, { type: "json" });
    if (acc?.premium && acc.expires > end) { await accountStore.setJSON(key, { ...acc, expires: end, updatedAt: now }); fixed.push(email); }
  }
  await pay.setJSON(FLAG, { t: now, fixed: fixed.length });
  return `${fixed.length} compte(s) corrigé(s)`;
}
