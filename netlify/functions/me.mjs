import { json, guard, sessionCookie, ADMIN_DAYS } from "../lib/core.mjs";
import { accessOpen } from "../lib/core.mjs";
import { paymentLink, portalUrl, isSubscription } from "../lib/stripe.mjs";

export default async (req) => {
  const { user, error } = await guard(req, "public");
  if (error) return error;
  // Accès admin « à vie » : la session est prolongée de 400 jours à chaque visite (révocable depuis la page Admin).
  const { exp, ...keep } = user;
  const renew = user.role === "admin" && exp && exp - Date.now() < (ADMIN_DAYS - 1) * 864e5 ? { "set-cookie": sessionCookie(keep, { days: ADMIN_DAYS }) } : undefined;
  return json({
    role: user.role,
    email: user.email || "",
    premium: !!user.premium || user.role === "vip",
    code: user.code,
    liveRefresh: 90, showMedia: true,
    open: accessOpen(),
    telegram: process.env.TELEGRAM_URL || "",
    price: (process.env.VIP_PRICE || "").slice(0, 20), // prix affiché sur l'offre (ex. « 19 € »), vide = non affiché
    pay: paymentLink(), // bouton « S'abonner » (lien de paiement Stripe), vide = pas encore branché
    portal: portalUrl(), // gérer ou résilier son abonnement (portail client Stripe)
    abonnement: isSubscription(),
  }, 200, renew);
};

export const config = { path: "/api/me" };
