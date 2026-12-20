/* Offre en paiement unique (ex. 3 mois pour 8 €) : durée réglable, jours cumulés, et fin de période sans déconnexion. */
import test from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "s".repeat(40);
delete process.env.RESEND_API_KEY;
delete process.env.ADMIN_EMAILS;
const core = await import("../netlify/lib/core.mjs");
const { accounts, accountKey, hashPassword } = await import("../netlify/lib/accounts.mjs");
const { applyEvent, oneTimeDays, ONE_TIME_DAYS } = await import("../netlify/lib/stripe.mjs");
const login = (await import("../netlify/functions/login.mjs")).default;
const me = (await import("../netlify/functions/me.mjs")).default;

const DAY = 864e5;
const memStore = () => { const m = new Map(); return { m, get: async (k) => m.get(k) ?? null, setJSON: async (k, v) => void m.set(k, structuredClone(v)) }; };
let n = 0;
const ctx = (now) => ({ codes: memStore(), pay: memStore(), makeCode: async () => `TP-UNIQ-${++n}`, now });
const achat = (id, email) => ({ id: "evt_" + id, type: "checkout.session.completed", data: { object: { id, mode: "payment", payment_status: "paid", currency: "eur", amount_total: 800, metadata: { jd: "premium", cents: "800" }, customer: "cus_1", customer_details: { email } } } });
const post = (fn, body) => fn(new Request("https://site.test/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const meWith = (cookie) => me(new Request("https://site.test/api/me", { headers: { cookie } }));
const newAccount = (email, extra = {}) => accounts().setJSON(accountKey(email), { email, ...hashPassword("motdepasse1"), role: "member", premium: false, createdAt: Date.now(), ...extra });

test("STRIPE_DUREE_JOURS : 92 jours, défaut 30, valeurs absurdes ignorées", () => {
  delete process.env.STRIPE_DUREE_JOURS;
  assert.equal(oneTimeDays(), ONE_TIME_DAYS);
  for (const v of ["0", "-5", "abc", "401", "2.5"]) { process.env.STRIPE_DUREE_JOURS = v; assert.equal(oneTimeDays(), 30, v); }
  process.env.STRIPE_DUREE_JOURS = "92";
  assert.equal(oneTimeDays(), 92);
});

test("paiement unique de 3 mois : code et compte Premium pour 92 jours", async () => {
  process.env.STRIPE_DUREE_JOURS = "92";
  const now = Date.now();
  await newAccount("ami@exemple.fr");
  const c = ctx(now);
  await applyEvent(achat("cs_test_ami1", "ami@exemple.fr"), c);
  const rec = [...c.codes.m.values()][0];
  assert.equal(rec.sub, undefined);
  assert.equal(rec.expires, now + 92 * DAY);
  const acc = await accounts().get(accountKey("ami@exemple.fr"), { type: "json" });
  assert.equal(acc.premium, true);
  assert.equal(acc.expires, now + 92 * DAY);
});

test("repayer avant la fin : les jours restants sont gardés", async () => {
  process.env.STRIPE_DUREE_JOURS = "92";
  const now = Date.now();
  await newAccount("fidele@exemple.fr", { premium: true, expires: now + 10 * DAY });
  await applyEvent(achat("cs_test_fid", "fidele@exemple.fr"), ctx(now));
  const acc = await accounts().get(accountKey("fidele@exemple.fr"), { type: "json" });
  assert.equal(acc.expires, now + 102 * DAY);
});

test("repayer après la fin : 92 jours à partir du paiement", async () => {
  process.env.STRIPE_DUREE_JOURS = "92";
  const now = Date.now();
  await newAccount("retour@exemple.fr", { premium: true, expires: now - 5 * DAY });
  await applyEvent(achat("cs_test_ret", "retour@exemple.fr"), ctx(now));
  const acc = await accounts().get(accountKey("retour@exemple.fr"), { type: "json" });
  assert.equal(acc.expires, now + 92 * DAY);
});

test("fin de période : pas de déconnexion, le compte redevient gratuit", async () => {
  await newAccount("fini@exemple.fr", { premium: true, expires: Date.now() - DAY });
  const r = await post(login, { email: "fini@exemple.fr", password: "motdepasse1", action: "login" });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).role, "member");
  // Une session ouverte quand l'accès était Premium reste valable, mais en gratuit.
  const cookie = core.sessionCookie({ role: "vip", email: "fini@exemple.fr" }).split(";")[0];
  const j = await (await meWith(cookie)).json();
  assert.equal(j.role, "member");
  assert.equal(j.premium, false);
  assert.equal(j.email, "fini@exemple.fr");
});

test("accès encore valable : Premium, avec la date de fin et la durée de l'offre", async () => {
  process.env.STRIPE_PAIEMENT_UNIQUE = "1";
  process.env.STRIPE_DUREE_JOURS = "92";
  const expires = Date.now() + 20 * DAY;
  await newAccount("actif@exemple.fr", { premium: true, expires });
  const cookie = core.sessionCookie({ role: "vip", email: "actif@exemple.fr" }).split(";")[0];
  const j = await (await meWith(cookie)).json();
  assert.equal(j.role, "vip");
  assert.equal(j.premium, true);
  assert.equal(j.expires, expires);
  assert.equal(j.abonnement, false);
  assert.equal(j.duree, 92);
  delete process.env.STRIPE_PAIEMENT_UNIQUE;
});
