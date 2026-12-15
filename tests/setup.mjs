import { register } from "node:module";
register("./blobs-loader.mjs", import.meta.url);
// Aucun appel réel ne doit être déclenché par les clés présentes sur le poste.
for (const key of ["GROQ_API_KEY","ANTHROPIC_API_KEY","BALLDONTLIE_KEY","ODDS_API_KEY","ODDSPAPI_KEY","CONF_ONLY","TELEGRAM_VIP"]) delete process.env[key];
