import { getStore } from "@netlify/blobs";
import { comTick } from "../lib/com.mjs";

/* Agent communication : passe toutes les heures de 8 h à minuit (heure de Paris) et fait ce qui est dû
   (programme du jour, bilan du soir, bilan de la semaine le lundi, vérification des comptes). Rien à faire : il s'arrête tout de suite. */
export default async () => {
  try { await comTick(); }
  catch (e) { await getStore("com").setJSON("last", { t: Date.now(), err: String(e.message || e).slice(0, 300) }); }
};

export const config = { schedule: "5 7-22 * * *" };
