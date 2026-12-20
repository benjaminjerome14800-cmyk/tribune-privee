import { getStore } from "@netlify/blobs";
import { json, makeCode } from "../lib/core.mjs";
import { verifyEvent, applyEvent } from "../lib/stripe.mjs";

/** Webhook Stripe : paiement réussi → code d'accès créé ; mois payé → code prolongé ; abonnement terminé → code arrêté.
    Adresse à donner à Stripe : https://<site>/api/stripe-webhook */
export default async (req) => {
  if (req.method !== "POST") return json({ error: "Méthode non autorisée" }, 405);
  const secret = process.env.STRIPE_WEBHOOK_SECRET || "";
  if (!secret.startsWith("whsec_")) return json({ error: "STRIPE_WEBHOOK_SECRET manquant dans Netlify" }, 503);
  const payload = await req.text();
  const ev = verifyEvent(payload, req.headers.get("stripe-signature"), secret);
  if (!ev) return json({ error: "Signature Stripe invalide" }, 400);
  const codes = getStore({ name: "codes", consistency: "strong" });
  const newCode = async () => { let c = makeCode(); while (await codes.get(c)) c = makeCode(); return c; };
  try {
    const done = await applyEvent(ev, { codes, pay: getStore({ name: "stripe", consistency: "strong" }), makeCode: newCode });
    console.log(`[stripe] ${ev.type} ${ev.id} : ${done}`);
    return json({ ok: true, done });
  } catch (e) {
    console.error(`[stripe] ${ev.type} ${ev.id} : ${e.message}`);
    return json({ error: "Erreur temporaire" }, 500); // Stripe réessaiera
  }
};

export const config = { path: "/api/stripe-webhook" };
