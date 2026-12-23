import test from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "s".repeat(40);
const core = await import("../netlify/lib/core.mjs");
const { accounts, accountKey } = await import("../netlify/lib/accounts.mjs");
const { getStore } = await import("@netlify/blobs");
const login = (await import("../netlify/functions/login.mjs")).default;
const me = (await import("../netlify/functions/me.mjs")).default;

const DAY = 864e5, LONG = 90 * 86400;
const post = (body) => login(new Request("https://site.test/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const get = (cookie) => me(new Request("https://site.test/api/me", { headers: { cookie } }));
const maxAge = (r) => Number((r.headers.get("set-cookie") || "").match(/Max-Age=(\d+)/)?.[1] || 0);
const cookieOf = (r) => r.headers.get("set-cookie").split(";")[0];
const later = (t, ms) => { const now = Date.now(); t.mock.method(Date, "now", () => now + ms); };

test("inscription et connexion : le cookie reste après la fermeture du navigateur", async () => {
  const user = { email: "basile@exemple.fr", password: "motdepasse1" };
  assert.equal(maxAge(await post({ ...user, action: "register" })), LONG);
  assert.equal(maxAge(await post({ ...user, action: "login" })), LONG);
});

test("toujours connecté des semaines plus tard, et prolongé à la visite", async (t) => {
  const cookie = cookieOf(await post({ email: "semaines@exemple.fr", password: "motdepasse1", action: "register" }));
  assert.equal((await get(cookie)).headers.get("set-cookie"), null); // pas de nouveau cookie à chaque page
  later(t, 60 * DAY);
  const r = await get(cookie);
  assert.equal((await r.json()).role, "member");
  assert.equal(maxAge(r), LONG);
  t.mock.restoreAll();
  later(t, 120 * DAY); // au-delà du premier cookie, couvert par le cookie prolongé
  assert.equal((await (await get(cookie)).json()).role, "public");
  assert.equal((await (await get(cookieOf(r))).json()).role, "member");
});

test("une ancienne session courte devient longue à la visite suivante", async () => {
  const email = "ancien@exemple.fr";
  await accounts().setJSON(accountKey(email), { email, premium: false });
  const short = `tp_s2=${core.sign({ role: "member", email, pwAt: 0, exp: Date.now() + 3600e3 })}`;
  assert.equal(maxAge(await get(short)), LONG);
});

test("abonnement expiré : reste connecté, mais perd l'accès payant malgré la session longue", async (t) => {
  const email = "abonne@exemple.fr";
  await accounts().setJSON(accountKey(email), { email, premium: true, expires: Date.now() + 10 * DAY });
  const cookie = core.sessionCookie({ role: "vip", email }).split(";")[0];
  later(t, 11 * DAY);
  const r = await get(cookie), j = await r.json();
  assert.equal(j.role, "member");
  assert.equal(j.premium, false);
  const req = new Request("https://site.test/api/x", { headers: { cookie: cookieOf(r) } });
  assert.equal((await core.guard(req, "vip")).error.status, 403);
});

test("code personnel : session longue, coupée dès que le code est révoqué", async () => {
  const codes = getStore("codes");
  await codes.setJSON("TP-LONG-0001", { code: "TP-LONG-0001" });
  const r = await post({ code: "TP-LONG-0001" });
  assert.equal(maxAge(r), LONG);
  const cookie = cookieOf(r);
  assert.equal((await (await get(cookie)).json()).role, "vip");
  await codes.setJSON("TP-LONG-0001", { ...(await codes.get("TP-LONG-0001", { type: "json" })), revoked: true });
  const off = await get(cookie);
  assert.equal((await off.json()).role, "public");
  assert.equal(off.headers.get("set-cookie"), null);
});
