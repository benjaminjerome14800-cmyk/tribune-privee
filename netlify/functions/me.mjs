import { json, guard, sessionCookie, ADMIN_DAYS, MEMBER_DAYS, readBody } from "../lib/core.mjs";
import { accounts, accountKey } from "../lib/accounts.mjs";

const VIEWS = /^[a-z]{2,20}$/;
/** Suivi d'utilisation (pour les admins) : dernière visite, jours actifs, pages vues. Une écriture au plus par minute et par page. */
async function track(user, view) {
  if (!user?.email) return;
  const store = accounts(), key = accountKey(user.email), acc = await store.get(key, { type: "json" }).catch(() => null);
  if (!acc) return;
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10);
  if (!view && acc.lastSeen && now - acc.lastSeen < 60e3) return;
  const views = { ...(acc.views || {}) };
  if (view && VIEWS.test(view)) views[view] = (views[view] || 0) + 1;
  const days = acc.lastDay === day ? acc.days || 1 : (acc.days || 0) + 1;
  await store.setJSON(key, { ...acc, lastSeen: now, lastDay: day, days, views }).catch(() => {});
}
import { accessOpen } from "../lib/core.mjs";
import { paymentLink, portalUrl, isSubscription, oneTimeDays, secretKey, offers } from "../lib/stripe.mjs";

export default async (req) => {
  const { user, error } = await guard(req, "public");
  if (error) return error;
  if (req.method === "POST") { await track(user, String((await readBody(req)).view || "")); return json({ ok: true }); }
  await track(user);
  // Session prolongée à la visite (au plus une fois par jour) : on reste connecté tant qu'on revient sur le site.
  // Le statut Premium et sa date de fin ne sont pas gardés dans la session : ils sont relus dans le compte à chaque requête.
  const { exp, premium, expires, ...keep } = user;
  const days = user.role === "admin" ? ADMIN_DAYS : MEMBER_DAYS;
  const renew = exp && exp - Date.now() < (days - 1) * 864e5 ? { "set-cookie": sessionCookie(keep, { days }) } : undefined;
  return json({
    role: user.role,
    email: user.email || "",
    premium: !!user.premium || user.role === "vip",
    code: user.code,
    liveRefresh: 90, showMedia: true,
    open: accessOpen(),
    telegram: process.env.TELEGRAM_URL || "",
    price: (process.env.VIP_PRICE || "").slice(0, 20), // prix affiché sur l'offre (ex. « 19 € »), vide = non affiché
    // bouton de paiement : « checkout » = paiement intégré (clé Stripe), sinon lien de paiement Stripe, vide = pas encore branché
    pay: secretKey() ? "checkout" : paymentLink(),
    // offres au choix du paiement intégré (prix fixés côté serveur)
    offres: secretKey() ? offers().map(({ id, days, cents, promo }) => ({ id, duree: days, cents, ...(promo ? { promo: true } : {}) })) : [],
    portal: portalUrl(), // gérer ou résilier son abonnement (portail client Stripe)
    adresse: (process.env.LEGAL_ADRESSE || "").slice(0, 200), // adresse de l'éditeur (mentions légales), vide = « communiquée sur simple demande »
    mediateur: (process.env.LEGAL_MEDIATEUR || "").slice(0, 300), // médiateur de la consommation (CGV)
    abonnement: secretKey() ? false : isSubscription(),
    duree: secretKey() || !isSubscription() ? oneTimeDays() : 0, // durée d'un achat unique (jours)
    expires: user.premium ? user.expires || null : null,
  }, 200, renew);
};

export const config = { path: "/api/me" };
