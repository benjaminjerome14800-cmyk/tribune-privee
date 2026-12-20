/* Connexion : limites d'essais, mot de passe oublié, déconnexion après changement de mot de passe, notifications. */
import test from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "l".repeat(40);
process.env.RESEND_API_KEY = "re_test_factice";
delete process.env.ADMIN_EMAILS;
const core = await import("../netlify/lib/core.mjs");
const { accounts, accountKey, hashPassword } = await import("../netlify/lib/accounts.mjs");
const login = (await import("../netlify/functions/login.mjs")).default;
const { addSub, removeSub } = await import("../netlify/lib/push.mjs");
const { getStore } = await import("@netlify/blobs");

let n = 0;
const post = (body, ip = "203.0.113." + (++n)) => login(new Request("https://site.test/api/login", { method: "POST", headers: { "x-nf-client-connection-ip": ip, "content-type": "application/json" }, body: JSON.stringify(body) }));
const EMAIL = "cible@exemple.fr", GOOD = "bonmotdepasse";
await accounts().setJSON(accountKey(EMAIL), { email: EMAIL, ...hashPassword(GOOD), role: "member", premium: false, createdAt: Date.now() });

test("après 10 échecs sur une IP, même le bon mot de passe est refusé", async () => {
  const ip = "198.51.100.7";
  for (let i = 0; i < 10; i++) assert.equal((await post({ email: EMAIL, password: "mauvais" + i }, ip)).status, 401);
  assert.equal((await post({ email: EMAIL, password: GOOD }, ip)).status, 429);
});

test("après 10 échecs sur un compte (IP différentes), le compte est bloqué 15 minutes", async () => {
  const email = "autre@exemple.fr";
  await accounts().setJSON(accountKey(email), { email, ...hashPassword(GOOD), role: "member", createdAt: Date.now() });
  for (let i = 0; i < 10; i++) assert.equal((await post({ email, password: "fauxmotdepasse" + i })).status, 401);
  assert.equal((await post({ email, password: GOOD })).status, 429);
});

test("inscription : 5 comptes par heure et par IP", async (t) => {
  const ip = "198.51.100.8";
  for (let i = 0; i < 5; i++) assert.equal((await post({ action: "register", email: `n${i}@exemple.fr`, password: "motdepasse1" }, ip)).status, 200);
  assert.equal((await post({ action: "register", email: "n9@exemple.fr", password: "motdepasse1" }, ip)).status, 429);
});

test("mot de passe oublié : un seul e-mail toutes les 5 minutes par adresse", async (t) => {
  let sent = 0;
  t.mock.method(globalThis, "fetch", async () => { sent++; return new Response("{}", { status: 200 }); });
  const email = "oubli@exemple.fr";
  await accounts().setJSON(accountKey(email), { email, ...hashPassword(GOOD), role: "member", createdAt: Date.now() });
  for (let i = 0; i < 4; i++) assert.equal((await post({ action: "reset-request", email })).status, 200);
  assert.equal(sent, 1);
});

test("mot de passe oublié : 5 demandes par heure et par IP", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 200 }));
  const ip = "198.51.100.9";
  for (let i = 0; i < 5; i++) assert.equal((await post({ action: "reset-request", email: `r${i}@exemple.fr` }, ip)).status, 200);
  assert.equal((await post({ action: "reset-request", email: "r9@exemple.fr" }, ip)).status, 429);
});

test("changer de mot de passe déconnecte les sessions ouvertes avant", async () => {
  const email = "session@exemple.fr";
  await accounts().setJSON(accountKey(email), { email, ...hashPassword(GOOD), role: "member", createdAt: Date.now() });
  const res = await post({ email, password: GOOD });
  const old = res.headers.get("set-cookie").split(";")[0];
  const req = (c) => new Request("https://site.test/api/me", { headers: { cookie: c } });
  assert.equal((await core.getUser(req(old))).email, email);
  await accounts().setJSON("reset:" + "a".repeat(48), { email, expires: Date.now() + 60e3 });
  assert.equal((await post({ action: "reset-password", token: "a".repeat(48), password: "nouveaumdp1" })).status, 200);
  assert.equal(await core.getUser(req(old)), null);
  const fresh = (await post({ email, password: "nouveaumdp1" })).headers.get("set-cookie").split(";")[0];
  assert.equal((await core.getUser(req(fresh))).email, email);
});

test("notifications : on ne peut désabonner que son propre appareil", async () => {
  const sub = { endpoint: "https://push.example/abc", keys: { p256dh: "k", auth: "a" } };
  await addSub(sub, "TP-AAAA-BBBB", "vip");
  const has = async () => (await getStore("push").list({ prefix: "s:" })).blobs.length;
  const before = await has();
  await removeSub(sub.endpoint, "TP-CCCC-DDDD", false);
  assert.equal(await has(), before);
  await removeSub(sub.endpoint, "TP-AAAA-BBBB", false);
  assert.equal(await has(), before - 1);
});
