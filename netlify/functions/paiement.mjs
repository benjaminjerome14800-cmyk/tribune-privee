import { getStore } from "@netlify/blobs";
import { json, makeCode } from "../lib/core.mjs";
import { secretKey, fetchCheckout, applyEvent } from "../lib/stripe.mjs";

/** Page « Merci » après paiement : Stripe renvoie l'acheteur sur /?paiement={CHECKOUT_SESSION_ID}.
    Le site lui montre alors son code d'accès, dès que le webhook Stripe l'a créé (quelques secondes).
    Le numéro de paiement Stripe est long et aléatoire ; il ne sert que 48 heures. */
const MAX_AGE = 48 * 3600e3;

export default async (req) => {
  const id = new URL(req.url).searchParams.get("session") || "";
  if (!/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(id)) return json({ error: "Lien de paiement invalide." }, 400);
  const pay = getStore({ name: "stripe", consistency: "strong" }), codes = getStore({ name: "codes", consistency: "strong" });
  let link = await pay.get("cs:" + id, { type: "json" });
  if (!link && secretKey()) {
    // Paiement intégré : on demande directement à Stripe si la session est payée (le webhook n'est pas indispensable).
    try {
      const session = await fetchCheckout(id);
      if (["paid", "no_payment_required"].includes(session.payment_status)) {
        const newCode = async () => { let c = makeCode(); while (await codes.get(c)) c = makeCode(); return c; };
        await applyEvent({ type: "checkout.session.completed", data: { object: session } }, { codes, pay, makeCode: newCode });
        link = await pay.get("cs:" + id, { type: "json" });
      }
    } catch (e) { console.error(`[paiement] ${e.message}`); }
  }
  if (!link) return json({ status: "pending" });
  if (Date.now() - link.t > MAX_AGE) return json({ error: "Ce lien a expiré. Écris-nous à l'adresse de contact pour retrouver ton code." }, 410);
  const rec = await codes.get(link.code, { type: "json" });
  if (!rec) return json({ error: "Code introuvable. Écris-nous à l'adresse de contact." }, 404);
  return json({ status: "ok", email: rec.email || "", expires: rec.expires, abonnement: !!rec.sub });
};

export const config = { path: "/api/paiement" };
