import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

export const normalizeEmail = (email) => String(email || "").trim().toLowerCase().slice(0, 254);
export const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export const accountKey = (email) => crypto.createHash("sha256").update(normalizeEmail(email)).digest("hex");
export const hashPassword = (password, salt = crypto.randomBytes(16).toString("hex")) => {
  const hash = crypto.scryptSync(String(password), salt, 32).toString("hex");
  return { salt, hash };
};
export const verifyPassword = (password, rec) => {
  if (!rec?.passwordHash || !rec?.passwordSalt) return false;
  const got = crypto.scryptSync(String(password), rec.passwordSalt, 32).toString("hex");
  return got.length === rec.passwordHash.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(rec.passwordHash));
};
export const accounts = () => getStore("accounts");
