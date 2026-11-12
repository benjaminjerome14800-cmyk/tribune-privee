import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

const COOKIE = "tp_s2"; // nouveau nom : les anciennes connexions sont effacées, tout le monde doit retaper le code
const SESSION_HOURS = 12;

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });

function secret() {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  // Sans SESSION_SECRET, on dérive une clé à partir des clés privées déjà configurées (jamais visibles côté visiteur).
  const base = (process.env.API_FOOTBALL_KEY || "") + "|" + (process.env.FOOTBALL_DATA_KEY || "") + "|tribune-privee";
  if (base.length < 30) throw new Error("Configuration incomplète : ajoute SESSION_SECRET dans Netlify.");
  return crypto.createHash("sha256").update(base).digest("hex");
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
export function sessionCookie(payload) {
  const exp = Date.now() + SESSION_HOURS * 3600e3;
  const token = sign({ ...payload, exp });
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict`;
}

export const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

function readSession(req) {
  const c = req.headers.get("cookie") || "";
  const m = c.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return verify(m && m[1]);
}

export const normCode = (c) => String(c || "").trim().toUpperCase();

export function adminCodes() {
  return (process.env.ADMIN_CODES || "")
    .split(",")
    .map(normCode)
    .filter(Boolean);
}

/** Session valide : admin, ou abonné dont le code est actif et lié à cet appareil. */
export async function getUser(req) {
  const s = readSession(req);
  if (!s) return null;
  if (s.role === "admin") {
    if (!s.ac) return s; // admin principal (code du site ou ADMIN_CODES)
    // Admin ajouté depuis la page Admin : le code doit toujours exister et ne pas être révoqué.
    const rec = await getStore("codes").get(s.ac, { type: "json" });
    return rec && rec.role === "admin" && !rec.revoked ? s : null;
  }
  if (s.role === "member") return s.v === siteCode().length + ":" + siteCode().slice(-2) ? s : null; // invalidé si le code du site change
  const rec = await getStore("codes").get(s.code, { type: "json" });
  if (!rec || rec.revoked) return null;
  if (rec.expires && rec.expires < Date.now()) return null;
  if (rec.sid !== s.sid) return null; // le code a été utilisé sur un autre appareil
  return s;
}

/** Partie publique ouverte à tous (scores, classements, résultats). Le reste demande une connexion. */
export const accessOpen = () => true;
/** Code d'accès commun du site. Modifiable avec la variable SITE_CODE dans Netlify. */
export const siteCode = () => normCode(process.env.SITE_CODE || "bistoufadams24");

/** role "public" : tout le monde (visiteur non connecté = rôle public). "vip" : connecté (VIP, membre ou admin). "admin" : admins. */
export async function guard(req, role = "vip") {
  const u = await getUser(req);
  if (!u && role === "public") return { user: { role: "public", code: "" } };
  if (!u) return { error: json({ error: role === "admin" ? "Connecte-toi avec ton code admin." : "Réservé aux membres : connecte-toi." }, 401) };
  if (role === "admin" && u.role !== "admin") return { error: json({ error: "Réservé aux admins." }, 403) };
  return { user: u };
}

export const newId = () => crypto.randomBytes(8).toString("hex");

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
