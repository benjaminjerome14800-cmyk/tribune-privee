import { json, guard } from "../lib/core.mjs";
import { accessOpen } from "../lib/core.mjs";
import { paymentLink, portalUrl, isSubscription } from "../lib/stripe.mjs";

export default async (req) => {
  const { user, error } = await guard(req, "public");
  if (error) return error;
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
  });
};

export const config = { path: "/api/me" };
