/* Tests de sécurité de base (node --test). Aucun appel réseau, aucun stockage Netlify. */
import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SESSION_SECRET = "x".repeat(40);
process.env.ADMIN_CODES = "ADMIN-LONG-CODE-1, court";
delete process.env.SITE_CODE;

const core = await import("../netlify/lib/core.mjs");
const reqWith = (cookie) => new Request("https://site.test/api/x", { headers: cookie ? { cookie } : {} });
const cookieOf = (setCookie) => setCookie.split(";")[0];

test("les codes admin trop courts sont ignorés", () => {
  assert.deepEqual(core.adminCodes(), ["ADMIN-LONG-CODE-1"]);
});

test("pas de code commun par défaut", () => {
  assert.equal(core.siteCode(), "");
});

test("visiteur sans cookie : rôle public, refusé en admin", async () => {
  const pub = await core.guard(reqWith(), "public");
  assert.equal(pub.user.role, "public");
  const adm = await core.guard(reqWith(), "admin");
  assert.equal(adm.error.status, 401);
});

test("session admin valable tant que le code est dans ADMIN_CODES", async () => {
  const c = cookieOf(core.sessionCookie({ role: "admin", code: "Admin 1", at: core.codeTag("ADMIN-LONG-CODE-1") }));
  assert.ok((await core.guard(reqWith(c), "admin")).user);
  process.env.ADMIN_CODES = "UN-AUTRE-CODE-ADMIN";
  assert.equal((await core.guard(reqWith(c), "admin")).error.status, 401);
  process.env.ADMIN_CODES = "ADMIN-LONG-CODE-1";
});

test("ancienne session admin sans empreinte refusée", async () => {
  const c = cookieOf(core.sessionCookie({ role: "admin", code: "Admin" }));
  assert.equal((await core.guard(reqWith(c), "admin")).error.status, 401);
});

test("session membre refusée quand le code commun est retiré", async () => {
  process.env.SITE_CODE = "CODE-COMMUN-LONG";
  const c = cookieOf(core.sessionCookie({ role: "member", code: "Membre", at: core.codeTag("CODE-COMMUN-LONG") }));
  assert.ok((await core.guard(reqWith(c), "vip")).user);
  assert.equal((await core.guard(reqWith(c), "admin")).error.status, 403);
  delete process.env.SITE_CODE;
  assert.equal((await core.guard(reqWith(c), "vip")).error.status, 401);
});

test("cookie falsifié refusé", async () => {
  const c = cookieOf(core.sessionCookie({ role: "member", code: "Membre" }));
  const forged = c.replace(/\.[^.]+$/, ".abc");
  assert.equal((await core.guard(reqWith(forged), "vip")).error.status, 401);
});

test("sans SESSION_SECRET : la partie publique reste accessible", async () => {
  const c = cookieOf(core.sessionCookie({ role: "member", code: "Membre" }));
  const saved = process.env.SESSION_SECRET;
  delete process.env.SESSION_SECRET;
  assert.equal((await core.guard(reqWith(c), "public")).user.role, "public");
  assert.throws(() => core.sign({ a: 1 }));
  process.env.SESSION_SECRET = saved;
});

test("l'IP vient de Netlify, jamais de x-forwarded-for", () => {
  const r = new Request("https://site.test/", { headers: { "x-forwarded-for": "1.2.3.4" } });
  assert.equal(core.clientIp(r), "anon");
});

test("post public d'un pari en attente : ni sélection, ni cote, ni bookmaker", async () => {
  delete process.env.TELEGRAM_VIP;
  const { betPost } = await import("../netlify/lib/com.mjs");
  const p = { id: "1", status: "pending", odd: 1.85, stake: 1, pourquoi: "Raison secrète", legs: [{ sport: "Tennis", league: "ATP Paris", match: "A – B", market: "Victoire A", book: "Winamax", odd: 1.85 }] };
  const post = betPost(p, false);
  for (const txt of [post.tg, post.x]) {
    assert.ok(!txt.includes("Victoire A"));
    assert.ok(!txt.includes("1.85") && !txt.includes("1,85"));
    assert.ok(!txt.includes("Winamax"));
    assert.ok(!txt.includes("Raison secrète"));
  }
  assert.ok(post.x.length <= 280);
  process.env.TELEGRAM_VIP = "1";
  assert.ok(betPost(p, false).tg.includes("Victoire A"));
  assert.ok(!betPost(p, false).x.includes("Victoire A"));
  delete process.env.TELEGRAM_VIP;
});

test("revenir sur le même appareil ne compte pas comme un partage", () => {
  let rec = { dev: "aaaaaaaaaaaaaaaa", switches: [] };
  for (let i = 0; i < 10; i++) rec = { ...rec, switches: core.deviceSwitches(rec, "aaaaaaaaaaaaaaaa") };
  assert.equal(rec.switches.length, 0);
  const first = core.deviceSwitches({ switches: [] }, "aaaaaaaaaaaaaaaa");
  assert.equal(first.length, 0); // première connexion
  let r2 = { dev: "aaaaaaaaaaaaaaaa", switches: [] };
  for (const d of ["bbbbbbbbbbbbbbbb", "aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb", "aaaaaaaaaaaaaaaa"]) r2 = { dev: d, switches: core.deviceSwitches(r2, d) };
  assert.equal(r2.switches.length, 4); // 4 vrais changements : signalé (> 3)
  const old = core.deviceSwitches({ dev: "a", switches: [Date.now() - 8 * 864e5] }, "a");
  assert.equal(old.length, 0); // plus de 7 jours : oublié
});
