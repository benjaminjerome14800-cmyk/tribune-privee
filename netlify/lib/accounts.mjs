import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

export const normalizeEmail = (email) => String(email || "").trim().toLowerCase().slice(0, 254);
export const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const accountKey = (email) => crypto.createHash("sha256").update(normalizeEmail(email)).digest("hex");
export const hashPassword = (password, salt = crypto.randomBytes(16).toString("hex")) => {
  const hash = crypto.scryptSync(String(password), salt, 32).toString("hex");
  return { passwordSalt: salt, passwordHash: hash };
};
export const verifyPassword = (password, rec) => {
  const salt = rec?.passwordSalt || rec?.salt, expected = rec?.passwordHash || rec?.hash;
  if (!salt || !expected) return false;
  const got = crypto.scryptSync(String(password), salt, 32).toString("hex");
  return got.length === expected.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
};
// Lecture « strong » : une écriture est visible tout de suite (évite d'appliquer deux fois un même paiement).
export const accounts = () => getStore({ name: "accounts", consistency: "strong" });
