/* Paiement intégré : le site crée la page Stripe et vérifie le paiement au retour. Stripe est simulé (aucun appel réseau). */
import test from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "s".repeat(40);
process.env.STRIPE_SECRET_KEY = "sk_test_" + "a".repeat(24);
process.env.VIP_PRICE = "8 €";
process.env.STRIPE_DUREE_JOURS = "92";
delete process.env.STRIPE_PAYMENT_LINK;
delete process.env.RESEND_API_KEY;
const core = await import("../netlify/lib/core.mjs");
const { accounts, accountKey, hashPassword } = await import("../netlify/lib/accounts.mjs");
const { priceCents } = await import("../netlify/lib/stripe.mjs");
const checkout = (await import("../netlify/functions/checkout.mjs")).default;
const paiement = (await import("../netlify/functions/paiement.mjs")).default;
const me = (await import("../netlify/functions/me.mjs")).default;

const DAY = 864e5;
const EMAIL = "ami@exemple.fr";
await accounts().setJSON(accountKey(EMAIL), { email: EMAIL, ...hashPassword("motdepasse1"), role: "member", premium: false, createdAt: Date.now() });
const COOKIE = core.sessionCookie({ role: "member", email: EMAIL }).split(";")[0];

test("prix lu dans VIP_PRICE", () => {
  assert.equal(priceCents("8 €"), 800);
  assert.equal(priceCents("8,50 €"), 850);
  assert.equal(priceCents("19.9"), 1990);
  assert.equal(priceCents(""), 0);
});

test("/api/me annonce le paiement intégré, 3 mois, sans abonnement", async () => {
  const j = await (await me(new Request("https://site.test/api/me", { headers: { cookie: COOKIE } }))).json();
  assert.equal(j.pay, "checkout");
  assert.equal(j.abonnement, false);
  assert.equal(j.duree, 92);
});

test("création de la page de paiement : 8 €, achat unique, e-mail du compte", async (t) => {
  let sent;
  t.mock.method(globalThis, "fetch", async (url, o) => { sent = { url, o }; return new Response(JSON.stringify({ id: "cs_test_x", url: "https://checkout.stripe.com/c/pay/cs_test_x" }), { status: 200 }); });
  const r = await checkout(new Request("https://jeudecisif.test/api/checkout", { method: "POST", headers: { cookie: COOKIE } }));
  assert.equal(r.status, 200);
  assert.equal((await r.json()).url, "https://checkout.stripe.com/c/pay/cs_test_x");
  assert.equal(sent.url, "https://api.stripe.com/v1/checkout/sessions");
  const form = new URLSearchParams(sent.o.body);
  assert.equal(form.get("mode"), "payment");
  assert.equal(form.get("line_items[0][price_data][unit_amount]"), "800");
  assert.equal(form.get("line_items[0][price_data][currency]"), "eur");
  assert.equal(form.get("customer_email"), EMAIL);
  assert.equal(form.get("success_url"), "https://jeudecisif.test/?paiement={CHECKOUT_SESSION_ID}");
  assert.match(sent.o.headers.authorization, /^Bearer sk_test_/);
});

test("pas connecté : pas de page de paiement", async () => {
  const r = await checkout(new Request("https://site.test/api/checkout", { method: "POST" }));
  assert.equal(r.status, 401);
});

test("retour après paiement : le site vérifie chez Stripe et active 92 jours, même sans webhook", async (t) => {
  const id = "cs_test_" + "b".repeat(20);
  let paid = false;
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ id, mode: "payment", payment_status: paid ? "paid" : "unpaid", currency: "eur", amount_total: 800, metadata: { jd: "premium", cents: "800" }, customer: "cus_1", customer_details: { email: EMAIL } }), { status: 200 }));
  const ask = async () => (await paiement(new Request("https://site.test/api/paiement?session=" + id))).json();
  assert.equal((await ask()).status, "pending");
  paid = true;
  const before = Date.now();
  const j = await ask();
  assert.equal(j.status, "ok");
  assert.equal(j.email, EMAIL);
  const acc = await accounts().get(accountKey(EMAIL), { type: "json" });
  assert.equal(acc.premium, true);
  assert.ok(acc.expires >= before + 92 * DAY && acc.expires <= Date.now() + 92 * DAY);
  // Un deuxième retour ne rajoute pas de jours.
  const again = acc.expires;
  await ask();
  assert.equal((await accounts().get(accountKey(EMAIL), { type: "json" })).expires, again);
});

/* Tarifs de base + offre de lancement : cinq offres, prix fixés côté serveur. */
test("/api/me liste l'offre de lancement puis les tarifs de base", async () => {
  const j = await (await me(new Request("https://site.test/api/me", { headers: { cookie: COOKIE } }))).json();
  assert.deepEqual(j.offres.map((o) => [o.id, o.duree, o.cents]), [["lancement", 92, 800], ["1m", 31, 1399], ["3m", 92, 3999], ["6m", 183, 7499], ["12m", 365, 13999]]);
  assert.equal(j.offres[0].promo, true);
});

