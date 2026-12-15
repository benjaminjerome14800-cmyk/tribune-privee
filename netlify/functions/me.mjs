import { json, guard } from "../lib/core.mjs";
import { LEAGUES, media, LIVE_REFRESH, quota } from "../lib/football.mjs";
import { accessOpen } from "../lib/core.mjs";
import { currentTheme } from "../lib/theme.mjs";
import { paymentLink, portalUrl, isSubscription } from "../lib/stripe.mjs";

export default async (req) => {
  const { user, error } = await guard(req, "public");
  if (error) return error;
  return json({
    role: user.role,
    code: user.code,
    leagues: LEAGUES(),
    showMedia: media(),
    liveRefresh: LIVE_REFRESH((await quota()).limit),
    open: accessOpen(),
    telegram: process.env.TELEGRAM_URL || "",
    price: (process.env.VIP_PRICE || "").slice(0, 20), // prix affiché sur l'offre (ex. « 19 € »), vide = non affiché
    pay: paymentLink(), // bouton « S'abonner » (lien de paiement Stripe), vide = pas encore branché
    portal: portalUrl(), // gérer ou résilier son abonnement (portail client Stripe)
    abonnement: isSubscription(),
    theme: await currentTheme().catch(() => null),
  });
};

export const config = { path: "/api/me" };
