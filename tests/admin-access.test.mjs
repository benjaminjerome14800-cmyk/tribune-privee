/* Accès admin par e-mail + code (à vie) et mot de passe oublié. Stockage en mémoire, aucun appel réseau. */
import test from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "s".repeat(40);
process.env.ADMIN_CODES = "ADMIN-PRINCIPAL-01";
delete process.env.RESEND_API_KEY;
const core = await import("../netlify/lib/core.mjs");
const login = (await import("../netlify/functions/login.mjs")).default;
const codes = (await import("../netlify/functions/codes.mjs")).default;
const me = (await import("../netlify/functions/me.mjs")).default;

const ADMIN = core.sessionCookie({ role: "admin", code: "Admin 1", at: core.codeTag("ADMIN-PRINCIPAL-01") }).split(";")[0];
const post = (fn, body, cookie) => fn(new Request("https://site.test/api/x", { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }));
const get = (fn, cookie) => fn(new Request("https://site.test/api/x", { headers: cookie ? { cookie } : {} }));

test("code admin créé à partir d'un e-mail, connexion e-mail + code, accès longue durée", async () => {
  assert.equal((await post(codes, { role: "admin", label: "Associé" }, ADMIN)).status, 400); // e-mail obligatoire
  const r = await post(codes, { role: "admin", email: "Associe@Exemple.fr" }, ADMIN);
  assert.equal(r.status, 201);
  const { code } = (await r.json()).code;
  assert.match(code, /^AD-/);
  assert.equal((await post(login, { email: "autre@exemple.fr", code })).status, 401); // mauvais e-mail
  const ok = await post(login, { email: "associe@exemple.fr", code });
  assert.equal(ok.status, 200);
  const set = ok.headers.get("set-cookie");
  assert.match(set, /Max-Age=34560000/); // 400 jours, gardé après fermeture du navigateur
  const cookie = set.split(";")[0];
  assert.equal((await (await get(me, cookie)).json()).role, "admin");
  await codes(new Request(`https://site.test/api/codes?code=${code}`, { method: "DELETE", headers: { cookie: ADMIN } }));
  assert.equal((await (await get(me, cookie)).json()).role, "public"); // révoqué : accès coupé
});

test("un compte e-mail existant devient admin et le reste à la reconnexion", async () => {
  assert.equal((await post(login, { email: "membre@exemple.fr", password: "motdepasse1", action: "register" })).status, 200);
  await post(codes, { role: "admin", email: "membre@exemple.fr" }, ADMIN);
  const r = await post(login, { email: "membre@exemple.fr", password: "motdepasse1" });
  assert.equal((await r.json()).role, "admin");
  assert.equal((await (await get(me, r.headers.get("set-cookie").split(";")[0])).json()).role, "admin");
});

test("mot de passe oublié : message clair sans envoi d'e-mail, lien créé par un admin", async () => {
  const r = await post(login, { action: "reset-request", email: "membre@exemple.fr" });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /jeudecisif\.contact@gmail\.com/);
  const l = await post(codes, { action: "reset-link", email: "membre@exemple.fr" }, ADMIN);
  const { link } = await l.json();
  const token = new URL(link).searchParams.get("reset");
  assert.equal((await post(login, { action: "reset-password", token, password: "nouveau-mdp" })).status, 200);
  assert.equal((await post(login, { email: "membre@exemple.fr", password: "nouveau-mdp" })).status, 200);
});

test("mot de passe oublié : un refus de Resend est signalé au lieu d'être ignoré", async (t) => {
  process.env.RESEND_API_KEY = "re_test";
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ message: "You can only send testing emails to your own email address" }), { status: 403 }));
  t.mock.method(console, "error", () => {});
  const r = await post(login, { action: "reset-request", email: "membre@exemple.fr" });
  assert.equal(r.status, 502);
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 200 }));
  assert.equal((await post(login, { action: "reset-request", email: "membre@exemple.fr" })).status, 200);
  delete process.env.RESEND_API_KEY;
});

test("accès admin par e-mail : invitation avant le compte, compte gratuit sans les paris", async () => {
  const r = await post(codes, { action: "admin-grant", email: "nouvel.associe@exemple.fr" }, ADMIN);
  assert.equal((await r.json()).existing, false);
  const reg = await post(login, { email: "nouvel.associe@exemple.fr", password: "motdepasse9", action: "register" });
  assert.equal((await reg.json()).role, "admin");
  const libre = await post(login, { email: "gratuit@exemple.fr", password: "motdepasse9", action: "register" });
  const cookie = libre.headers.get("set-cookie").split(";")[0];
  assert.equal((await core.guard(new Request("https://site.test/api/x", { headers: { cookie } }), "vip")).error.status, 403);
  process.env.ADMIN_EMAILS = "gratuit@exemple.fr";
  assert.equal((await (await get(me, cookie)).json()).role, "admin");
  delete process.env.ADMIN_EMAILS;
  await post(codes, { action: "admin-revoke", email: "nouvel.associe@exemple.fr" }, ADMIN);
  assert.equal((await (await post(login, { email: "nouvel.associe@exemple.fr", password: "motdepasse9" })).json()).role, "member");
});
