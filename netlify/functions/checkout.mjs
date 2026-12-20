import { json, guard, readBody } from "../lib/core.mjs";
import { createCheckout, secretKey } from "../lib/stripe.mjs";

/** Paiement intégré : crée la page de paiement Stripe pour le compte connecté et renvoie son adresse. */
export default async (req) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  if (!secretKey()) return json({ error: "Le paiement sera bientôt disponible." }, 503);
  const { user, error } = await guard(req, "public");
  if (error) return error;
  if (!user?.email) return json({ error: "Connecte-toi ou crée ton compte avant de payer." }, 401);
  try {
    const offre = String((await readBody(req).catch(() => ({})))?.offre || "").slice(0, 20);
    return json({ url: await createCheckout({ email: user.email, origin: new URL(req.url).origin, offre }) });
  } catch (e) {
    console.error(`[checkout] ${e.message}`);
    return json({ error: "Stripe ne répond pas, réessaie dans un instant." }, 502);
  }
};

export const config = { path: "/api/checkout" };
