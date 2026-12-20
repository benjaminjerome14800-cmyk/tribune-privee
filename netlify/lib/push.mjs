import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import { siteCode } from "./core.mjs";

/* Notifications sur le téléphone (Web Push standard, sans service tiers ni compte à créer).
   - Les clés VAPID du site sont créées automatiquement au premier usage et gardées dans le stockage du site.
   - Chaque appareil abonné reçoit les alertes même quand le site est fermé.
   - Messages chiffrés de bout en bout (RFC 8291, aes128gcm) et signés (RFC 8292, VAPID). */

const store = () => getStore("push");
const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");
const hmac = (key, data) => crypto.createHmac("sha256", key).update(data).digest();
const rawPub = (jwk) => Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)]);

export async function vapidKeys() {
  const hit = await store().get("vapid", { type: "json" });
  if (hit?.priv && hit?.pub) return hit;
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const k = { priv: privateKey.export({ format: "jwk" }), pub: b64u(rawPub(publicKey.export({ format: "jwk" }))) };
  await store().setJSON("vapid", k);
  return k;
}

function vapidHeader(endpoint, keys) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const body = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.URL || "https://jeudecisif.com" }));
  const key = crypto.createPrivateKey({ key: keys.priv, format: "jwk" });
  const sig = crypto.sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.pub}`;
}

/** Chiffrement aes128gcm (RFC 8291). Exporté pour être testé. */
export function encrypt(payload, sub, { salt = crypto.randomBytes(16), ecdh = null } = {}) {
  const uaPub = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth);
  const as = ecdh || crypto.createECDH("prime256v1");
  if (!ecdh) as.generateKeys();
  const asPub = as.getPublicKey();
  const shared = as.computeSecret(uaPub);
  const prkKey = hmac(auth, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from("WebPush: info\0"), uaPub, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: aes128gcm\0"), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from("Content-Encoding: nonce\0"), Buffer.from([1])])).subarray(0, 12);
  const c = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const ct = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, ct]);
}

const subKey = (endpoint) => "s:" + crypto.createHash("sha256").update(endpoint).digest("hex").slice(0, 32);

export async function addSub(sub, who = "", role = "") {
  if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error("Abonnement invalide.");
  await store().setJSON(subKey(sub.endpoint), { sub: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }, who, role, at: Date.now() });
}
/** Désabonne un appareil : seulement le sien (même compte ou même code), sauf pour un admin. */
export async function removeSub(endpoint, who = "", admin = false) {
  if (!endpoint) return;
  const rec = await store().get(subKey(endpoint), { type: "json" }).catch(() => null);
  if (!rec || (!admin && String(rec.who || "") !== String(who))) return;
  await store().delete(subKey(endpoint));
}

/** L'appareil a-t-il encore droit aux notifications ? Un code VIP expiré ou révoqué les coupe,
    comme le retrait du code commun pour les membres. Les admins gardent l'accès. */
async function stillAllowed(rec, codes) {
  const who = String(rec.who || "");
  if (rec.role === "admin" || who.startsWith("Admin")) return true;
  if (rec.role === "member" || who === "Membre") return !!siteCode();
  const c = await codes.get(who, { type: "json" }).catch(() => null);
  return !!(c && !c.revoked && (!c.expires || c.expires > Date.now()));
}

/** Envoie une notification à tous les appareils abonnés. Les abonnements expirés ou sans droit sont supprimés. */
export async function pushAll(msg) {
  const keys = await vapidKeys();
  const { blobs } = await store().list({ prefix: "s:" });
  const codes = getStore("codes");
  let sent = 0;
  const body = JSON.stringify(msg).slice(0, 3000);
  await Promise.all(blobs.map(async ({ key }) => {
    const rec = await store().get(key, { type: "json" }); if (!rec?.sub) return;
    if (!(await stillAllowed(rec, codes))) { await store().delete(key).catch(() => {}); return; }
    try {
      const r = await fetch(rec.sub.endpoint, {
        method: "POST",
        headers: { Authorization: vapidHeader(rec.sub.endpoint, keys), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "3600", Urgency: "high" },
        body: encrypt(body, rec.sub),
      });
      if (r.status === 404 || r.status === 410) await store().delete(key);
      else if (r.ok) sent++;
    } catch {}
  }));
  return sent;
}
export async function subCount() { const { blobs } = await store().list({ prefix: "s:" }); return blobs.length; }
