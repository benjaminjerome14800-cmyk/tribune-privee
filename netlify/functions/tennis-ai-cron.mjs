import { aiEnabled } from "../lib/ai.mjs";
import { meta } from "../lib/dates.mjs";
import { combined } from "./tennis.mjs";
import { generateTennisAI } from "../lib/tennis-ai.mjs";

/* Rédaction automatique des analyses IA tennis (matchs du jour + portraits des joueurs), une fois par heure de 7 h à minuit.
   Quand tout est déjà rédigé, le passage s'arrête tout de suite (vérification complète au plus une fois par heure). */
export default async () => {
  if (!aiEnabled()) return;
  const last = await meta().get("tennisAi", { type: "json" });
  const today = new Date().toISOString().slice(0, 10);
  if (last?.date === today && last.pending === 0 && last.t + 3600e3 > Date.now()) return;
  const d = await combined("atp");
  const r = await generateTennisAI(d, 22000);
  await meta().setJSON("tennisAi", { t: Date.now(), ...r });
};

export const config = { schedule: "40 6-22 * * *" }; // une fois par heure : les analyses déjà rédigées restent en cache
