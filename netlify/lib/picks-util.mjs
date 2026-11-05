import crypto from "node:crypto";
export { meta } from "./football.mjs";
export const newIdSafe = () => crypto.randomBytes(8).toString("hex");