test("paiement d'une offre de base : prix du serveur, offre notée dans la session", async (t) => {
  let sent;
  t.mock.method(globalThis, "fetch", async (url, o) => { sent = new URLSearchParams(o.body); return new Response(JSON.stringify({ id: "cs_test_y", url: "https://checkout.stripe.com/c/pay/cs_test_y" }), { status: 200 }); });
  const r = await checkout(new Request("https://site.test/api/checkout", { method: "POST", headers: { cookie: COOKIE, "content-type": "application/json" }, body: JSON.stringify({ offre: "12m", cents: 1 }) }));
  assert.equal(r.status, 200);
  assert.equal(sent.get("line_items[0][price_data][unit_amount]"), "13999");
  assert.equal(sent.get("metadata[offre]"), "12m");
  assert.match(sent.get("line_items[0][price_data][product_data][name]"), /1 an/);
  // Offre inconnue : on retombe sur l'offre de lancement.
  await checkout(new Request("https://site.test/api/checkout", { method: "POST", headers: { cookie: COOKIE, "content-type": "application/json" }, body: JSON.stringify({ offre: "gratuit" }) }));
  assert.equal(sent.get("line_items[0][price_data][unit_amount]"), "800");
  assert.equal(sent.get("metadata[offre]"), "lancement");
});

test("retour après paiement d'1 an : 365 jours ; montant trop faible refusé", async (t) => {
  const email = "annuel@exemple.fr";
  await accounts().setJSON(accountKey(email), { email, ...hashPassword("motdepasse1"), role: "member", premium: false, createdAt: Date.now() });
  const session = (id, amount) => ({ id, mode: "payment", payment_status: "paid", amount_total: amount, currency: "eur", metadata: { jd: "premium", cents: "13999", offre: "12m" }, customer: "cus_2", customer_details: { email } });
  const low = "cs_test_" + "c".repeat(20), ok = "cs_test_" + "d".repeat(20);
  t.mock.method(globalThis, "fetch", async (url) => new Response(JSON.stringify(String(url).includes(low) ? session(low, 800) : session(ok, 13999)), { status: 200 }));
  assert.equal((await (await paiement(new Request("https://site.test/api/paiement?session=" + low))).json()).status, "pending");
  assert.equal((await accounts().get(accountKey(email), { type: "json" })).premium, false);
  const before = Date.now();
  assert.equal((await (await paiement(new Request("https://site.test/api/paiement?session=" + ok))).json()).status, "ok");
  const acc = await accounts().get(accountKey(email), { type: "json" });
  assert.equal(acc.premium, true);
  assert.ok(acc.expires >= before + 365 * DAY && acc.expires <= Date.now() + 365 * DAY);
});

/* Paiement compté deux fois (retour + revérification avant que l'écriture soit visible) : bloqué, et l'ancien doublon corrigé. */
test("un même paiement n'ajoute qu'une fois ses jours au compte, même si le magasin « stripe » l'a oublié", async () => {
  const { applyEvent } = await import("../netlify/lib/stripe.mjs");
  const { getStore } = await import("@netlify/blobs");
  const email = "double@exemple.fr";
  await accounts().setJSON(accountKey(email), { email, ...hashPassword("motdepasse1"), role: "member", premium: false, createdAt: Date.now() });
  const ev = { type: "checkout.session.completed", data: { object: { id: "cs_test_double", mode: "payment", payment_status: "paid", amount_total: 3999, currency: "eur", metadata: { jd: "premium", cents: "3999", offre: "3m" }, customer_details: { email } } } };
  let n = 0; const makeCode = async () => "TPDBL" + ++n;
  const forgetful = { get: async () => null, setJSON: async () => {} }; // magasin qui ne voit pas encore l'écriture
  const before = Date.now();
  await applyEvent(ev, { codes: getStore("codes"), pay: forgetful, makeCode });
  assert.equal(await applyEvent(ev, { codes: getStore("codes"), pay: forgetful, makeCode }), "déjà traité (compte)");
  const acc = await accounts().get(accountKey(email), { type: "json" });
  assert.ok(acc.expires <= Date.now() + 92 * DAY && acc.expires >= before + 92 * DAY);
});

test("correction unique des comptes doublés : retour à achat + 92 jours, une seule fois", async () => {
  const { fixDoubleStripe } = await import("../netlify/lib/stripe.mjs");
  const { getStore } = await import("@netlify/blobs");
  const codes = getStore("codes-fix"), pay = getStore("stripe-fix");
  const t0 = Date.now() - 2 * DAY, email = "doublé@exemple.fr", solo = "solo@exemple.fr";
  await codes.setJSON("A1", { code: "A1", source: "stripe", email, createdAt: t0, expires: t0 + 92 * DAY });
  await codes.setJSON("A2", { code: "A2", source: "stripe", email, createdAt: t0 + 5000, expires: t0 + 184 * DAY });
  await codes.setJSON("B1", { code: "B1", source: "stripe", email: solo, createdAt: t0, expires: t0 + 92 * DAY });
  await accounts().setJSON(accountKey(email), { email, premium: true, expires: t0 + 184 * DAY });
  await accounts().setJSON(accountKey(solo), { email: solo, premium: true, expires: t0 + 92 * DAY });
  assert.equal(await fixDoubleStripe({ codes, pay }), "1 compte(s) corrigé(s)");
  assert.equal((await accounts().get(accountKey(email), { type: "json" })).expires, t0 + 92 * DAY);
  assert.equal((await accounts().get(accountKey(solo), { type: "json" })).expires, t0 + 92 * DAY);
  assert.equal((await codes.get("A2", { type: "json" })).expires, t0 + 92 * DAY);
  assert.equal(await fixDoubleStripe({ codes, pay }), "déjà fait");
});
