/* Paiement Stripe : signature du webhook et création / prolongation / arrêt du code. Aucun appel réseau. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyEvent, signPayload, applyEvent, GRACE_DAYS, FIRST_DAYS, ONE_TIME_DAYS, paymentLink, portalUrl } from "../netlify/lib/stripe.mjs";

// Ancien mode « lien de paiement Stripe » (abonnement) : les paiements sans marque du site sont acceptés.
process.env.STRIPE_PAYMENT_LINK = "https://buy.stripe.com/test_abc";
const SECRET = "whsec_test_123";
const DAY = 864e5;
const memStore = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => void m.set(k, structuredClone(v)) }; };
const ctx = (now = Date.UTC(2026, 11, 1)) => { let n = 0; return { codes: memStore(), pay: memStore(), makeCode: async () => `TP-TEST-000${++n}`, now }; };
const ev = (type, object) => ({ id: "evt_" + type, type, data: { object } });
const checkout = (over = {}) => ev("checkout.session.completed", { id: "cs_test_abc", mode: "subscription", payment_status: "paid", subscription: "sub_1", customer: "cus_1", customer_details: { email: "client@example.com" }, ...over });

test("signature valide acceptée, falsifiée ou trop ancienne refusée", () => {
  const body = JSON.stringify(checkout());
  assert.equal(verifyEvent(body, signPayload(body, SECRET), SECRET).type, "checkout.session.completed");
  assert.equal(verifyEvent(body + " ", signPayload(body, SECRET), SECRET), null);
  assert.equal(verifyEvent(body, signPayload(body, "whsec_autre"), SECRET), null);
  assert.equal(verifyEvent(body, signPayload(body, SECRET, Math.floor(Date.now() / 1000) - 3600), SECRET), null);
  assert.equal(verifyEvent(body, null, SECRET), null);
  assert.equal(verifyEvent(body, signPayload(body, SECRET), ""), null);
});

test("abonnement payé : un code est créé, une seule fois même si Stripe renvoie l'événement", async () => {
  const c = ctx();
  await applyEvent(checkout(), c);
  await applyEvent(checkout(), c);
  const rec = c.codes.m.get("TP-TEST-0001");
  assert.equal(c.codes.m.size, 1);
  assert.equal(rec.email, "client@example.com");
  assert.equal(rec.sub, "sub_1");
  assert.equal(rec.expires, c.now + FIRST_DAYS * DAY);
  assert.deepEqual(c.pay.m.get("cs:cs_test_abc").code, "TP-TEST-0001");
});

test("paiement pas encore encaissé : aucun code", async () => {
  const c = ctx();
  await applyEvent(checkout({ payment_status: "unpaid" }), c);
  assert.equal(c.codes.m.size, 0);
});

test("achat unique : code de 30 jours sans abonnement", async () => {
  const c = ctx();
  await applyEvent(checkout({ mode: "payment", subscription: null }), c);
  const rec = c.codes.m.get("TP-TEST-0001");
  assert.equal(rec.sub, undefined);
  assert.equal(rec.expires, c.now + ONE_TIME_DAYS * DAY);
});

test("mois suivant payé : le code est prolongé (ancien et nouveau format de facture)", async () => {
  const c = ctx();
  await applyEvent(checkout(), c);
  const end = c.now / 1000 + 62 * 86400;
  await applyEvent(ev("invoice.paid", { subscription: "sub_1", lines: { data: [{ period: { start: 0, end } }] } }), c);
  assert.equal(c.codes.m.get("TP-TEST-0001").expires, end * 1000 + GRACE_DAYS * DAY);
  const end2 = end + 31 * 86400;
  await applyEvent(ev("invoice.paid", { parent: { subscription_details: { subscription: "sub_1" } }, lines: { data: [{ period: { end: end2 } }] } }), c);
  assert.equal(c.codes.m.get("TP-TEST-0001").expires, end2 * 1000 + GRACE_DAYS * DAY);
});

test("un code révoqué à la main reste révoqué au renouvellement", async () => {
  const c = ctx();
  await applyEvent(checkout(), c);
  c.codes.m.get("TP-TEST-0001").revoked = true;
  await applyEvent(ev("invoice.paid", { subscription: "sub_1", lines: { data: [{ period: { end: c.now / 1000 + 90 * 86400 } }] } }), c);
  assert.equal(c.codes.m.get("TP-TEST-0001").revoked, true);
});

test("abonnement terminé : le code s'arrête", async () => {
  const c = ctx();
  await applyEvent(checkout(), c);
  const later = { ...c, now: c.now + 5 * DAY };
  await applyEvent(ev("customer.subscription.deleted", { id: "sub_1" }), later);
  assert.equal(c.codes.m.get("TP-TEST-0001").expires, later.now);
});

test("liens Stripe : seules les adresses Stripe sont acceptées", () => {
  process.env.STRIPE_PAYMENT_LINK = "https://buy.stripe.com/test_abc";
  process.env.STRIPE_PORTAL_URL = "javascript:alert(1)";
  assert.equal(paymentLink(), "https://buy.stripe.com/test_abc");
  assert.equal(portalUrl(), "");
  process.env.STRIPE_PAYMENT_LINK = "https://evil.example/buy.stripe.com/";
  assert.equal(paymentLink(), "");
});

test("paiement intégré : mauvais montant, autre devise ou autre produit n'ouvrent rien", async () => {
  const pay = (over) => ev("checkout.session.completed", { id: "cs_test_" + Math.random(), mode: "payment", payment_status: "paid", currency: "eur", amount_total: 800, metadata: { jd: "premium", cents: "800" }, customer_details: { email: "x@example.com" }, ...over });
  const c = ctx();
  assert.match(await applyEvent(pay({ amount_total: 100 }), c), /ignoré/);
  assert.match(await applyEvent(pay({ amount_total: 0, payment_status: "no_payment_required" }), c), /ignoré/);
  assert.match(await applyEvent(pay({ currency: "usd" }), c), /ignoré/);
  const saved = process.env.STRIPE_PAYMENT_LINK; delete process.env.STRIPE_PAYMENT_LINK;
  const savedPrice = process.env.VIP_PRICE; process.env.VIP_PRICE = "8 €";
  assert.match(await applyEvent(pay({ metadata: {}, amount_total: 100 }), c), /autre produit/);
  if (savedPrice === undefined) delete process.env.VIP_PRICE; else process.env.VIP_PRICE = savedPrice;
  process.env.STRIPE_PAYMENT_LINK = saved;
  assert.equal(c.codes.m.size, 0);
  assert.match(await applyEvent(pay({}), c), /créé/);
});
