import { getStore } from "@netlify/blobs";
import { json, guard } from "../lib/core.mjs";
import { IMAGES } from "../lib/history-images.mjs";

/* Captures des paris (preuves). Les montants sont masqués dans le navigateur de l'admin avant l'envoi :
   l'image d'origine n'est jamais envoyée ni stockée. Le réencodage supprime aussi les métadonnées (EXIF). */

const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX = 4 * 1024 * 1024;

export default async (req) => {
  const url = new URL(req.url);
  const h = url.searchParams.get("h");
  if (h) {
    const { error } = await guard(req);
    if (error) return error;
    const b64 = IMAGES[h];
    if (!b64) return json({ error: "Capture introuvable" }, 404);
    return new Response(Buffer.from(b64, "base64"), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400" } });
  }
  const id = (url.searchParams.get("id") || "").replace(/[^a-f0-9]/gi, "");
  if (!id) return json({ error: "id manquant" }, 400);
  const proofs = getStore("proofs");
  const bets = getStore("bets");

  if (req.method === "GET") {
    const { error } = await guard(req);
    if (error) return error;
    const hit = await proofs.getWithMetadata(id, { type: "arrayBuffer" });
    if (!hit) return json({ error: "Pas de preuve pour ce pari" }, 404);
    return new Response(hit.data, { headers: { "content-type": hit.metadata?.type || "image/jpeg", "cache-control": "private, max-age=86400" } });
  }

  const { error } = await guard(req, "admin");
  if (error) return error;
  const bet = await bets.get(id, { type: "json" });
  if (!bet) return json({ error: "Pari introuvable" }, 404);

  if (req.method === "POST") {
    const type = (req.headers.get("content-type") || "").split(";")[0];
    if (!TYPES.has(type)) return json({ error: "Format d'image non accepté (JPEG, PNG ou WebP)." }, 400);
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > MAX) return json({ error: "Image vide ou trop lourde (4 Mo maximum)." }, 400);
    await proofs.set(id, buf, { metadata: { type } });
    const updated = { ...bet, proofAt: Date.now() };
    await bets.setJSON(id, updated);
    return json({ bet: updated }, 201);
  }

  if (req.method === "DELETE") {
    await proofs.delete(id);
    const { proofAt, ...rest } = bet;
    await bets.setJSON(id, rest);
    return json({ ok: true });
  }

  return json({ error: "Méthode non autorisée" }, 405);
};

export const config = { path: "/api/proof" };
