/* Accès admin par e-mail + mot de passe, confirmé par un lien reçu dans la boîte mail. Stockage en mémoire, aucun appel réseau réel. */
import test from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "s".repeat(40);
process.env.ADMIN_CODES = "ADMIN-PRINCIPAL-01";
delete process.env.RESEND_API_KEY;
delete process.env.ADMIN_EMAILS;
const core = await import("../netlify/lib/core.mjs");
const { accounts, accountKey, hashPassword } = await import("../netlify/lib/accounts.mjs");
const login = (await import("../netlify/functions/login.mjs")).default;
const codes = (await import("../netlify/functions/codes.mjs")).default;
const me = (await import("../netlify/functions/me.mjs")).default;

// Admin de test : compte e-mail déjà confirmé.
await accounts().setJSON(accountKey("chef@exemple.fr"), { email: "chef@exemple.fr", ...hashPassword("motdepasse0"), role: "admin", emailVerified: true, createdAt: Date.now() });
const ADMIN = core.sessionCookie({ role: "admin", email: "chef@exemple.fr" }).split(";")[0];
const post = (fn, body, cookie) => fn(new Request("https://site.test/api/x", { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) }));
const get = (fn, cookie) => fn(new Request("https://site.test/api/x", { headers: cookie ? { cookie } : {} }));
const cookieOf = (r) => r.headers.get("set-cookie").split(";")[0];

/** Envoi d'e-mail simulé : renvoie le jeton du dernier lien de confirmation envoyé. */
function mailbox(t) {
  process.env.RESEND_API_KEY = "re_test";
  const box = [];
  t.mock.method(globalThis, "fetch", async (_u, o) => { box.push(JSON.parse(o.body)); return new Response("{}", { status: 200 }); });
  return () => { const html = box.at(-1)?.html || ""; return (html.match(/verify=([a-f0-9]+)/) || [])[1]; };
}

test("les codes admin ne donnent plus aucun accès", async () => {
  assert.equal((await post(login, { code: "ADMIN-PRINCIPAL-01" })).status, 401);
  assert.equal((await post(codes, { role: "admin", email: "x@exemple.fr" }, ADMIN)).status, 400);
});

test("ADMIN_EMAILS : inscription sans droits admin tant que l'adresse n'est pas confirmée", async (t) => {
  const lastToken = mailbox(t);
  process.env.ADMIN_EMAILS = "associe@exemple.fr";
  const reg = await post(login, { email: "associe@exemple.fr", password: "motdepasse9", action: "register" });
  const j = await reg.json();
  assert.equal(j.role, "member");
  assert.match(j.notice, /lien de confirmation/);
  const cookie = cookieOf(reg);
  assert.equal((await (await get(me, cookie)).json()).role, "member");
  assert.equal((await core.guard(new Request("https://site.test/api/x", { headers: { cookie } }), "admin")).error.status, 403);
  // Un faux jeton ne marche pas, le vrai lien (reçu dans la boîte mail) active l'accès.
  assert.equal((await post(login, { action: "verify-email", token: "0".repeat(48) })).status, 400);
  const token = lastToken();
  assert.ok(token);
  assert.equal((await (await post(login, { action: "verify-email", token })).json()).admin, true);
  assert.equal((await (await get(me, cookie)).json()).role, "admin");
  const again = await post(login, { email: "associe@exemple.fr", password: "motdepasse9" });
  assert.equal((await again.json()).role, "admin");
  assert.match(again.headers.get("set-cookie"), /Max-Age=34560000/); // 400 jours
  delete process.env.ADMIN_EMAILS; delete process.env.RESEND_API_KEY;
});

test("invitation admin : droits ouverts seulement après confirmation, retirés à la révocation", async (t) => {
  const lastToken = mailbox(t);
  assert.equal((await (await post(codes, { action: "admin-grant", email: "nouvel.associe@exemple.fr" }, ADMIN)).json()).existing, false);
  const reg = await post(login, { email: "nouvel.associe@exemple.fr", password: "motdepasse9", action: "register" });
  assert.equal((await reg.json()).role, "member");
  await post(login, { action: "verify-email", token: lastToken() });
  assert.equal((await (await post(login, { email: "nouvel.associe@exemple.fr", password: "motdepasse9" })).json()).role, "admin");
  await post(codes, { action: "admin-revoke", email: "nouvel.associe@exemple.fr" }, ADMIN);
  assert.equal((await (await post(login, { email: "nouvel.associe@exemple.fr", password: "motdepasse9" })).json()).role, "member");
  delete process.env.RESEND_API_KEY;
});

test("compte existant passé admin : confirmation par le lien de réinitialisation aussi acceptée", async () => {
  assert.equal((await post(login, { email: "membre@exemple.fr", password: "motdepasse1", action: "register" })).status, 200);
  await post(codes, { action: "admin-grant", email: "membre@exemple.fr" }, ADMIN);
  assert.equal((await (await post(login, { email: "membre@exemple.fr", password: "motdepasse1" })).json()).role, "member");
  const { link } = await (await post(codes, { action: "reset-link", email: "membre@exemple.fr" }, ADMIN)).json();
  const token = new URL(link).searchParams.get("reset");
  assert.equal((await post(login, { action: "reset-password", token, password: "nouveau-mdp" })).status, 200);
  assert.equal((await (await post(login, { email: "membre@exemple.fr", password: "nouveau-mdp" })).json()).role, "admin");
});

test("mot de passe oublié : message clair sans envoi d'e-mail", async () => {
  const r = await post(login, { action: "reset-request", email: "membre@exemple.fr" });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /jeudecisif\.contact@gmail\.com/);
});

test("mot de passe oublié : un refus de Resend est signalé au lieu d'être ignoré", async (t) => {
  process.env.RESEND_API_KEY = "re_test";
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ message: "refusé" }), { status: 403 }));
  t.mock.method(console, "error", () => {});
  assert.equal((await post(login, { action: "reset-request", email: "membre@exemple.fr" })).status, 502);
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 200 }));
  assert.equal((await post(login, { action: "reset-request", email: "membre@exemple.fr" })).status, 200);
  delete process.env.RESEND_API_KEY;
});

test("compte gratuit : pas d'accès aux paris payants", async () => {
  const libre = await post(login, { email: "gratuit@exemple.fr", password: "motdepasse9", action: "register" });
  assert.equal((await core.guard(new Request("https://site.test/api/x", { headers: { cookie: cookieOf(libre) } }), "vip")).error.status, 403);
});
