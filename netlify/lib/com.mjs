import { getStore } from "@netlify/blobs";
import { nbaDay } from "./nba.mjs";
import crypto from "node:crypto";
import { analyse, aiEnabled } from "./ai.mjs";
import { todayBriefs } from "./tennis-ai.mjs";
import { combined } from "../functions/tennis.mjs";
import { activeBet, getProposes, proposesSummary } from "./proposes.mjs";

/* Agent communication de Jeu Décisif.
   - Chaque jour : « programme du jour » (matin) et « bilan du soir » ; le lundi en plus, le bilan de la semaine.
   - Rédigé par Claude Haiku à partir des seuls chiffres du site, dans un cadre légal strict (pas de promesse de gain, 18+, message de prévention).
   - Publié tout seul sur Telegram et X dès que leurs clés sont dans Netlify ; pour Instagram et TikTok, le kit (légende, textes des visuels, script vidéo)
     est prêt dans Admin › Agent com, à copier-coller.
   - Vérifie les comptes chaque jour (abonnés Telegram et X) et garde l'historique. */

const store = () => getStore("com");
const SITE = () => process.env.SITE_URL || process.env.URL || "https://jeudecisif.com";
export const PREVENTION = "18+ · Jouer comporte des risques : endettement, dépendance… Appelez le 09 74 75 13 13 (appel non surtaxé).";
const PREV_SHORT = "18+ · Jouer comporte des risques. 09 74 75 13 13";
const parisNow = () => new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Paris" }));
export const parisDate = () => { const d = parisNow(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const COM_SYSTEM = `Tu es le community manager de « Jeu Décisif », un site français d'analyses statistiques de tennis (ATP) et de NBA.
Ton ton : expert, sobre, direct, un peu d'humour de passionné de tennis. Pas d'emojis en excès (3 maximum par texte). Tutoiement.
Règles légales et d'honnêteté, absolues :
- Tu t'appuies UNIQUEMENT sur les données JSON fournies. Aucun chiffre inventé, aucune info extérieure (blessures, rumeurs).
- Jamais de promesse de gain, jamais « sûr », « garanti », « argent facile », « rentable », « gagne de l'argent », jamais d'appel à miser ni de montant d'argent.
- Ne présente jamais le site comme un moyen d'augmenter ses chances de gagner (interdit par le Code de la consommation) : ce sont des analyses statistiques, des opinions.
- Les statistiques sont présentées comme des probabilités, pas des certitudes. Si le bilan est mauvais, tu le dis honnêtement.
- Le contenu ne vise jamais les mineurs et ne présente pas le pari comme un moyen de réussir socialement.
- Tu ne parles pas d'abonnement payant ; l'appel à l'action renvoie vers les résultats publics du site.
- Tu ne donnes jamais le détail d'un pari encore en attente (ni la sélection ni la cote) : ils sont réservés aux membres. Tu peux dire combien il y en a et sur quels matchs. Les paris réglés (gagnés ou perdus) peuvent être cités en entier.
Règles Instagram :
- Légende : la 1re ligne est l'accroche, 125 caractères maximum, sans emoji ni hashtag en tête, avec un chiffre ou un nom. Paragraphes courts séparés par une ligne vide. Une seule demande à la fin : « lien en bio ». Aucun lien dans la légende. 5 hashtags maximum, précis (jamais #viral, #fyp, #foryou).
- Reel : l'accroche se dit en moins de 3 secondes (10 mots maximum), concrète, sans bonjour ni « dans cette vidéo ». Script de 20 à 30 secondes en langage parlé, une idée par phrase, la dernière phrase reprend un mot de l'accroche. Textes à l'écran : 6 mots maximum chacun.
- Visuels du carrousel : couverture de 6 mots maximum, une idée par diapo, 25 mots maximum par diapo.
Réponds UNIQUEMENT avec un objet JSON valide, sans texte autour, de la forme :
{"x":"post X de 230 caractères maximum, lien non compris","telegram":"message Telegram de 500 à 900 caractères, paragraphes courts, listes avec •","instagram":{"legende":"légende Instagram 600 caractères maximum, 5 hashtags maximum sur la dernière ligne","visuels":["texte court de la diapo 1 (couverture)","diapo 2","diapo 3","diapo 4 (lien en bio)"],"alt":"texte alternatif de la couverture, une phrase","reel":{"accroche":"phrase dite des 2 premières secondes","ecran":["texte à l'écran 1 (accroche)","texte 2","texte 3","texte 4"],"script":"script de 20 à 30 secondes, une phrase par ligne"}},"tiktok":{"accroche":"phrase des 2 premières secondes","script":"script de 30 secondes à lire face caméra, phrases courtes","legende":"légende courte avec 3 à 5 hashtags"}}`;

const ASK = {
  matin: "Rédige le « programme du jour » : les matchs ATP et NBA à suivre aujourd'hui, ce que disent nos probabilités, et combien de paris proposés sont déjà en ligne (sans les dévoiler). S'il n'y en a aucun, dis honnêtement qu'on ne propose un pari que si la cote est supérieure à notre estimation, sans jamais présenter cela comme un moyen de gagner. Mets en avant 2 ou 3 matchs maximum, les plus intéressants.",
  soir: "Rédige le « bilan du soir » : ce qui s'est passé aujourd'hui pour nos paris proposés (gagnés, perdus, en attente), avec honnêteté, puis un mot sur demain si les données le permettent. S'il n'y a eu aucun pari, explique qu'on n'en propose que quand la cote est supérieure à notre estimation.",
  semaine: "Rédige le « bilan de la semaine » à partir du bilan des paris proposés : nombre de paris réglés, réussite, rendement sur les mises indicatives, cote moyenne, ce que ça veut dire. Transparence totale, même si c'est négatif. Rappelle notre méthode (on compare nos chances à la meilleure cote française et au consensus des bookmakers, un seul pari par match).",
};

const STATUT = { pending: "en attente", won: "gagné", lost: "perdu", void: "annulé" };
async function dataFor(kind) {
  const date = parisDate();
  const s = await proposesSummary().catch(() => null);
  const bilan = s?.paris ? { depuis: s.since, paris_regles: s.paris, gagnes: s.gagnes, reussite_pct: s.reussite, rendement_pct: s.roi, cote_moyenne: s.cote_moyenne || undefined, dix_derniers: s.forme || undefined } : "aucun pari réglé pour l'instant (nouveau départ des statistiques)";
  if (kind === "semaine") return { periode: "depuis le " + (s?.since || "début du suivi"), bilan_paris_proposes: bilan, derniers_paris_regles: (s?.derniers || []).slice(0, 12), site: SITE() };
  const day = await getProposes(date).catch(() => ({ list: [] }));
  // Paris en attente : réservés aux membres → seulement le match et le type ; paris réglés : tout
  const paris = (day.list || []).filter(activeBet).map((p) => (p.status === "pending"
    ? { statut: "en attente (réservé aux membres, ne pas dévoiler)", type: p.legs.length > 1 ? `combiné de ${p.legs.length}` : "simple", matchs: [...new Set(p.legs.map((l) => l.match))] }
    : { statut: STATUT[p.status] || p.status, sport: [...new Set(p.legs.map((l) => l.sport))].join(" + "), matchs: [...new Set(p.legs.map((l) => l.match))], pari: p.legs.map((l) => l.market).join(" + "), cote: p.odd || p.fair, nos_chances_pct: p.prob, score: p.legs.map((l) => l.result).filter(Boolean).join(" · ") || undefined }));
  let matchs = [];
  try {
    const d = await combined("atp");
    const briefs = await todayBriefs().catch(() => ({}));
    matchs = (d.today || []).filter((m) => (kind === "matin" ? m.st === "scheduled" : true)).slice(0, 14).map((m) => ({
      tournoi: `${m.t} · ${m.r}`, surface: m.s, match: `${m.n1} – ${m.n2}`, statut: m.st === "scheduled" ? "à venir" : m.st === "final" || m.st === "F" ? "terminé" : "en cours",
      score: m.sc || undefined, proba_pct: m.prob != null ? { [m.n1]: m.prob, [m.n2]: 100 - m.prob } : undefined,
      cotes: m.odds ? { [m.n1]: m.odds.o1, [m.n2]: m.odds.o2 } : undefined, en_bref: briefs[m.id]?.brief || undefined,
    }));
  } catch {}
  const nba = await nbaDay(date).catch(() => null);
  return { date, matchs_nba: nba?.games, matchs_atp: matchs, paris_proposes_du_jour: paris, bilan_paris_proposes: bilan, site: SITE() };
}

function parseKit(text) {
  const s = String(text || ""), a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("Réponse illisible de l'IA.");
  const k = JSON.parse(s.slice(a, b + 1));
  if (!k.x || !k.telegram) throw new Error("Kit incomplet.");
  return k;
}
const clean = (t) => String(t || "").replace(/\b(sûr à 100 ?%|garanti[e]?s?|argent facile)\b/gi, "").trim();
/** Légende Instagram : aucun lien (non cliquable), 5 hashtags au plus, pas de hashtag fourre-tout. */
export function igCaption(t) {
  let n = 0;
  return clean(t).replace(/https?:\/\/\S+/g, "").replace(/#(viral|fyp|foryou|explorepage|pourtoi)\b/gi, "").replace(/#[\p{L}\p{N}_]+/gu, (h) => (++n <= 5 ? h : "")).replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

/** Rédige un kit et le publie sur les réseaux branchés. */
export async function runCom(kind, { publish = true } = {}) {
  if (!aiEnabled()) throw new Error("IA non configurée.");
  const date = parisDate();
  const data = await dataFor(kind);
  const { text } = await analyse(null, 0, `${ASK[kind]}\n\nDonnées (JSON) :\n${JSON.stringify(data).slice(0, 12000)}`, "standard", COM_SYSTEM);
  const kit = parseKit(text);
  const link = SITE();
  const out = {
    t: Date.now(), date, kind,
    x: `${clean(kit.x).slice(0, 230)}\n${link}`.slice(0, 280 - 0),
    telegram: `${clean(kit.telegram)}\n\n👉 ${link}\n\n${PREVENTION}`,
    instagram: {
      legende: `${igCaption(kit.instagram?.legende)}\n\n${PREVENTION}`, visuels: (kit.instagram?.visuels || []).map(clean).slice(0, 6), alt: clean(kit.instagram?.alt),
      reel: kit.instagram?.reel ? { accroche: clean(kit.instagram.reel.accroche), ecran: (kit.instagram.reel.ecran || []).map(clean).slice(0, 8), script: clean(kit.instagram.reel.script) } : null,
    },
    tiktok: { accroche: clean(kit.tiktok?.accroche), script: clean(kit.tiktok?.script), legende: `${clean(kit.tiktok?.legende)} · ${PREV_SHORT}` },
    published: {},
  };
  // X : 280 caractères, mention de prévention courte si la place le permet
  if (out.x.length + PREV_SHORT.length + 1 <= 280) out.x = `${out.x}\n${PREV_SHORT}`;
  if (publish) {
    if (telegramOn()) out.published.telegram = await sendTelegram(out.telegram).then((id) => ({ ok: true, id }), (e) => ({ ok: false, err: String(e.message || e).slice(0, 200) }));
    if (xOn()) out.published.x = await postX(out.x).then((id) => ({ ok: true, id }), (e) => ({ ok: false, err: String(e.message || e).slice(0, 200) }));
  }
  await store().setJSON(`kit:${date}:${kind}`, out);
  return out;
}

/* ---------- Telegram (bot gratuit) ---------- */
export const telegramOn = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
async function tg(method, body) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN.trim()}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error("Telegram : " + (j.description || r.status));
  return j.result;
}
async function sendTelegram(text) { const m = await tg("sendMessage", { chat_id: process.env.TELEGRAM_CHAT_ID.trim(), text: text.slice(0, 4000), disable_web_page_preview: false }); return m.message_id; }

/* ---------- X (API officielle, formule gratuite : publication seulement) ---------- */
export const xOn = () => !!(process.env.X_API_KEY && process.env.X_API_SECRET && process.env.X_ACCESS_TOKEN && process.env.X_ACCESS_SECRET);
const pct = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
function oauth(method, url, query = {}) {
  const o = { oauth_consumer_key: process.env.X_API_KEY.trim(), oauth_nonce: crypto.randomBytes(16).toString("hex"), oauth_signature_method: "HMAC-SHA1", oauth_timestamp: String(Math.floor(Date.now() / 1000)), oauth_token: process.env.X_ACCESS_TOKEN.trim(), oauth_version: "1.0" };
  const params = { ...o, ...query };
  const base = [method, pct(url), pct(Object.keys(params).sort().map((k) => `${pct(k)}=${pct(params[k])}`).join("&"))].join("&");
  o.oauth_signature = crypto.createHmac("sha1", `${pct(process.env.X_API_SECRET.trim())}&${pct(process.env.X_ACCESS_SECRET.trim())}`).update(base).digest("base64");
  return "OAuth " + Object.keys(o).sort().map((k) => `${pct(k)}="${pct(o[k])}"`).join(", ");
}
async function postX(text) {
  const url = "https://api.x.com/2/tweets";
  const r = await fetch(url, { method: "POST", headers: { Authorization: oauth("POST", url), "content-type": "application/json" }, body: JSON.stringify({ text }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("X : " + (j.detail || j.title || r.status));
  return j.data?.id;
}

/* ---------- Vérification des comptes ---------- */
export async function checkAccounts() {
  const date = parisDate(), res = { t: Date.now(), date };
  if (telegramOn()) { try { res.telegram = { abonnes: await tg("getChatMemberCount", { chat_id: process.env.TELEGRAM_CHAT_ID.trim() }) }; } catch (e) { res.telegram = { err: String(e.message).slice(0, 160) }; } }
  if (xOn()) {
    try {
      const url = "https://api.x.com/2/users/me", q = { "user.fields": "public_metrics" };
      const r = await fetch(`${url}?user.fields=public_metrics`, { headers: { Authorization: oauth("GET", url, q) } });
      const j = await r.json().catch(() => ({}));
      res.x = r.ok ? { compte: j.data?.username, abonnes: j.data?.public_metrics?.followers_count } : { err: "X : " + (j.detail || j.title || r.status) + " (la formule gratuite de X peut refuser cette lecture)" };
    } catch (e) { res.x = { err: String(e.message).slice(0, 160) }; }
  }
  await store().setJSON(`acc:${date}`, res);
  return res;
}

/** Tableau de bord de l'agent : kits des 7 derniers jours, publications, évolution des abonnés. */
export async function comStatus() {
  const { blobs } = await store().list();
  const keys = blobs.map((b) => b.key).sort().reverse();
  const kits = [];
  for (const k of keys.filter((k) => k.startsWith("kit:")).slice(0, 12)) kits.push(await store().get(k, { type: "json" }));
  const acc = [];
  for (const k of keys.filter((k) => k.startsWith("acc:")).slice(0, 14)) acc.push(await store().get(k, { type: "json" }));
  return { channels: { telegram: telegramOn(), x: xOn() }, kits: kits.filter(Boolean), comptes: acc.filter(Boolean), posts: await recentPosts(), last: await store().get("last", { type: "json" }) };
}

/** Ce qu'il reste à faire maintenant (heure de Paris) : programme dès 8 h, bilan dès 21 h 30, bilan de la semaine le lundi. */
export async function comTick() {
  const now = parisNow(), h = now.getHours() + now.getMinutes() / 60, date = parisDate(), done = [];
  const has = async (kind) => !!(await store().get(`kit:${date}:${kind}`));
  if (h >= 8 && h < 21.5 && !(await has("matin"))) { await runCom("matin"); done.push("matin"); }
  if (h >= 21.5 && !(await has("soir"))) { await runCom("soir"); done.push("soir"); }
  if (now.getDay() === 1 && h >= 10 && !(await has("semaine"))) { await runCom("semaine"); done.push("semaine"); }
  if (!(await store().get(`acc:${date}`)) && (telegramOn() || xOn())) { await checkAccounts(); done.push("comptes"); }
  try { const y = new Date(Date.now() - 864e5).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }); if (await postBets([y, date])) done.push("posts"); } catch {}
  await store().setJSON("last", { t: Date.now(), done });
  return done;
}


/* ---------- Un post par pari (format court), puis le résultat ✅ / ✖️ ---------- */
const pctTxt = (x) => String(x).replace(".", ",") + " %";
const oTxt = (o, known) => (known ? "@" + Number(o).toFixed(2) : "cote mini " + Number(o).toFixed(2));
function betLines(p, withMarks) {
  const mk = (st) => (!withMarks ? "" : st === "won" ? " ✅" : st === "lost" ? " ✖️" : st === "void" ? " (annulé)" : "");
  const bk = (l) => (l.book ? ` – ${l.book}` : "");
  if (p.ladder) return p.legs.map((l) => `▪️ ${l.market} ${oTxt(l.odd || l.fair, !!l.odd)} (${pctTxt(l.stake)})${bk(l)}${mk(l.status)}`);
  if (p.legs.length === 1) return [`▪️ ${p.legs[0].market} ${oTxt(p.odd || p.fair, !!p.odd)} (${pctTxt(p.stake || 1)})${bk(p.legs[0])}${mk(p.status)}`];
  return [...p.legs.map((l) => `▪️ ${l.market}${mk(l.status)}`), `Combiné ${oTxt(p.odd || p.fair, !!p.odd)} (${pctTxt(p.stake || 1)})${mk(p.status)}`];
}
/* Canal Telegram réservé aux abonnés (TELEGRAM_VIP=1 dans Netlify) : le pari est publié en entier.
   Par défaut le canal est considéré comme public : un pari en attente n'y est annoncé que par une accroche,
   sans sélection, cote ni bookmaker (le contenu payant reste dans l'espace membres). */
const telegramVip = () => process.env.TELEGRAM_VIP === "1";
/* Publication pari par pari sur X : désactivée par défaut (chaque post avec lien est facturé par X). X_POST_BETS=1 pour l'activer. */
const xBets = () => process.env.X_POST_BETS === "1";
export function betPost(p, result) {
  const tag = [...new Set(p.legs.map((l) => (l.sport === "Tennis" ? "#Tennis 🎾" : "#NBA 🏀")))].join(" ");
  const where = [...new Set(p.legs.map((l) => l.league).filter(Boolean))].slice(0, 1).join("");
  const head = `${tag}${where ? " · " + where : ""}`;
  const match = [...new Set(p.legs.map((l) => l.match))].join(" · ");
  const link = `${SITE()}/#proposes`;
  const tail = `\n\n${link}\n${PREV_SHORT}`;
  const fit = (x) => (x.length + tail.length > 280 ? x.slice(0, 280 - tail.length - 1).replace(/\s+\S*$/, "") + "…" : x) + tail;
  if (!result) {
    // Pari en attente : accroche seulement (aucune sélection, cote, mise ni bookmaker)
    const teaser = `${head}\n${match}\n\nNouveau pari proposé sur ce match, ${p.offert ? "offert sur l'accueil du site" : "réservé aux membres"}. Le résultat sera publié ici, gagné ou perdu.`;
    const full = `${head}\n${match}\n\n${betLines(p, false).join("\n")}\n\n${p.pourquoi || ""}`.trim();
    return { tg: `${telegramVip() ? full : teaser}\n\n📊 ${link}\n\n${PREVENTION}`, x: fit(teaser) };
  }
  const lines = betLines(p, true).join("\n");
  const why = p.status === "won" || (p.ladder && p.legs.some((l) => l.status === "won")) ? "Validé. Le détail et notre bilan complet sont sur le site." : "Pas passé cette fois. Tout est suivi et affiché sur le site, gagné comme perdu.";
  return { tg: `${head}\n${match}\n\n${lines}\n\n${why}\n\n📊 ${link}\n\n${PREVENTION}`, x: fit(`${head}\n\n${lines}\n\n${why}`) };
}
async function publishPost(kind, p, post) {
  const res = { t: Date.now(), kind, id: p.id, text: post.tg, x: post.x, published: {} };
  if (telegramOn()) res.published.telegram = await sendTelegram(post.tg).then((id) => ({ ok: true, id }), (e) => ({ ok: false, err: String(e.message || e).slice(0, 160) }));
  if (xOn() && xBets()) res.published.x = await postX(post.x).then((id) => ({ ok: true, id }), (e) => ({ ok: false, err: String(e.message || e).slice(0, 160) }));
  const k = `posts:${parisDate()}`;
  const list = (await store().get(k, { type: "json" })) || [];
  list.unshift(res); await store().setJSON(k, list.slice(0, 40));
}
/** Publie chaque nouveau pari proposé, et le résultat de chaque pari réglé (une seule fois chacun). */
export async function postBets(dates) {
  const done = (await store().get("posted", { type: "json" })) || {};
  let n = 0;
  for (const date of dates) {
    for (const p of (await getProposes(date)).list || []) {
      if (!activeBet(p)) continue;
      if (!done["b:" + p.id] && p.status === "pending") { await publishPost("pari", p, betPost(p, false)); done["b:" + p.id] = Date.now(); n++; }
      if (done["b:" + p.id] && !done["r:" + p.id] && p.status !== "pending" && p.status !== "void") { await publishPost("resultat", p, betPost(p, true)); done["r:" + p.id] = Date.now(); n++; }
    }
  }
  const keep = Object.entries(done).filter(([, t]) => t > Date.now() - 10 * 864e5);
  if (n) await store().setJSON("posted", Object.fromEntries(keep));
  return n;
}
export async function recentPosts() { return (await store().get(`posts:${parisDate()}`, { type: "json" })) || []; }
