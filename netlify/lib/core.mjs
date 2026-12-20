import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { accounts, accountKey } from "./accounts.mjs";

const COOKIE = "tp_s2"; // nouveau nom : les anciennes connexions sont effacées, tout le monde doit retaper le code
const SESSION_HOURS = 12;

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });

/** Clé de signature des sessions : SESSION_SECRET est obligatoire (32 caractères minimum).
    Sans elle, personne ne peut se connecter (aucune clé de secours devinable). */
function secret() {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  throw new Error("Configuration incomplète : ajoute SESSION_SECRET (32 caractères minimum) dans Netlify.");
}

export function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verify(token) {
  if (!token || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  const expected = crypto.createHmac("sha256", secret()).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString());
    return p.exp > Date.now() ? p : null;
  } catch {
    return null;
  }
}

/** Cookie de session du navigateur : effacé à la fermeture du navigateur, et valable 12 h au maximum.
    Le code d'accès est donc redemandé à chaque nouvelle visite. */
/** days : session longue gardée même après fermeture du navigateur (admins : 400 jours, renouvelés à chaque visite). */
export const ADMIN_DAYS = 400;
export function sessionCookie(payload, { days } = {}) {
  const exp = Date.now() + (days ? days * 864e5 : SESSION_HOURS * 3600e3);
  const token = sign({ ...payload, exp });
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict${days ? `; Max-Age=${days * 86400}` : ""}`;
}

export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

function readSession(req) {
  const c = req.headers.get("cookie") || "";
  const m = c.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  try { return verify(m && m[1]); } catch { return null; } // sans SESSION_SECRET : partie publique seulement
}

export const normCode = (c) => String(c || "").trim().toUpperCase();

/** E-mails admin de départ (variable ADMIN_EMAILS, séparés par une virgule). Les autres admins sont donnés depuis la page Admin. */
export const adminEmails = () => String(process.env.ADMIN_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
/** Compte autorisé à devenir admin (ADMIN_EMAILS, rôle donné depuis la page Admin, ou invitation). */
export const adminEligible = (acc) => !!acc && (acc.role === "admin" || !!acc.adminInvited || adminEmails().includes(String(acc.email || "").toLowerCase()));
/** Droits admin effectifs : seulement après confirmation de l'adresse e-mail (lien reçu dans la boîte mail). */
export const isAdminAccount = (acc) => adminEligible(acc) && !!acc.emailVerified;
export function adminCodes() {
  return (process.env.ADMIN_CODES || "")
    .split(",")
    .map(normCode)
    .filter((c) => c.length >= 12); // un code admin trop court se devine : il est ignoré
}

/** Empreinte courte d'un code, gardée dans la session : si le code change dans Netlify, la session tombe. */
export const codeTag = (c) => crypto.createHmac("sha256", secret()).update("tag|" + c).digest("base64url").slice(0, 16);

/** IP du visiteur, fournie par Netlify (non falsifiable, contrairement à x-forwarded-for). */
export const clientIp = (req) => req.headers.get("x-nf-client-connection-ip") || "anon";

/** Après un changement de mot de passe (pwAt), les sessions ouvertes avant sont refusées. */
const samePassword = (s, acc) => !acc?.pwAt || s.pwAt === acc.pwAt;

/** Session valide : admin, ou abonné dont le code est actif et lié à cet appareil. */
export async function getUser(req) {
  const s = readSession(req);
  if (!s) return null;
  if (s.role === "admin") {
    // Admin par compte e-mail : le compte doit toujours avoir le rôle admin.
    if (s.email) { const acc = await accounts().get(accountKey(s.email), { type: "json" }); return isAdminAccount(acc) && samePassword(s, acc) ? s : null; }
    return null; // les anciennes sessions admin par code ne sont plus acceptées : e-mail + mot de passe uniquement
  }
  if (s.email) {
    const rec = await accounts().get(accountKey(s.email), { type: "json" });
    if (!rec || !samePassword(s, rec)) return null;
    if (isAdminAccount(rec)) return { ...s, role: "admin", email: rec.email };
    // Période payée finie : la personne reste connectée, mais redevient membre gratuit (elle peut repayer).
    const premium = !!rec.premium && !(rec.expires && rec.expires < Date.now());
    return { ...s, role: premium ? "vip" : "member", email: rec.email, premium, expires: premium ? rec.expires || null : null };
  }
  if (s.role === "member") return siteCode() && s.at === codeTag(siteCode()) ? s : null; // invalidé si le code du site change ou est retiré
  const rec = await getStore("codes").get(s.code, { type: "json" });
  if (!rec || rec.revoked) return null;
  if (rec.expires && rec.expires < Date.now()) return null;
  if (rec.sid !== s.sid) return null; // le code a été utilisé sur un autre appareil
  return s;
}

/** Partie publique ouverte à tous (scores, classements, résultats). Le reste demande une connexion. */
export const accessOpen = () => true;
/** Code d'accès commun (facultatif, variable SITE_CODE dans Netlify). Vide par défaut : seuls les codes personnels
    (un code = un appareil, filigrane nominatif) donnent accès à l'espace membres. Jamais d'accès admin. */
export const siteCode = () => { const c = normCode(process.env.SITE_CODE); return c.length >= 12 ? c : ""; };

/** role "public" : tout le monde (visiteur non connecté = rôle public). "vip" : connecté (VIP, membre ou admin). "admin" : admins. */
export async function guard(req, role = "vip") {
  const u = await getUser(req);
  if (!u && role === "public") return { user: { role: "public", code: "" } };
  if (!u) return { error: json({ error: role === "admin" ? "Connecte-toi avec ton code admin." : "Réservé aux membres : connecte-toi." }, 401) };
  if (role === "admin" && u.role !== "admin") return { error: json({ error: "Réservé aux admins." }, 403) };
  // Contenu payant : abonnés et admins seulement (un compte gratuit ne suffit pas)
  if (role === "vip" && u.role !== "vip" && u.role !== "admin" && !(u.role === "member" && u.at)) return { error: json({ error: "Réservé aux abonnés : choisis une offre pour accéder aux paris." }, 403) };
  return { user: u };
}

// Lettres et chiffres sans ambiguïté (pas de O/0, I/1)
const ALPHA = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** Code d'accès personnel, ex. TP-7KQM-X3RD. */
export function makeCode() {
  const bytes = crypto.randomBytes(8);
  const chars = [...bytes].map((b) => ALPHA[b % ALPHA.length]).join("");
  return `TP-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export const newId = () => crypto.randomBytes(8).toString("hex");

/** Changements d'appareil des 7 derniers jours, en ajoutant cette connexion si elle vient d'un autre appareil
    que la précédente. Revenir sur le même appareil (même identifiant persistant) ne compte pas. */
export function deviceSwitches(rec, dev, now = Date.now()) {
  const week = now - 7 * 864e5;
  const changed = !!rec.dev && rec.dev !== dev;
  return [...(rec.switches || []).filter((t) => t > week), ...(changed ? [now] : [])].slice(-20);
}

export async function listAll(storeName) {
  const store = getStore(storeName);
  const { blobs } = await store.list();
  const items = await Promise.all(blobs.map((b) => store.get(b.key, { type: "json" })));
  return items.filter(Boolean);
}

export async function readBody(req) {
  try {
    return await req.json();
  } catch {
    return {};
  }
}

export const clip = (v, n = 200) => String(v ?? "").slice(0, n);

/* Nouveau départ des statistiques : la période de test (avant cette date) est archivée, visible seulement en admin,
   et le site l'indique clairement au public. Réglable avec la variable STATS_START (AAAA-MM-JJ). */
export const statsStart = () => (/^\d{4}-\d{2}-\d{2}$/.test(process.env.STATS_START || "") ? process.env.STATS_START : "2026-11-10");
