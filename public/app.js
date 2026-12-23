"use strict";
/* Jeu Décisif — interface. Toutes les données viennent des fonctions /api/*. */

const S = {
  me: null, view: "direct", param: null,
  live: null, offset: 0, standings: null, aiCache: {},
  tour: "atp", tTab: "jour", tennis: {}, tPlayer: {}, tSearch: "", h2h: { a: "", b: "", res: null },
  bets: null, cat: "safe", codes: null, fl: "all", alFilter: "all", tours: null, tourDetail: {},
  loading: {}, errors: {},
};
const LABEL = { safe: "Safe", medium: "Fun", fun: "Ultra fun", live: "Direct" };
const TABS = { safe: "Safe", medium: "Fun", fun: "Ultra fun", match: "Pari du match", live: "Direct" };
const STATUS = { pending: ["En cours", "st-pending"], won: ["Gagné", "st-won"], lost: ["Perdu", "st-lost"], void: ["Remboursé", "st-void"] };
const SURF_FR = { Hard: "Dur", Clay: "Terre battue", Grass: "Gazon", Carpet: "Moquette" };

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const initials = (n) => String(n || "?").split(/[\s.\-]+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 45% 36%)`; };
const tz = { timeZone: "Europe/Paris" };
const fmtDay = (d) => new Date(d).toLocaleDateString("fr-FR", { ...tz, day: "2-digit", month: "2-digit" });
const fmtLong = (d) => new Date(d + (d.length === 10 ? "T12:00:00Z" : "")).toLocaleDateString("fr-FR", { ...tz, weekday: "long", day: "numeric", month: "long" });
const fmtTime = (d) => new Date(d).toLocaleTimeString("fr-FR", { ...tz, hour: "2-digit", minute: "2-digit" });
const ymdToFr = (s) => s ? `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}` : "";
const parisToday = () => new Intl.DateTimeFormat("fr-CA", tz).format(new Date());
const shiftDay = (s, n) => { const d = new Date(s + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const sign = (n) => (n > 0 ? "+" : "") + n.toFixed(2);

async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: "same-origin", headers: { "content-type": "application/json" }, ...opts });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { showGate(j.error, true); throw new Error(j.error || "Connexion requise"); }
  if (!r.ok) throw new Error(j.error || `Erreur ${r.status}`);
  return j;
}

/* ---------- Visuels ---------- */
const photoOf = p => p?.photo;
const avatar = (p, cls = "") => photoOf(p) && S.me?.showMedia
  ? `<img class="avatar ${cls}" src="${esc(photoOf(p))}" alt="${esc(p.name || "")}" data-ini="${esc(initials(p?.name))}" data-bg="${esc(hue(p?.name))}" loading="lazy" referrerpolicy="no-referrer">`
  : `<span class="avatar avatar-fb ${cls}" style="background:${hue(p?.name)}">${esc(initials(p?.name))}</span>`;
const form = (s) => `<span class="form">${[...(s || "")].map((c) => `<i class="${c}">${c}</i>`).join("")}</span>`;
const kpi = (v, l, gold) => `<div class="kpi ${gold ? "gold" : ""}"><b>${esc(v)}</b><small>${esc(l)}</small></div>`;
const rt = (v) => v == null ? `<span class="rt lo">–</span>` : `<span class="rt ${v >= 7.2 ? "hi" : v >= 6.7 ? "mid" : "lo"}">${Number(v).toFixed(1)}</span>`;
const skel = (n = 3) => Array(n).fill('<div class="skel"></div>').join("");
const empty = (t, s = "") => `<div class="empty"><b>${esc(t)}</b>${s ? `<span>${esc(s)}</span>` : ""}</div>`;
const errBox = (key) => S.errors[key] ? `<div class="errbox">${esc(S.errors[key])}</div>` : "";

function vsRows(rows, hLabel, aLabel) {
  return `<div class="vs"><div class="vs-legend"><span class="h">${esc(hLabel)}</span><span class="a">${esc(aLabel)}</span></div>
  ${rows.filter(([, h, a]) => h != null || a != null).map(([label, h, a, unit = ""]) => {
    const hv = Number(h) || 0, av = Number(a) || 0, max = Math.max(hv, av, 0.0001);
    return `<div class="vs-row"><div class="lbl">${esc(label)}</div><span class="v">${h ?? "–"}${unit}</span><div class="vs-track"><span><i class="h" style="width:${(hv / max) * 100}%"></i></span><span><i class="a" style="width:${(av / max) * 100}%"></i></span></div><span class="v">${a ?? "–"}${unit}</span></div>`;
  }).join("")}</div>`;
}
function bars(rows, unit = "%") {
  const vals = rows.map((r) => r[1]).filter((v) => v != null);
  const max = Math.max(...vals, 0);
  return `<div class="bars">${rows.map(([k, v, cls]) => `<div class="bar ${v === max && vals.length > 1 ? "best" : ""}"><span>${esc(k)}</span><div class="track"><div class="fill ${cls || ""}" style="width:${v == null ? 0 : Math.min(100, v)}%"></div></div><output>${v == null ? "–" : v + unit}</output></div>`).join("")}</div>`;
}
function spark(values) {
  const v = values.filter((x) => x != null);
  if (v.length < 2) return "";
  const w = 300, h = 56, min = Math.min(...v, 6), max = Math.max(...v, 8);
  const pts = v.map((x, i) => [(i / (v.length - 1)) * (w - 12) + 6, h - 8 - ((x - min) / (max - min || 1)) * (h - 16)]);
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const last = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-label="Évolution des notes"><path d="${d} L${last[0]} ${h} L6 ${h} Z" fill="var(--gold-soft)"/><path d="${d}" fill="none" stroke="var(--gold)" stroke-width="2"/><circle cx="${last[0]}" cy="${last[1]}" r="4" fill="var(--gold)"/></svg>`;
}

/* ---------- Navigation ---------- */
const I = {
  live: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7"/></svg>',
  day: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/></svg>',
  table: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h16"/><path d="M8 4v16"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  ball: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M5.5 5.5c4 2 9 2 13 0M5.5 18.5c4-2 9-2 13 0"/></svg>',
  ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 8a2 2 0 0 0 0 4v4h18v-4a2 2 0 0 1 0-4V4H3z"/><path d="M13 4v16"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-8-5-8-11a5 5 0 0 1 8-4 5 5 0 0 1 8 4c0 6-8 11-8 11z"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l1.8 4.6L18 9.5l-4.2 1.9L12 16l-1.8-4.6L6 9.5l4.2-1.9z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>',
  cog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
};
const NAV = [
  ["Nos paris"], ["proposes", "Paris du jour", I.ticket],
  ["NBA"], ["joueurs", "Joueurs NBA", I.chart], ["direct", "Matchs et scores", I.live], ["classements", "Classements", I.table],
  ["Tennis"], ["tennis", "Matchs du jour", I.ball], ["tournois", "Tournois", I.table],
  ["Suivi"], ["bilan", "Nos résultats", I.table], ["risques", "Jeu responsable", I.heart],
  ["Admin"], ["admin", "Espace admin", I.cog], ["resultats", "Bilan des paris", I.table],
];
function renderNav() {
  const liveCount = S.live?.games.filter(g => g.status === "live").length;
  const top = S.view.split("-")[0];
  const cur = top;
  const navList = isPublic()
    ? [["Jeu Décisif"], ["accueil", "Accueil", I.spark], ["vip", "Espace membres", I.ticket], ["Tennis"], ["tennis", "Matchs du jour", I.ball], ["tournois", "Tournois", I.table], ["NBA"], ["direct", "Matchs et scores", I.live], ["classements", "Classements", I.table], ["Suivi"], ["bilan", "Nos résultats", I.table], ["risques", "Jeu responsable", I.heart]]
    : NAV.filter((n) => !["Admin", "admin", "resultats"].includes(n[0]) || S.me?.role === "admin");
  const gcls = (g) => (/tennis/i.test(g) ? "g-tennis" : /nba/i.test(g) ? "g-nba" : "g-values");
  const groups = []; for (const n of navList) { if (n.length === 1) groups.push({ name: n[0], items: [] }); else (groups[groups.length - 1] || groups[groups.push({ name: "", items: [] }) - 1]).items.push(n); }
  const curG = groups.find((g) => g.items.some((n) => n[0] === cur)) || groups[0];
  $("#nav").innerHTML = groups.map((g) => `${g.name ? `<div class="nav-group ${gcls(g.name)}">${g.name}</div>` : ""}${g.items.map((n) =>
    `<a class="nav-item ${g === curG ? "cur-g" : ""}" href="#${n[0]}" ${cur === n[0] ? 'aria-current="page"' : ""}>${n[2]}<span>${n[1]}</span>${n[0] === "direct" && liveCount ? `<span class="count">${liveCount}</span>` : ""}</a>`).join("")}`).join("");
  let sw = $("#sportsw"); if (!sw) { sw = document.createElement("div"); sw.id = "sportsw"; sw.className = "sportsw"; sw.setAttribute("role", "navigation"); sw.setAttribute("aria-label", "Rubriques"); $("#nav").before(sw); }
  sw.innerHTML = groups.filter((g) => g.name && g.items.length).map((g) => `<a class="${gcls(g.name)}" href="#${g.items[0][0]}" aria-current="${g === curG}">${esc(g.name)}</a>`).join("");
  $("#side-bottom").innerHTML = `
  ${S.me?.role === "public" ? `<button class="btn ghost" id="login-btn" type="button">Connexion</button>` : S.me?.role === "member" ? `<button class="btn ghost" id="login-btn" type="button">Connexion admin</button>` : ""}${S.me && S.me.role !== "public" ? `<button class="btn ghost" id="logout" type="button">Déconnexion</button>` : ""}`;
}

function parseHash() {
  let h; try { h=decodeURIComponent(location.hash.slice(1)) } catch {h="accueil"} h=h || (S.me?.role === "public" ? "accueil" : "proposes");
  const [view, ...rest] = h.split("-");
  return { view, param: rest.join("-") };
}
/* Partie publique : le minimum (scores, classements, équipes, résultats). Tout le reste demande une connexion. */
const PUBLIC_VIEWS = new Set(["accueil", "direct", "classements", "tennis", "tournois", "bilan", "risques", "legal", "vip", "merci"]);
const isPublic = () => S.me?.role === "public";
function route() {
  if (!S.me) return;
  const { view, param } = parseHash();
  S.view = Object.hasOwn(VIEWS,view) ? view : isPublic() ? "accueil" : "proposes";
  S.param = param; if(S.view==="direct" && S.offset!==0 && lastView!=="direct"){S.offset=0;S.live=null;}
  if (S.view === "resultats" && S.me?.role !== "admin") S.view = isPublic() ? "accueil" : "proposes";
  if (isPublic() && !PUBLIC_VIEWS.has(S.view)) { S.locked = S.view; S.view = "vip"; } else S.locked = null;
  if (S.view === "admin" && S.me.role !== "admin") { location.hash = "direct"; return; }
  render(); window.scrollTo(0, 0);
  LOADERS[S.view]?.();
  if (!isPublic() && S.me?.email) fetch("/api/me", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ view: S.view }) }).catch(() => {});
}
window.addEventListener("hashchange", route);

/* ---------- Illustrations des en-têtes (dessins maison, par rubrique) ---------- */
const SPORT_OF = { accueil: "tennis", vip: "values", merci: "values", bilan: "values", risques: "values", legal: "values", admin: "values", tennis: "tennis", tournois: "tennis", direct: "nba", classements: "nba", proposes: "values", paris: "values" };
const ART = {
  tennis: `<svg viewBox="0 0 360 200" aria-hidden="true"><defs><linearGradient id="gc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A74E0"/><stop offset="1" stop-color="#2C52C0"/></linearGradient></defs>
    <path d="M70 196 L130 40 L300 40 L360 196 Z" fill="url(#gc)"/>
    <g fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" opacity=".95"><path d="M70 196 L130 40 L300 40 L360 196 Z"/><path d="M92 196 L146 40 M338 196 L284 40"/><path d="M113 118 L317 118"/><path d="M134 66 L296 66"/><path d="M215 66 L215 118"/><path d="M215 118 L215 196"/></g>
    <g><path d="M96 104 L334 104" stroke="#2b2b2b" stroke-width="3"/><path d="M96 104 L96 86 L334 86 L334 104" fill="none" stroke="#f4f1ea" stroke-width="2"/><path d="M100 88 L330 88" stroke="#000" stroke-opacity=".25" stroke-width="14" stroke-dasharray="2 4"/></g>
    <path class="traj" d="M60 150 Q170 -10 268 78" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="3 7" opacity=".8"/>
    <g class="ball"><circle cx="268" cy="78" r="11" fill="#d7f04b"/><path d="M259 72 Q268 80 277 72 M259 85 Q268 77 277 85" stroke="#fff" stroke-width="1.8" fill="none"/></g></svg>`,
  nba: `<svg viewBox="0 0 360 200" aria-hidden="true"><g transform="rotate(-25 225 102)" stroke="#352034" stroke-width="5"><circle cx="225" cy="102" r="78" fill="#fa853b"/><path fill="none" d="M225 24V180M147 102H303M169 48Q248 102 169 156M281 48Q202 102 281 156"/></g></svg>`,
  values: `<svg viewBox="0 0 360 200" aria-hidden="true">
    <g transform="rotate(-8 230 110)"><rect x="120" y="40" width="210" height="120" rx="14" fill="#fff" stroke="#e1d6bf" stroke-width="2"/><path d="M120 92 h210" stroke="#e1d6bf" stroke-dasharray="6 6" stroke-width="2"/><circle cx="120" cy="92" r="9" fill="var(--bg,#f5f2ea)"/><circle cx="330" cy="92" r="9" fill="var(--bg,#f5f2ea)"/>
    <rect x="140" y="56" width="90" height="10" rx="5" fill="#1f6b3a"/><rect x="140" y="72" width="60" height="8" rx="4" fill="#d2cab8"/><text x="312" y="76" text-anchor="end" font-family="Big Shoulders Display,Impact,sans-serif" font-weight="700" font-size="22" fill="#c4572a">2,35</text>
    <path class="line" d="M140 146 L176 128 L204 136 L240 112 L272 118 L312 102" fill="none" stroke="#1f6b3a" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="312" cy="102" r="6" fill="#1f6b3a"/></g>
    <g class="spark" fill="#e3b341"><path d="M80 50 l4 10 10 4 -10 4 -4 10 -4 -10 -10 -4 10 -4Z"/><path d="M96 140 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3Z"/><path d="M345 30 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3Z"/></g></svg>`,
};
let lastView = "";
function decorate() {
  const sp = SPORT_OF[S.view] || "";
  const v = $("#view");
  if (S.view !== lastView) { lastView = S.view; v.classList.add("enter"); setTimeout(() => v.classList.remove("enter"), 700); }
  document.body.dataset.sport = sp;
  const h = document.querySelector("#view .head");
  if (h && ART[sp] && !h.querySelector(".hero-art")) { h.classList.add("hero", "hero-" + sp); h.insertAdjacentHTML("beforeend", `<div class="hero-art">${ART[sp]}</div>`); }
}
function render() {
  if (!S.me) return;
  renderNav();
  // On garde ouverts les blocs « Analyse complète » que le lecteur a ouverts (mise à jour automatique)
  document.title=(S.view==="accueil"?"Tennis ATP et NBA":({direct:"NBA en direct",tennis:"Tennis",vip:"Espace membres",joueurs:"Joueurs NBA",resultats:"Bilan des paris",bilan:"Nos résultats",classements:"Classements NBA",tournois:"Tournois",legal:"Mentions légales",risques:"Jeu responsable"})[S.view]||"Espace personnel")+" · Jeu Décisif";
  const open = S.view === lastView ? [...document.querySelectorAll("#view details")].map((d) => d.open) : [];
  $("#view").innerHTML = VIEWS[S.view]();
  if (open.length) document.querySelectorAll("#view details").forEach((d, i) => { if (open[i]) d.open = true; });
  decorate();
}

async function load(key, fn, quiet) {
  if (S.loading[key]) return;
  S.loading[key] = true; S.errors[key] = null;
  if (!quiet) render();
  try { await fn(); } catch (e) { S.errors[key] = e.message; }
  S.loading[key] = false; render();
}

/* ---------- Démarrage ---------- */
function showGate(msg, closable = false) {
  document.body.classList.add("locked"); $("#gate").hidden = false; $("#gate-close").hidden = !closable;
  $("#gate-err").textContent = msg || "";
  setTimeout(() => $("#email").focus(), 50);
}
$("#gate-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.submitter || e.target.querySelector("button[type=submit]"); btn.disabled = true; $("#gate-err").textContent = "";
  try {
    const payload = { email: $("#email").value, password: $("#password").value, action: btn.dataset.auth || "login" };
    const r = await fetch("/api/login", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Connexion impossible");
    $("#password").value = ""; S.bets = null; S.tennis = {}; S.live = null; await boot(); if (S.view === "vip") location.hash = S.locked || "tennis";
    if (j.notice) flash(j.notice);
  } catch (err) { $("#gate-err").textContent = err.message; }
  btn.disabled = false;
});
$("#forgot-password").addEventListener("click", async () => {
  $("#gate").hidden = true; // sinon la fenêtre s'ouvre derrière l'écran de connexion et rien n'est cliquable
  openModal(`<form id="forgot-form" class="pay-modal"><button class="modal-x" type="button" data-close aria-label="Fermer">×</button><span class="eyebrow">Récupération du compte</span><h2>Réinitialiser ton mot de passe</h2><p>Entre l’adresse de ton compte. Si elle existe, tu recevras un lien valable 30 minutes.</p><label for="forgot-email">E-mail</label><input id="forgot-email" type="email" required autocomplete="email" placeholder="vous@email.com"><button class="btn" type="submit">Envoyer le lien</button><div class="err" id="forgot-err" aria-live="polite"></div></form>`);
});

let verifyMsg = "";
async function boot() {
  const verify = new URLSearchParams(location.search).get("verify");
  if (verify) {
    history.replaceState({}, "", location.pathname + location.hash);
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "verify-email", token: verify }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    verifyMsg = r && r.ok ? (j.admin ? "Adresse confirmée : ton accès admin est activé. Connecte-toi si ce n'est pas déjà fait." : "Adresse confirmée.") : (j.error || "Lien de confirmation invalide.");
  }
  try { S.me = await api("/api/me"); } catch { S.me = { role: "public", code: "", showMedia: true, liveRefresh: 1800 }; }
  $("#gate").hidden = true; document.body.classList.remove("locked");
  document.body.classList.toggle("public", S.me.role === "public");
  if (S.me.telegram) { $("#gate-tg").href = S.me.telegram; $("#gate-tg").hidden = false; }
  document.body.classList.toggle("prem", S.me.role === "vip");
  if (S.me.role === "vip" || S.me.role === "member") {
    // Ne jamais intégrer de code d’accès au filigrane.
    // E-mail masqué (a•••@gmail.com) : permet de savoir d'où vient une capture qui circule, sans exposer l'adresse complète.
    const em = String(S.me.email || ""), at = em.indexOf("@");
    const who = at > 0 ? `${em[0]}•••${em.slice(at)}` : "Espace membre";
    const stamp = `Jeu Décisif · ${who} · ${new Date().toLocaleDateString("fr-FR")}`;
    $("#mark").innerHTML = Array(140).fill(`<span>${esc(stamp)}</span>`).join("");
  } else $("#mark").innerHTML = "";
  route();
  if (verifyMsg) {
    if (S.me.role === "public") showGate(verifyMsg, true);
    else openModal(`<div class="pay-modal"><button class="modal-x" type="button" data-close aria-label="Fermer">×</button><span class="eyebrow">Sécurité du compte</span><h2>${S.me.role === "admin" ? "Accès admin activé" : "Confirmation"}</h2><p>${esc(verifyMsg)}</p><button class="btn" type="button" data-close>OK</button></div>`);
    verifyMsg = "";
  }
  const reset = new URLSearchParams(location.search).get("reset");
  if (reset) openModal(`<form id="reset-form" class="pay-modal"><button class="modal-x" type="button" data-close aria-label="Fermer">×</button><span class="eyebrow">Sécurité du compte</span><h2>Nouveau mot de passe</h2><p>Choisis un nouveau mot de passe d’au moins 8 caractères.</p><label for="reset-password">Nouveau mot de passe</label><input id="reset-password" type="password" minlength="8" required autocomplete="new-password"><label for="reset-password2">Confirmer</label><input id="reset-password2" type="password" minlength="8" required autocomplete="new-password"><button class="btn" type="submit">Enregistrer le mot de passe</button><div class="err" id="reset-err" aria-live="polite"></div></form>`);
}
let lastLive = 0, lastTennis = Date.now(), lastTLive = 0, tLiveBusy = false;
/* Tennis en direct : on ne récupère que l'état et le score des matchs (réponse légère), et on ne redessine que si quelque chose a changé. */
async function pollTennisLive() {
  const d = S.tennis.atp;
  if (tLiveBusy || !d?.today) return;
  tLiveBusy = true;
  try {
    const r = await api("/api/tennis?live=1");
    const by = Object.fromEntries((r.matches || []).map((m) => [String(m.id), m]));
    let changed = false, reload = false;
    for (const row of d.today) {
      const m = by[String(row.id)]; if (!m) continue;
      const sig = (x) => JSON.stringify([x.st, x.sc, x.sets, x.gs, x.srv, x.w, x.d]);
      if (sig(row) === sig(m)) continue;
      if (row.st !== m.st) reload = true; // début ou fin de match : la liste et les chances sont recalculées
      Object.assign(row, m, { day: m.d ? new Intl.DateTimeFormat("fr-CA", tz).format(new Date(m.d)) : row.day });
      changed = true;
    }
    const known = new Set(d.today.map((x) => String(x.id)));
    if ((r.matches || []).some((m) => m.st !== "final" && !known.has(String(m.id)))) reload = true; // nouveaux matchs programmés
    S.tLiveAt = r.at || Date.now();
    if (reload) { lastTennis = Date.now(); load("tnatp", async () => { S.tennis.atp = await api("/api/tennis?tour=atp"); }, true); }
    else if ((S.view === "accueil" || (S.view === "tennis" && S.tTab === "jour")) && !document.querySelector("#modal:not([hidden])")) { const y = window.scrollY; render(); window.scrollTo(0, y); }
  } catch {}
  tLiveBusy = false;
}
setInterval(() => {
  if (document.hidden || !S.me) return;
  const every = Math.max(20, S.live?.refresh || S.me.liveRefresh || 60) * 1000;
  if (S.view === "direct" && Date.now() - lastLive > every) { lastLive = Date.now(); loadLive(true); }
  if ((S.view === "accueil" || (S.view === "tennis" && S.tTab === "jour")) && !(S.param || "").includes("~")) {
    if (S.view === "accueil") S.tour = "atp";
    const d = S.tennis[S.tour], anyLive = (d?.today || []).some((m) => m.live || m.st === "in_progress");
    if (Date.now() - lastTennis > 5 * 60e3) { lastTennis = Date.now(); lastTLive = Date.now(); load("tn" + S.tour, async () => { S.tennis[S.tour] = await api(`/api/tennis?tour=${S.tour}`); }, true); }
    else if (S.tour === "atp" && d?.engine && Date.now() - lastTLive > (anyLive ? 20e3 : 60e3)) { lastTLive = Date.now(); pollTennisLive(); }
  }

}, 10e3);

/* ---------- Chargements ---------- */
const loadLive = quiet => {
  const offset = S.offset;
  return load("live"+offset, async () => {
    const day = await api("/api/nba?r=day&offset=" + offset);
    if (offset === S.offset) S.live = day;
  }, quiet);
};
const loadTennis = (t) => load("tn" + t, async () => { S.tennis[t] = await api(`/api/tennis?tour=${t}`); });
const loadTPlayer = (t, id) => load("tp" + id, async () => { S.tPlayer[id] = (await api(`/api/tennis?tour=${t}&id=${encodeURIComponent(id)}`)).player; });
/* Mise à jour automatique de la page affichée (scores, matchs, paris) toutes les 60 secondes, sans recharger */
setInterval(() => {
  if (document.hidden || !S.me || document.querySelector(".modal.open, dialog[open]")) return;
  const v = S.view;
  if (v === "tournois" || (v === "tennis" && S.tTab !== "jour")) { const t = S.tour || "atp"; load("tn" + t, async () => { S.tennis[t] = await api(`/api/tennis?tour=${t}`); }, true); }
  else if (v === "proposes" || v === "paris") load("prop", async () => { S.prop = await api("/api/nba?r=proposes"); }, true);
}, 60e3);

const loadBets = () => load("bets", async () => { const r = await api("/api/bets"); S.bets = r.bets; S.history = r.history || []; S.roi = r.roi || {}; S.clv = r.clv || null; S.since = r.since || null; S.archiveRoi = r.archiveRoi || null; });
const loadAccounts = () => load("accounts", async () => { S.accounts = (await api("/api/codes?accounts=1")).accounts; });
const loadAdmins = () => load("admins", async () => { S.admins = (await api("/api/codes?admins=1")).admins; });
const loadCodes = () => load("codes", async () => { S.codes = (await api("/api/codes")).codes; });
const loadBilan = () => { load("bilan", async () => { const res=await api("/api/nba?r=bilan",{cache:"no-store"}); if(!res.summary)throw Error("Bilan indisponible"); S.bilan=res.summary; }, true); };
const loadPublicBilan = () => load("pubBilan", async () => { S.pubBilan = await api("/api/nba?r=bilan-public", { cache: "no-store" }); }, true);
const loadCom = () => load("com", async () => { S.com = await api("/api/com"); });

const LOADERS = {
  merci: () => pollPayment(),
  joueurs: () => { if (!S.pl) load("pl", async () => { S.pl = await api("/api/nba?r=players"); }); },
  resultats: () => { if (!S.bilan) loadBilan(); },
  bilan: () => loadPublicBilan(),
  direct: () => {loadLive();if(!S.standings)LOADERS.classements()},
  classements: () => load("standings", async () => { S.standings = await api("/api/nba?r=standings"); }),
  accueil: () => { if (!S.free) load("free", async () => { S.free = await api("/api/nba?r=gratuit"); }, true); if (!S.tennis.atp) loadTennis("atp"); if(!S.jdToday || S.jdToday.date!==parisToday()) load("jdtoday",async()=>{S.jdToday=await api("/api/nba?r=day&offset=0")},true); },
  tennis: () => {
    const [t, id] = (S.param || "").split("~");
    if (t) S.tour = t;
    if (!S.tennis[S.tour]) loadTennis(S.tour);
    if (id && !S.tPlayer[id]) loadTPlayer(S.tour, id);
  },
  proposes: () => { if (!S.prop) load("prop", async () => { S.prop = await api("/api/nba?r=proposes"); }); if (!S.push) pushState().then(render); },
  tournois: () => { if (!S.tours) load("tours", async () => { S.tours = (await api("/api/tennis?tournois=1")).tours || []; }); if (S.param && !S.tourDetail[S.param]) load("td" + S.param, async () => { S.tourDetail[S.param] = await api(`/api/tennis?tid=${encodeURIComponent(S.param)}`); }); },
  admin: () => { if (!S.accounts) loadAccounts(); if (!S.admins) loadAdmins(); if (!S.codes) loadCodes(); if (!S.bets) loadBets(); if (!S.com) loadCom(); },
};

function nbaQuickRead(g, teams) {
  const h = teams?.find(t => t.name === g.home), a = teams?.find(t => t.name === g.away);
  if (!h || !a) return "Lecture rapide indisponible : classement en cours de chargement.";
  const hp = h.pf != null && a.pa != null ? Math.round((h.pf + a.pa) / 2) : null;
  const ap = a.pf != null && h.pa != null ? Math.round((a.pf + h.pa) / 2) : null;
  return `${esc(h.name)} ${h.wins ?? "–"}-${h.losses ?? "–"} · ${esc(a.name)} ${a.wins ?? "–"}-${a.losses ?? "–"}${hp != null ? ` · projection indicative ${hp}-${ap}` : ""}`;
}
/* Analyse d'un match NBA au clic : calculée à partir de nos stats joueurs (aucune IA, aucun crédit). */
const nick = (n) => String(n || "").trim().split(" ").pop().toLowerCase();
function nbaMatchHtml(g, pl) {
  if (!pl || pl.error) return `<div class="mx-match"><div class="mx-card"><h3>Analyse du match</h3><p class="dim">${esc(pl?.error || "Analyse indisponible pour ce match.")}</p></div></div>`;
  const m = (pl.games || []).find((x) => (x.homeName === g.home && x.awayName === g.away) || (nick(x.homeName) === nick(g.home) && nick(x.awayName) === nick(g.away)));
  if (!m) return `<div class="mx-match"><div class="mx-card"><h3>Analyse du match</h3><p class="dim">Pas encore de données joueurs pour ce match.</p></div></div>`;
  const players = (pl.players || []).filter((p) => p.game === m.id && p.min >= 15);
  const picks = players.flatMap((p) => PL_STATS.filter(([k]) => p.stats[k]).map(([k, lab]) => ({ p, k, lab, st: p.stats[k] }))).sort((a, b) => b.st.score - a.st.score);
  const seen = new Set(), top = picks.filter((x) => !seen.has(x.p.id) && seen.add(x.p.id)).slice(0, 6);
  const inj = (pl.injuries || []).filter((x) => x.team === m.home || x.team === m.away);
  const b2b = (pl.backToBack || []).filter((t) => t === m.home || t === m.away);
  const defRow = (team, opp) => { const d = pl.defense?.[team] || {}; return ["G", "F", "C"].map((pos) => { const r = d[pos]?.pts; return r ? `<div class="mx-line"><span>${esc(team)} face aux ${POSN[pos].toLowerCase()}</span><span class="mx-tag ${r.rank >= 21 ? "good" : r.rank <= 10 ? "bad" : "mid"}">${r.v} pts · ${r.rank}e/${r.of}</span></div>` : ""; }).join(""); };
  const leaders = (team) => players.filter((p) => p.team === team).sort((a, b) => (b.stats.pts?.l10 || 0) - (a.stats.pts?.l10 || 0)).slice(0, 3).map((p) => `<div class="mx-line"><button type="button" class="linklike" data-plopen="${p.id}" data-pldate="${esc(pl.date)}"><b>${esc(p.name)}</b></button><span class="dim">${nf(p.stats.pts?.l10)} pts · ${nf(p.stats.reb?.l10)} reb · ${nf(p.stats.ast?.l10)} pas (10 derniers)</span></div>`).join("");
  return `<div class="mx-match">
    <section class="mx-card"><div class="mx-cardhead"><h3>Analyse du match · ${esc(m.away)} @ ${esc(m.home)}</h3><span class="dim">Calculée par Jeu Décisif</span></div>
      ${b2b.length ? `<div class="mx-alert mid">Back-to-back : ${b2b.map(esc).join(", ")} a joué hier.</div>` : ""}
      <div class="mx-insights"><div><h3>${esc(m.home)} · en forme</h3>${leaders(m.home) || '<p class="dim">–</p>'}</div><div><h3>${esc(m.away)} · en forme</h3>${leaders(m.away) || '<p class="dim">–</p>'}</div></div></section>
    ${top.length ? `<section class="mx-card"><h3>🏆 Meilleurs matchups du match</h3>${top.map(({ p, lab, st }) => `<button type="button" class="mx-player" data-plopen="${p.id}" data-pldate="${esc(pl.date)}"><span class="mx-team">${esc(p.team)}</span><span class="mx-who"><b>${esc(p.name)}</b><span class="dim">${esc(lab)} · ligne ${nf(st.line)}${p.injury ? ` · <span class="mx-tag mid">${esc(p.injury.status)}</span>` : ""}</span></span><span class="mx-avg"><small>Moy. 10</small><b>${nf(st.l10)}</b></span><span class="mx-pct ${pctTone(st.h.l10)}">${st.h.l10 ?? "–"}%</span>${ring(st.score, 46)}</button>`).join("")}</section>` : ""}
    <section class="mx-card"><h3>Défense : points encaissés par poste</h3>${defRow(m.home)}${defRow(m.away)}<p class="dim">Rang 30 = la défense qui concède le plus (favorable aux attaquants).</p></section>
    <section class="mx-card"><h3>🚑 Absents et incertains</h3>${inj.length ? inj.map((x) => `<div class="mx-line"><span><b>${esc(x.n)}</b> <span class="dim">${esc(x.team)}</span></span><span class="mx-tag ${/out/i.test(x.status) ? "bad" : "mid"}">${esc(x.status || "?")}</span></div>`).join("") : '<p class="dim">Aucun absent signalé.</p>'}</section>
  </div>`;
}
function nbaDetailHtml(d) {
  if (!d || d.error) return `<div class="empty">${esc(d?.error || "Détails indisponibles pour ce match.")}</div>`;
  const rows = (d.players || []).sort((a,b) => Number(b.points||0)-Number(a.points||0));
  return `<div class="nba-detail"><div class="card-head"><h2>Fiche joueurs</h2><span class="dim">${esc(d.source || "Source")}</span></div>${rows.length ? `<table><thead><tr><th>Joueur</th><th>Min</th><th>Pts</th><th>Reb</th><th>Passes</th><th>Tir</th></tr></thead><tbody>${rows.map(p => `<tr><td>${esc(p.name)}${p.starter ? " ⭐" : ""}<br><span class="dim">${esc(p.team)}</span></td><td>${esc(p.minutes ?? "–")}</td><td><b>${esc(p.points ?? "–")}</b></td><td>${esc(p.rebounds ?? "–")}</td><td>${esc(p.assists ?? "–")}</td><td>${esc(p.fg ?? "–")}</td></tr>`).join("")}</tbody></table>` : empty("La feuille de statistiques n'est pas encore publiée.")}</div>`;
}
function vDirect() {
  const d = S.live;
  const tabs = ["Hier", "Aujourd’hui", "Demain"].map((label,i) =>
    `<button type="button" class="btn ${S.offset === i-1 ? "" : "ghost"}" data-offset="${i-1}">${label}</button>`).join(" ");
  const head = `<div class="head"><div><span class="eyebrow">NBA · Heure de Paris</span><h1>Matchs et scores</h1>
    <p class="lede">${fmtLong(shiftDay(parisToday(),S.offset))} · Équipe à domicile en premier</p></div></div>
    <div class="nba-tabs">${tabs}</div>${errBox("live"+S.offset)}`;
  if (!d) return head + (S.errors["live"+S.offset] ? "" : skel());
  return head + (d.message ? empty(d.message) : "") + (d.games.length ? d.games.map((g,i) => {
    const score = g.status === "scheduled" ? fmtTime(g.date) : g.status === "void" ? "Annulé ou reporté" :
      `${g.hs ?? "–"} – ${g.as ?? "–"} · ${g.status === "live" ? "En direct " + esc(g.detail) : "Terminé"}`;
    const payload = {mode:"nba",id:g.id,date:d.date};
    const analysis = S.aiCache[JSON.stringify(payload)];
    const duo=[g.home,g.away].map(n=>S.standings?.teams?.find(t=>t.name===n));
    const duel=duo.every(Boolean)?`<details style="margin-top:12px"><summary>Comparer les équipes</summary>${duo.map(t=>`<p style="margin-top:8px"><b>${esc(t.name)}</b> · ${esc(t.wins)} V / ${esc(t.losses)} D${Number.isFinite(t.pf)&&Number.isFinite(t.pa)?` · ${t.pf.toFixed(1)} points marqués et ${t.pa.toFixed(1)} encaissés par match`:""}</p>`).join("")}</details>`:"";
    return `<section class="card nba-card"><button type="button" class="game-title" data-nbadetail="${i}"><span><h2>${esc(g.home)} – ${esc(g.away)}</h2><span class="dim">Voir la fiche du match et les joueurs</span></span><b>${score}</b></button><p class="quick-read"><b>Lecture rapide</b> · ${nbaQuickRead(g, S.standings?.teams)}</p>${duel}<div id="nba-detail-${i}" class="nba-inline-detail" hidden></div>
      ${isPublic() ? `<p class="dim">Aperçu gratuit : scores, classement et lecture statistique. Les fiches joueurs et nos paris sont réservés aux membres.</p>` : `<div id="nba-${i}">${analysis ? aiBox(md(analysis)) : `<p class="dim">Stats des joueurs de ce match : onglet <a href="#joueurs">Joueurs NBA</a>.</p>`}</div>`}</section>`;
  }).join("") : d.message ? "" : empty("Aucun match NBA ce jour.")) +
    (d.at ? `<p class="dim">${esc(d.source)} · Relevé à ${fmtTime(d.at)}</p>` : "");
}

function vClassements() {
  const d = S.standings;
  const head = '<div class="head"><div><span class="eyebrow">NBA</span><h1>Classement par conférence</h1></div></div>';
  if (!d) return head + (errBox("standings") || skel());
  const teams = d.teams || []; if(!teams.length)return head+empty(d.message||"Classements temporairement indisponibles.");
  return head + (d.message ? empty(d.message) : "") + [...new Set(teams.map(t => t.conference))].map(c =>
    `<section class="card"><h2>${/east/i.test(c) ? "Est" : /west/i.test(c) ? "Ouest" : esc(c)}</h2>
    <table><thead><tr><th>Équipe</th><th>V</th><th>D</th><th>%</th><th title="Écart moyen de points par match">Écart</th></tr></thead><tbody>
    ${teams.filter(t => t.conference === c).map((t,i) => `<tr><td>${i+1}. ${esc(t.name)}</td><td>${t.wins ?? "–"}</td><td>${t.losses ?? "–"}</td><td>${t.pct == null ? "–" : (100*t.pct).toFixed(1).replace(".",",")}</td><td>${Number.isFinite(t.pf)&&Number.isFinite(t.pa)?(t.pf-t.pa).toLocaleString("fr-FR",{signDisplay:"exceptZero",maximumFractionDigits:1}):"–"}</td></tr>`).join("")}
    </tbody></table></section>`).join("");
}
/* ---------- Agent IA ---------- */
function md(t) {
  const lines = esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").split(/\n/);
  let out = "", inList = false;
  for (const l of lines) {
    const li = /^\s*[-•*]\s+(.*)/.exec(l);
    if (li) { if (!inList) { out += "<ul>"; inList = true; } out += `<li>${li[1]}</li>`; continue; }
    if (inList) { out += "</ul>"; inList = false; }
    const h = /^#{1,4}\s+(.*)/.exec(l);
    if (h) out += `<p><b>${h[1]}</b></p>`;
    else if (l.trim()) out += `<p>${l}</p>`;
  }
  return out + (inList ? "</ul>" : "");
}
const aiBox = (html) => `<div class="ai-box"><div class="ai-tag">${I.spark}<span>Analyse IA · basée uniquement sur nos statistiques</span></div>${html}</div>`;
/* Plus d'analyse IA à la demande : les analyses sont rédigées à l'avance par les tâches planifiées (aucun crédit consommé par les visiteurs). */
async function aiRun() {}
/* ---------- Tennis ---------- */
function vTennis() {
  const [, id] = (S.param || "").split("~");
  if (id) return vTPlayer(id);
  const d = S.tennis[S.tour];
  const q = S.tSearch.trim().toLowerCase();
  const list = (d?.players || []).filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, q ? 60 : 100);
  const opts = (d?.players || []).slice(0, 300).map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.rank ? " (" + p.rank + ")" : ""}</option>`).join("");
  const h = S.h2h.res;
  const tab = S.tTab;
  const vals = d?.values || [];
  if (isPublic() && !["jour", "classement"].includes(S.tTab)) S.tTab = "jour";
  const tabs = isPublic() ? [["jour", "Matchs", d?.today?.length], ["classement", "Classement"]] : [["jour", "Matchs", d?.today?.length], ["duel", "Duel"], ["classement", "Classement"]];
  if (S.tTab === "values") S.tTab = "jour";
  return `<div class="head"><div><span class="eyebrow">Tennis ${S.tour.toUpperCase()}</span><h1>Tennis</h1><p class="lede">Consulte les rencontres et le classement du circuit.</p></div>
  <div class="seg" role="group" aria-label="Circuit">${["atp", "wta"].map((t) => `<button data-tour="${t}" aria-pressed="${S.tour === t}">${t.toUpperCase()}</button>`).join("")}</div></div>
  <div class="subtabs" role="group" aria-label="Sections tennis">${tabs.map(([k, l, n]) => `<button type="button" data-ttab="${k}" aria-pressed="${tab === k}">${l}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div>
  ${errBox("tn" + S.tour)}${isPublic()&&tab==="jour"&&!d?.today?.length?jdCompare(d):""}
  ${d?.manual ? `<div class="notice"><div><b>Fiches saisies par les admins.</b> La source automatique ne répond pas pour l'instant.</div></div>` : ""}
  ${d && !d.manual && !d.matchesTier ? empty("Classement seul disponible. Les scores sont momentanément indisponibles.") : ""}
  ${d?.engine && !d.goat ? `<div class="notice"><div><b>Estimation fondée sur le classement Elo.</b> Le modèle compare le niveau des adversaires. Les statistiques de service et de retour sont indisponibles pour cette série.</div></div>` : ""}
  ${d?.matchesTier && !d.seasonComplete ? `<div class="notice"><div><b>Chargement de la saison : ${d.matchesCount} matchs récupérés${d.progress ? ` (${Math.round((d.progress.done / d.progress.total) * 100)} %)` : ""}.</b> Le site récupère tout seul la saison complète, les stats s'affinent au fil du chargement.</div></div>` : ""}
  ${!d ? skel(4) : tab === "jour" ? `${d.today?.length ? tennisToday(d.today) : empty("Pas de match aujourd'hui dans les tournois suivis.")}${d.tournaments?.length ? tournamentsHtml(d.tournaments) : ""}<a class="btn ghost" href="#tournois">Tous les tournois et leurs tableaux →</a>`
  : tab === "duel" ? `<section class="card" id="duel-card"><div class="card-head"><h2>${h ? `${esc(h.a.name)} – ${esc(h.b.name)}` : "Duel"}</h2><span class="muted" style="font-size:.8rem">${h ? "Clique sur un nom pour la fiche du joueur" : "Compare deux joueurs sur une surface"}</span></div>
  <${h ? 'details class="ai-details"><summary>Changer de joueurs ou de surface</summary' : "div"}><form class="grid" id="f-h2h"><label for="h2h-a">Joueur 1<select id="h2h-a" required><option value="">Choisir…</option>${opts}</select></label><label for="h2h-b">Joueur 2<select id="h2h-b" required><option value="">Choisir…</option>${opts}</select></label><label for="h2h-s">Surface<select id="h2h-s">${["Hard", "Clay", "Grass"].map((k) => `<option value="${k}" ${(S.h2h.s || "Hard") === k ? "selected" : ""}>${SURF_FR[k]}</option>`).join("")}</select></label><div><button class="btn" type="submit">Comparer</button></div></form></${h ? "details" : "div"}>
  ${h ? h2hHtml(h) : `<p class="muted">Choisis deux joueurs, ou clique sur un match du jour pour ouvrir son duel.</p>`}</section>`
  : `<section class="card flush"><div class="card-head" style="padding:14px 16px 0"><h2>Classement ${S.tour.toUpperCase()}</h2><div class="search"><input id="t-search" placeholder="Rechercher un joueur" value="${esc(S.tSearch)}" autocomplete="off"></div></div>
  <div style="margin-top:12px">${list.map((p) => `<div class="trow" data-tplayer="${esc(p.id)}"><span class="rk">${p.rank ?? "–"}</span><div class="who" style="min-width:0">${avatar(p)}<div style="min-width:0"><div class="nm"><span class="ioc">${esc(p.ioc)}</span>${esc(p.name)}${p.elo ? ` <span class="dim mono" style="font-size:.72rem">Elo ${p.elo}</span>` : ""}</div><div class="dim" style="font-size:.74rem">${p.points ? p.points + " pts" : ""}${p.movement ? ` <span style="color:${p.movement > 0 ? "var(--win)" : "var(--loss)"}">${p.movement > 0 ? "▲" : "▼"}${Math.abs(p.movement)}</span>` : ""}${p.w + p.l ? ` · ${p.w}V – ${p.l}D` : ""}</div></div></div><div>${form(p.form.slice(-5))}</div>${surfMini(p.surf)}</div>`).join("") || `<div class="empty">Aucun joueur trouvé</div>`}</div></section>`}`;
}
function valuesHtml(vals, compact) {
  return `<section class="card values-card"><div class="card-head"><h2>${compact ? "Meilleures values du jour" : "Values"}</h2>${compact ? `<button class="btn ghost" type="button" data-ttab="values">Tout voir</button>` : ""}</div>
  <div class="vgrid">${vals.map((v) => `<button type="button" class="vcard" data-tour-of="${esc(v.tour || S.tour)}" data-tduel="${esc(v.side === 1 ? v.p1 : v.p2)},${esc(v.side === 1 ? v.p2 : v.p1)},${esc(v.s)}">
    <div class="tmeta"><span class="mtime">${/T\d{2}:\d{2}/.test(String(v.d || "")) ? fmtDay(v.d) + " " + fmtTime(v.d) : "Horaire à venir"}</span><span class="dim">${esc(v.t)} · ${esc(roundFr(v.r))}</span><span class="pill safe">+${v.ev} %</span></div>
    <div class="vwho">${avatar({ photo: v.side === 1 ? v.ph1 : v.ph2, name: v.player }, "head")}<div style="min-width:0"><div class="tn">${esc(v.player)}</div><div class="dim" style="font-size:.78rem">face à ${esc(v.opp)} · ${SURF_FR[v.s] || ""}</div></div><div class="vodd"><b class="mono">${v.odd.toFixed(2)}</b><small>${esc(v.book)}</small></div></div>
    <div class="vnums"><div><small>Notre estimation</small><b>${v.prob} %</b></div><div><small>Modèle Elo</small><b>${v.model} %</b></div><div><small>Marché (marge retirée)</small><b>${v.market} %</b></div></div>
    <span class="btn ghost copybet" role="button" tabindex="0" data-copy="${esc(`${v.player} gagne contre ${v.opp} (${v.t}) @ ${v.odd.toFixed(2)}`)}">Copier le pari</span><div class="dim" style="font-size:.74rem">La cote paie comme si ${esc(v.player)} avait ${Math.round(100 / v.odd)} % de chances. Meilleure cote vue : ${v.best.odd.toFixed(2)} (${esc(v.best.book)}).</div></button>`).join("")}</div></section>`;
}
function valuesPage(d) {
  if (!d.oddsOn) return `<div class="notice"><div><b>Les values tennis ont besoin des cotes.</b> Aucune source gratuite sans inscription ne donne les cotes tennis. The Odds API les donne gratuitement (500 crédits par mois) : crée un compte sur the-odds-api.com, puis ajoute la clé dans Netlify sous le nom <b>ODDS_API_KEY</b>. Le site s'occupe du reste.</div></div>`;
  return `${d.values?.length ? valuesHtml(d.values, false) : empty("Aucune value pour l'instant.", "Une value apparaît quand notre estimation × la cote dépasse 1,05 sur un match à venir. Pas de value = pas de pari.")}
  <div class="notice"><div><b>Comment lire une value.</b> On compare nos chances (60 % modèle Elo de la saison, 40 % marché) à ce que paie la cote. Une value n'est pas une certitude : elle n'a de sens que répétée sur beaucoup de paris. Cotes relevées ${d.oddsAt ? "à " + new Date(d.oddsAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "plusieurs fois par jour"}, à vérifier chez ton bookmaker.</div></div>`;
}
function tennisRowFn() {
  const tag = (t) => "#" + String(t || "").replace(/^(bybit|nitto|rolex|mutua|bnp paribas|western & southern|national bank|hsbc|cinch|terra wortmann|libema|rothesay|lexus|boss|gonet|mubadala|abierto|open de)\s+/i, "").replace(/[^\p{L}\p{N}]+/gu, "");
  const short = (n) => String(n || "").split(" ").slice(-1)[0];
  const today = parisToday(), tomorrow = shiftDay(today, 1);
  const hasTime = (m) => /T\d{2}:\d{2}/.test(String(m.d || ""));
  const isLive = (m) => m.live || m.st === "in_progress";
  const dayLabel = (day) => day === today ? "Aujourd'hui" : day === tomorrow ? "Demain" : fmtLong(day).replace(/^./, (c) => c.toUpperCase());
  // Tableau de score : un joueur par ligne, une colonne par set, points du jeu en cours en direct
  const board = (m) => {
    const live = isLive(m), fin = m.st === "final";
    const sets = (m.sets || []).filter((x) => x[0] != null && x[1] != null);
    const line = (k) => {
      const id = m["p" + k], won = fin && m.w === id, lost = fin && m.w && m.w !== id;
      const cells = sets.map((x, i) => { const mine = x[k - 1], other = x[2 - k], tb = x[k + 1]; const done = fin || i < sets.length - 1; return `<span class="sb-set ${done && mine > other ? "w" : ""}">${mine}${tb != null && done && mine < other ? `<sup>${tb}</sup>` : ""}</span>`; }).join("");
      const pts = live && m.gs && m.gs[k - 1] != null ? `<span class="sb-pts">${esc(m.gs[k - 1])}</span>` : "";
      const right = !sets.length && !fin ? `${m.prob != null ? `<b class="sb-prob ${(k === 1 ? m.prob : 100 - m.prob) >= 50 ? "fav" : ""}">${k === 1 ? m.prob : 100 - m.prob} %</b>` : ""}${m.odds && false ? `` : ""}` : "";
      return `<div class="sb-row ${lost ? "lose" : ""} ${won ? "won" : ""}"><span class="sb-srv">${live && m.srv === k ? "●" : ""}</span><span class="sb-name">${esc(m["n" + k])}${m["r" + k] ? ` <span class="dim">n°${m["r" + k]}</span>` : ""}${won ? " ✅" : ""}</span>${cells}${pts}${right}</div>`;
    };
    return `<div class="sb">${line(1)}${line(2)}${fin && !sets.length && m.sc ? `<div class="dim mono" style="font-size:.8rem">${esc(m.sc)}</div>` : ""}</div>`;
  };
  const row = (m) => { const live = isLive(m), fin = m.st === "final";
    const late = !live && !fin && hasTime(m) && Date.now() - new Date(m.d).getTime() > 10 * 60e3;
    const when = live ? '<span class="mtime live">EN DIRECT</span>' : fin ? '<span class="mtime">Terminé</span>' : `<span class="mtime">${hasTime(m) ? (late ? "Prévu " : "") + fmtTime(m.d) : "Horaire à venir"}</span>`;
    const fav = m.prob == null ? null : m.prob >= 50 ? 1 : 2;
    const oddOf = (k) => (m.odds ? (k === 1 ? m.odds.o1 : m.odds.o2) : null);
    const chip = (l, v) => `<span class="chip2"><small>${l}</small><b>${v}</b></span>`;
    const chips = [];
    if (!fin) {
      if (live && m.liveProb != null) chips.push(chip("En direct", `${esc(short(m.n1))} ${m.liveProb} %`));
      if (fav && oddOf(fav)) chips.push(chip("Cote " + esc(short(m["n" + fav])), oddOf(fav).toFixed(2) + (m.odds.fr === false ? "*" : "")));
      const pj = m.model?.proj;
      if (pj) { chips.push(chip("Jeux", "≈ " + String(pj.expectedGames).replace(".", ","))); chips.push(chip("Tie-break", pj.tiebreak + " %")); chips.push(chip("Score", Object.entries(pj.sets).sort((x, y) => y[1] - x[1])[0][0])); }
    }
    return `<button class="tpost ${live ? "is-live" : ""} ${fin ? "is-fin" : ""}" type="button" data-tduel="${esc(m.p1)},${esc(m.p2)},${esc(m.s)},${m.bestOf || 3}">
    <div class="ptip-top"><span class="ptag">${esc(tag(m.t))}</span><span class="dim">${esc(roundFr(m.r))}</span>${when}</div>
    ${board(m)}
    ${chips.length ? `<div class="chips2">${chips.join("")}</div>` : ""}</button>`; };
  return { row, isLive, dayLabel };
}
const tennisRows = (list) => { const { row } = tennisRowFn(); return list.map(row).join(""); };
/* Matchs du jour façon matchup : filtres, groupés par tournoi avec la surface. */
function tennisToday(all) {
  const f = (S.tf ||= { day: "all", q: "", surf: "", sort: "heure", value: false });
  const { row, isLive } = tennisRowFn();
  const today = parisToday(), tomorrow = shiftDay(today, 1);
  const valOf = (m) => (m.odds && m.prob != null ? Math.max(m.odds.o1 * m.prob / 100 - 1, m.odds.o2 * (100 - m.prob) / 100 - 1) : null);
  const q = f.q.trim().toLowerCase();
  let list = all.filter((m) => (f.day === "all" || (f.day === "past" ? isLive(m) || m.st === "final" : m.day === (f.day === "today" ? today : tomorrow))) && (!q || `${m.n1} ${m.n2}`.toLowerCase().includes(q)) && (!f.surf || m.s === f.surf) && (!f.value || (valOf(m) ?? 0) > 0.02));
  list = list.sort(f.sort === "value" ? (x, y) => (valOf(y) ?? -9) - (valOf(x) ?? -9) : (x, y) => new Date(x.d || 0) - new Date(y.d || 0));
  const surfs = [...new Set(all.map((m) => m.s).filter(Boolean))];
  const groups = {}; for (const m of list) (groups[m.t || "Autres"] ||= []).push(m);
  const fb = (k, v, l) => `<button type="button" class="mx-tab ${f[k] === v ? "on" : ""}" data-tf="${k}:${v}">${l}</button>`;
  return `<div class="mx"><div class="mx-tabs">${fb("day", "all", "Tous les jours")}${fb("day", "today", "Aujourd'hui")}${fb("day", "tomorrow", "Demain")}${fb("day", "past", "🕓 En cours & passés")}</div>
  <div class="mx-row"><input id="tf-q" type="search" placeholder="🔍 Rechercher un joueur…" value="${esc(f.q)}"><select id="tf-surf"><option value="">Toutes surfaces</option>${surfs.map((x) => `<option value="${esc(x)}" ${f.surf === x ? "selected" : ""}>${esc(surfName(x))}</option>`).join("")}</select></div>
  <div class="mx-chips">${["heure", "value"].map((k) => `<button type="button" class="mx-chip ${f.sort === k ? "on" : ""}" data-tf="sort:${k}">${k === "heure" ? "Heure" : "Value %"}</button>`).join("")}<button type="button" class="mx-chip ${f.value ? "on" : ""}" data-tf="value:${!f.value}">✓ Value</button></div>
  <p class="dim" style="margin:6px 0 10px">${list.length} matchs${f.day === "today" ? " · aujourd'hui" : f.day === "tomorrow" ? " · demain" : ""}</p>
  ${Object.entries(groups).map(([t, ms]) => `<details class="mx-tourn" ${Object.keys(groups).length <= 3 ? "open" : ""}><summary><b>${esc(t)}</b>${ms[0].s ? `<span class="mx-schip s-${esc(ms[0].s)}">${esc(surfName(ms[0].s))}</span>` : ""}<span class="n">${ms.length}</span></summary><div class="tfeed">${ms.map(row).join("")}</div></details>`).join("") || empty("Aucun match pour ces filtres.")}</div>`;
}
function tennisTodayOld(list) {
  const { row, isLive, dayLabel } = tennisRowFn();
  // Groupes : en direct, puis par jour (heure de Paris), puis horaire à venir, puis terminés
  const groups = [];
  const push = (title, items, cls = "") => { if (items.length) groups.push(`<h3 class="tday ${cls}">${title}<span class="n">${items.length}</span></h3><div class="tfeed">${items.map(row).join("")}</div>`); };
  push("En direct", list.filter(isLive), "live");
  const coming = list.filter((m) => !isLive(m) && m.st !== "final");
  const days = [...new Set(coming.filter((m) => m.day).map((m) => m.day))].sort();
  for (const d of days) push(dayLabel(d), coming.filter((m) => m.day === d).sort((x, y) => new Date(x.d) - new Date(y.d)));
  push("Horaire pas encore publié", coming.filter((m) => !m.day));
  push("Terminés", list.filter((m) => m.st === "final"));
  const anyFr = list.some((m) => m.odds?.fr), anyRef = list.some((m) => m.odds && m.odds.fr === false);
  const upd = S.tLiveAt ? ` · scores relevés à ${new Date(S.tLiveAt).toLocaleTimeString("fr-FR", { ...tz, hour: "2-digit", minute: "2-digit", second: "2-digit" })}` : "";
  return `<section class="card"><div class="card-head"><h2>Matchs</h2><span class="muted" style="font-size:.8rem">${list.length} matchs · heures de Paris${upd}</span></div>${groups.join("")}
  ${anyFr ? `<p class="dim" style="font-size:.76rem;margin:.8rem 0 0">Cotes relevées chez les bookmakers français. Vérifie toujours la cote chez ton bookmaker avant de jouer.</p>` : anyRef ? `<p class="dim" style="font-size:.76rem;margin:.8rem 0 0">* Cote de référence d'un bookmaker américain : notre source de cotes françaises ne couvre pas ce tournoi. La cote chez un bookmaker français peut être différente, vérifie-la avant de jouer.</p>` : ""}</section>`;
}
function tournamentsHtml(list) {
  const today = parisToday();
  const cur = list.filter((t) => t.start <= today && (t.end || t.start) >= today);
  const next = list.filter((t) => t.start > today).slice(0, 6);
  const row = (t, live) => `<div class="mrow" style="cursor:default;grid-template-columns:90px minmax(0,1fr) auto"><div class="mtime ${live ? "live" : ""}">${live ? "En cours" : fmtDay(t.start + "T12:00:00Z")}</div><div class="mteams"><div class="mteam"><span>${esc(t.name)}</span></div><div class="dim" style="font-size:.74rem">${esc(t.category || "")}${t.location ? " · " + esc(t.location) : ""}</div></div><span class="pill neutral"><i class="s-${esc(t.surface)}" style="display:inline-block;width:8px;height:8px;border-radius:50%"></i>${SURF_FR[t.surface] || esc(t.surface || "")}</span></div>`;
  if (!cur.length && !next.length) return "";
  return `<section class="league-block"><div class="league-head">Tournois ${cur.length ? "en cours et à venir" : "à venir"}</div>${cur.map((t) => row(t, true)).join("")}${next.map((t) => row(t, false)).join("")}</section>`;
}
/* ---------- Tournois ATP ---------- */
const surfPill = (s) => `<span class="pill neutral"><i class="s-${esc(s)}" style="display:inline-block;width:8px;height:8px;border-radius:50%"></i>${SURF_FR[s] || esc(s || "")}</span>`;
const roundFr = (r) => { const x = String(r || "").trim(); const ab = { QF: "Quarts de finale", SF: "Demi-finales", F: "Finale", R16: "1/8e de finale", R32: "1/16e de finale", R64: "1/32e de finale", R128: "1/64e de finale", Q: "Qualifications", RR: "Phase de poules" }[x.toUpperCase()]; if (ab) return ab; return /final/i.test(x) && /semi/i.test(x) ? "Demi-finales" : /quarter/i.test(x) ? "Quarts de finale" : /^final/i.test(x) ? "Finale" : /round of (\d+)/i.test(x) ? "1/" + (Number(/round of (\d+)/i.exec(x)[1]) / 2) + "e de finale" : /qualif/i.test(x) ? "Qualifications" : /1st|first/i.test(x) ? "1er tour" : /2nd|second/i.test(x) ? "2e tour" : /3rd|third/i.test(x) ? "3e tour" : /robin|group/i.test(x) ? "Phase de poules" : x; };
const styTag = (s) => (s ? `<span class="sty">${esc(s)}</span>` : "");
function vTournois() {
  if (S.param) return vTournoi(S.param);
  const head = `<div class="head"><div><span class="eyebrow">Tennis ATP</span><h1>Tournois</h1><p class="lede">Tous les tournois de la saison : en cours, à venir et terminés. Clique sur un tournoi pour voir son tableau, tour par tour.</p></div></div>`;
  if (!S.tours) return head + errBox("tours") + skel(4);
  const by = (k) => S.tours.filter((t) => t.state === k);
  const row = (t) => `<a class="mrow trow-t" href="#tournois-${t.id}"><div class="mtime ${t.state === "encours" ? "live" : ""}">${t.state === "encours" ? "En cours" : fmtDay(t.start + "T12:00:00Z")}</div><div class="mteams"><div class="mteam"><span>${esc(t.name)}</span></div><div class="dim" style="font-size:.74rem">${esc(t.cat || "")}${t.end ? ` · du ${fmtDay(t.start + "T12:00:00Z")} au ${fmtDay(t.end + "T12:00:00Z")}` : ""}${t.winner ? ` · vainqueur : ${esc(t.winner)}` : ""}</div></div>${surfPill(t.surface)}</a>`;
  const block = (title, list, open = true) => (list.length ? `<details class="league-block tblock" ${open ? "open" : ""}><summary class="league-head">${title}<span class="n">${list.length}</span></summary>${list.map(row).join("")}</details>` : "");
  return head + block("En cours", by("encours")) + block("À venir", by("avenir")) + block("Terminés", by("fini"), false) + (S.tours.length ? "" : empty("Aucun tournoi disponible pour l'instant."));
}
function vTournoi(id) {
  const d = S.tourDetail[id];
  const back = `<a class="back" href="#tournois">‹ Tous les tournois</a>`;
  if (!d) return back + errBox("td" + id) + skel(4);
  const t = d.tour || {};
  const side = (m, k) => { const won = m.w === (k === 1 ? "a" : "b"); const lost = m.w && !won; return `<div class="tside noav ${lost ? "lose" : ""}"><div style="min-width:0"><div class="tn">${esc(m["n" + k])}${won ? " ✓" : ""}</div>${styTag(m["sty" + k])}</div><div class="tright">${m.prob != null ? `<b class="mono tp">${k === 1 ? m.prob : 100 - m.prob} %</b>` : ""}${m.odds ? `<span class="mono todd ${m.value?.side === k ? "val" : ""}">${(k === 1 ? m.odds.o1 : m.odds.o2).toFixed(2)}</span>` : ""}</div></div>`; };
  const match = (m) => { const live = m.st === "L"; const done = m.st === "F" || m.st === "R";
    return `<button class="tmatch" type="button" data-tour-of="atp" data-tduel="${esc(m.p1)},${esc(m.p2)},${esc(t.surface || "Hard")}"><div class="tmeta"><span class="mtime ${live ? "live" : ""}">${live ? "Live" : done ? (m.st === "R" ? "Abandon" : "Fin") : "À venir"}</span>${m.value ? `<span class="pill safe">Value +${m.value.ev} %</span>` : ""}</div>${side(m, 1)}${side(m, 2)}${m.prob != null ? `<div class="pbar"><i style="width:${m.prob}%"></i></div>` : ""}<div class="mscore ${live ? "live" : ""}" style="font-size:.85rem;text-align:left">${esc(m.sc || "")}</div></button>`; };
  return back + `<div class="head"><div><span class="eyebrow">${esc(t.cat || "Tournoi ATP")}${t.start ? ` · du ${fmtDay(t.start + "T12:00:00Z")}${t.end ? ` au ${fmtDay(t.end + "T12:00:00Z")}` : ""}` : ""}</span><h1>${esc(t.name || "Tournoi")}</h1><p class="lede">${surfPill(t.surface)} Tableau tour par tour. Clique sur un match pour ouvrir le duel complet.</p></div></div>
  ${d.rounds.length ? d.rounds.map((r) => `<details class="league-block tblock" ${r === d.rounds[0] || r === d.rounds[1] ? "open" : ""}><summary class="league-head">${esc(roundFr(r.round))}<span class="n">${r.list.length} match${r.list.length > 1 ? "s" : ""}</span></summary><div class="tgrid" style="padding:10px">${r.list.map(match).join("")}</div></details>`).join("") : empty("Le tableau n'est pas encore publié.", "Il apparaît dès que les premiers matchs sont connus.")}`;
}
function vsStyleBox(p) {
  const rows = Object.entries(p?.vsStyle || {}).filter(([, r]) => r.w + r.l >= 1).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l));
  if (!rows.length) return "";
  return `<section class="card"><div class="card-head"><h2>Face à chaque style</h2><span class="muted" style="font-size:.8rem">12 derniers mois</span></div>${bars(rows.map(([l, r]) => [`${l} (${r.w}-${r.l})`, r.pct]))}<p class="dim" style="font-size:.74rem">Victoires selon le style de jeu de l'adversaire. Sous 5 matchs, le pourcentage est peu fiable.</p></section>`;
}
function styleBox(p) {
  const s = p?.style;
  if (!s) return vsStyleBox(p);
  return `<section class="card"><div class="card-head"><h2>Style de jeu</h2><span class="pill gold">${esc(s.label)}</span></div><p>${esc(s.desc)}</p>${s.tags?.length ? `<div class="chips" style="flex-wrap:wrap">${s.tags.map((x) => `<span class="pill neutral">${esc(x)}</span>`).join("")}</div>` : ""}<p class="dim" style="font-size:.74rem">Déduit des statistiques réelles de ses matchs des 12 derniers mois, comparées aux autres joueurs du circuit.</p></section>${vsStyleBox(p)}`;
}
function surfMini(surf) {
  return `<div class="surfs">${["Hard", "Clay", "Grass"].map((k) => { const s = surf[k]; return `<div class="surf"><span>${SURF_FR[k]} ${s ? s.pct + "%" : "–"}</span><div class="track"><i class="s-${k}" style="width:${s ? s.pct : 0}%"></i></div></div>`; }).join("")}</div>`;
}
function nextMatchBox(p) {
  const rows = S.tennis[S.tour]?.today || [];
  const m = rows.find((r) => (r.p1 === p.id || r.p2 === p.id) && r.st !== "final");
  if (!m) return "";
  const me = m.p1 === p.id ? 1 : 2, opp = me === 1 ? m.n2 : m.n1, prob = m.prob != null ? (me === 1 ? m.prob : 100 - m.prob) : null;
  return `<button class="nextmatch" type="button" data-tduel="${esc(m.p1)},${esc(m.p2)},${esc(m.s)}"><span class="eyebrow">${m.live ? "En direct" : "Prochain match"} · ${esc(m.t)} · ${esc(roundFr(m.r))}</span><b>face à ${esc(opp)}</b>${prob != null ? `<span class="mono big">${prob} %</span><span class="muted">de chances selon notre modèle</span>` : ""}${m.value && m.value.side === me ? `<span class="pill safe">Value +${m.value.ev} %</span>` : ""}<span class="btn ghost">Ouvrir le match →</span></button>`;
}
function vTPlayer(id) {
  const p = S.tPlayer[id];
  if (!p) return `<button class="back" data-back>‹ Retour</button>${errBox("tp" + id)}${skel(4)}`;
  const sv = p.serve, ix = p.idx || {};
  const has = p.elo != null;
  return `<button class="back" data-back>‹ Retour</button>
  <section class="hero">${p.photo ? avatar(p, "xl") : `<span class="brand-mark big" style="width:96px;height:96px;font-size:2.2rem">${p.rank ?? "–"}</span>`}<div style="flex:1;min-width:220px"><span class="eyebrow">${S.tour.toUpperCase()}${p.rank ? " · n° " + p.rank : ""}${p.country ? " · " + esc(p.country) : p.ioc ? " · " + esc(p.ioc) : ""}${p.age ? " · " + p.age + " ans" : ""}</span><h1>${esc(p.name)}</h1><div class="hero-meta">${form(p.form)}${p.points ? `<span>${p.points} points</span>` : ""}${has ? `<span>Elo ${p.elo}${p.eloTrend ? ` (${p.eloTrend > 0 ? "+" : ""}${p.eloTrend} sur 10 matchs)` : ""}</span>` : ""}</div></div></section>
  <div class="kpis">${kpi((p.winPct ?? "–") + " %", "victoires 2026", true)}${kpi(`${p.w}-${p.l}`, "bilan")}${p.games != null ? kpi(p.games + " %", "jeux gagnés") : ""}${p.sets != null ? kpi(p.sets + " %", "sets gagnés") : ""}${p.tb?.w + p.tb?.l ? kpi(rec(p.tb), "tie-breaks") : ""}${p.dec?.w + p.dec?.l ? kpi(rec(p.dec), "sets décisifs") : ""}${kpi(`${p.vsTop10.w}-${p.vsTop10.l}`, "contre le top 10")}${p.comeback?.n ? kpi(rec(p.comeback), "après 1er set perdu") : ""}${sv ? kpi(sv.firstWon + " %", "points gagnés 1re balle") + kpi(sv.bpSaved + " %", "balles de break sauvées") : ""}</div>
  ${nextMatchBox(p)}
  ${p.ai?.text ? `<section class="ai-auto"><div class="ai-auto-head">${I.spark}<b>Le portrait de l'IA</b><span class="dim">mis à jour le ${fmtDay(new Date(p.ai.t).toISOString())}</span></div>${aiBox(md(p.ai.text))}</section>` : ``}
  ${styleBox(p)}
  ${has ? `<div class="grid2"><section class="card"><h2>Index de performance</h2>${bars([["Domination (jeux)", ix.domination], ["Clutch", ix.clutch], ["Forme", ix.forme], ["Global", ix.global]], "")}<p class="dim" style="font-size:.76rem">${esc(IDX_INFO.domination)} ${esc(IDX_INFO.clutch)} ${esc(IDX_INFO.global)}</p></section>
  <section class="card"><h2>Par surface</h2>${bars(Object.entries(SURF_FR).filter(([k]) => p.surf[k]).map(([k, l]) => [`${l} (${p.surf[k].w}-${p.surf[k].l})${p.eloS?.[k] ? " · Elo " + p.eloS[k] : ""}`, p.surf[k].pct, "s-" + k]))}</section></div>
  ${tierBox(p, Object.entries(p.surf || {}).sort((a, b) => (b[1].w + b[1].l) - (a[1].w + a[1].l))[0]?.[0] || "Hard")}`
  : `<div class="grid2"><section class="card"><h2>Par surface</h2>${bars(Object.entries(SURF_FR).filter(([k]) => p.surf[k]).map(([k, l]) => [`${l} (${p.surf[k].w}-${p.surf[k].l})`, p.surf[k].pct, "s-" + k]))}</section>
  ${sv ? `<section class="card"><h2>Au service</h2>${bars([["1res balles", sv.first], ["Gagnés 1re", sv.firstWon], ["Gagnés 2e", sv.secondWon], ["Breaks sauvés", sv.bpSaved]])}</section>` : ""}</div>`}
  ${p.notes ? `<section class="card"><h2>Analyse</h2><p class="muted" style="white-space:pre-line">${esc(p.notes)}</p></section>` : ""}
  <section class="card flush" ${p.recent?.length ? "" : "hidden"}><div class="card-head" style="padding:16px 16px 0"><h2>Derniers matchs</h2></div><div class="tablewrap" style="margin-top:12px"><table><thead><tr><th>Date</th><th>Tournoi</th><th>Surface</th><th>Tour</th><th>Adversaire</th><th>Score</th><th></th><th></th></tr></thead><tbody>${(p.recent || []).map((m) => `<tr><td class="mono">${ymdToFr(m.d)}</td><td>${esc(m.t)}</td><td>${SURF_FR[m.s] || esc(m.s)}</td><td>${esc(m.r)}</td><td>${m.opp ? `<a href="#tennis-${S.tour}~${esc(m.opp)}">${esc(m.oppName)}</a>` : esc(m.oppName)}</td><td class="mono">${esc(m.sc)}</td><td>${form(m.won ? "V" : "D")}</td><td>${m.opp ? `<button class="btn ghost sm" type="button" data-tduel="${esc(p.id)},${esc(m.opp)},${esc(m.s || "Hard")}">Duel</button>` : ""}</td></tr>`).join("")}</tbody></table></div></section>`;
}
const IDX_INFO = {
  service: "Points gagnés au service, corrigés du niveau des adversaires (rang parmi les joueurs du circuit, 100 = le meilleur).",
  retour: "Points gagnés au retour, corrigés du niveau des adversaires (rang parmi les joueurs du circuit, 100 = le meilleur).",
  domination: "Part des jeux gagnés sur la saison (40 % = 0, 60 % = 100).",
  clutch: "Tie-breaks et sets décisifs gagnés (lissé quand l'échantillon est petit).",
  forme: "Victoires sur les 10 derniers matchs (lissé).",
  surface: "Victoires sur la surface du match (lissé).",
  global: "Rang Elo parmi les joueurs du circuit ayant au moins 8 matchs (100 = le meilleur).",
};
function duelBars(rows, a, b) {
  return rows.map(([label, va, vb, info]) => { const hi = va == null || vb == null ? 0 : va > vb ? 1 : vb > va ? 2 : 0;
    return `<div class="duel"><div class="duel-top"><b class="${hi === 1 ? "up" : ""}">${va ?? "–"}</b><span>${esc(label)}${info ? ` <i class="info" title="${esc(info)}">i</i>` : ""}</span><b class="${hi === 2 ? "up" : ""}">${vb ?? "–"}</b></div><div class="duel-bars"><div class="l"><i class="${hi === 1 ? "up" : ""}" style="width:${va ?? 0}%"></i></div><div class="r"><i class="${hi === 2 ? "up" : ""}" style="width:${vb ?? 0}%"></i></div></div></div>`; }).join("");
}
const rec = (x) => (x && x.w + (x.l ?? x.n - x.w) > 0 ? `${x.w}-${x.l ?? x.n - x.w}` : "–");
const pctTxt = (x) => (x?.pct != null ? x.pct + " %" : "–");
function tierBox(p, surface, opp = null) {
  const t = p.tiers || {}; const sf = p.surf?.[surface];
  const box = (l, x) => `<div class="tbox"><small>${l}</small><b class="${x?.pct >= 55 ? "good" : x?.pct != null && x.pct < 45 ? "bad" : ""}">${pctTxt(x)}</b><span>${x ? (x.w + x.l) + " matchs" : "–"}</span></div>`;
  return `<section class="card tier"><div style="display:flex;gap:12px;align-items:center">${avatar(p)}<div><h3>${esc(p.name)}</h3><span class="muted" style="font-size:.8rem">Bilan 2026 selon le niveau de l'adversaire</span></div></div>
  <div class="tboxes">${box("Global", { w: p.w, l: p.l, pct: p.winPct })}${box("Sur " + (SURF_FR[surface] || surface).toLowerCase(), sf)}${box("Contre le top 10", t.top10)}${box("Contre les 11e-50e", t.top50)}${box("Contre les autres", t.rest)}${opp?.style?.label ? box(esc(`Face au style de ${opp.name} (${opp.style.label.toLowerCase()})`), p.vsStyle?.[opp.style.label]) : ""}</div></section>`;
}
/* Carte de duel façon matchup : probabilités, style, bilan contre le style adverse, forme, surface, face-à-face, Elo, value. */
function mxDuel(h) {
  const a = h.a, b = h.b, sf = h.surface || "Hard", pa = h.prob, pb = pa == null ? null : 100 - pa;
  const vs = (p, q) => (p.style && q.style ? p.vsStyle?.[q.style.label] : null);
  const form = (p) => String(p.form || "").slice(-5).split("").map((x) => `<i class="${x === "V" ? "w" : ""}">${x}</i>`).join("");
  const today = (S.tennis[S.tour]?.today || []).find((m) => [m.p1, m.p2].map(String).sort().join() === [a.id, b.id].map(String).sort().join());
  const oA = today?.odds ? (String(today.p1) === String(a.id) ? today.odds.o1 : today.odds.o2) : null;
  const card = (p, q, prob, cls) => { const v = vs(p, q); return `<div class="mx-pcard ${cls}"><div class="mx-pc-top"><div><b>${esc(p.name)}</b><span class="dim">${p.style ? esc(p.style.label) : "Style non classé"}</span></div><div class="mx-pc-prob"><b>${prob == null ? "–" : prob + "%"}</b><span class="dim">probabilité</span></div></div>
    ${v ? `<div class="mx-vs"><span class="dim">Bilan vs style <b>${esc(q.style.label)}</b></span><div class="mx-vsbar"><b>${v.w}V</b><i style="--w:${v.pct}%"></i><span class="dim">${v.l}D</span><span class="mx-tag good">${v.pct}%</span></div></div>` : ""}
    ${p.form ? `<div class="mx-form"><span class="dim">Forme :</span>${form(p)}</div>` : ""}</div>`; };
  const sA = a.surf?.[sf]?.pct, sB = b.surf?.[sf]?.pct, eA = a.eloS?.[sf] || a.elo, eB = b.eloS?.[sf] || b.elo;
  const fav = pa != null && pa >= 50 ? a : b, favP = Math.max(pa ?? 0, pb ?? 0);
  const v1 = vs(a, b);
  return `<div class="mx mx-duel"><div class="mx-duelhead"><span class="mx-schip">${surfName(sf)}</span>${h.bestOf === 5 ? '<span class="mx-schip">Meilleur des 5 sets</span>' : ""}</div>
  <div class="mx-pcards">${card(a, b, pa, "a")}${card(b, a, pb, "b")}</div>
  ${pa != null ? `<div class="mx-probbar"><span>${esc(a.name.split(" ").slice(-1)[0])}</span><small>PROBABILITÉ DE VICTOIRE</small><span>${esc(b.name.split(" ").slice(-1)[0])}</span><div class="mx-pb"><i style="width:${pa}%"></i></div></div>` : ""}
  <div class="mx-tiles4"><div><small>SURFACE (${esc(surfName(sf).toUpperCase())})</small><b class="${(sA ?? 0) >= (sB ?? 0) ? "good" : ""}">${sA != null && sB != null ? (sA >= sB ? "+" : "") + (sA - sB) + "%" : "–"}</b><span class="dim">${esc(a.name.split(" ").slice(-1)[0])} ${sA ?? "–"}% · ${esc(b.name.split(" ").slice(-1)[0])} ${sB ?? "–"}%</span></div>
  <div><small>H2H</small><b>${h.career ? `${h.career.a}-${h.career.b}` : "–"}</b><span class="dim">carrière</span></div>
  <div><small>ELO ${esc(surfName(sf).toUpperCase())}</small><b>${eA || "–"}</b><span class="dim">vs ${eB || "–"}</span></div>
  <div><small>FORME (5 DERNIERS)</small><b>${String(a.form || "").slice(-5).split("").filter((x) => x === "V").length}-${String(b.form || "").slice(-5).split("").filter((x) => x === "V").length}</b><span class="dim">victoires</span></div></div>
  <div class="mx-insights">${v1 ? `<div class="mx-card"><h3 class="blue">⚡ INSIGHT STYLE</h3><p><b class="good">${esc(a.style.label)} vs ${esc(b.style.label)}</b> : ${esc(a.name)} gagne ${v1.pct} % de ses matchs face à ce style (${v1.w}V-${v1.l}D).</p></div>` : ""}
  ${oA && pa != null ? (() => { const fair = Math.round((100 / pa) * 100) / 100, val = Math.round((oA * pa / 100 - 1) * 100); return `<div class="mx-card"><h3 class="gold">💰 DÉTECTION DE VALUE</h3><div class="mx-line" style="border:0"><span>Cote ${esc(today.odds.book || "bookmaker")} ${esc(a.name)}</span><b>${Number(oA).toFixed(2)}</b></div><div class="mx-line"><span>Cote juste Jeu Décisif</span><b>${fair.toFixed(2)}</b></div><span class="mx-tag ${val > 0 ? "good" : "bad"}">${val > 0 ? "✓ Value positive" : "Pas de value"} (${val > 0 ? "+" : ""}${val} %)</span></div>`; })() : `<div class="mx-card"><h3 class="gold">💰 COTE JUSTE</h3><p>${pa != null ? `${esc(fav.name)} : cote juste ${(100 / favP).toFixed(2)}. Au-dessus de cette cote chez ton bookmaker, le pari a de la value.` : "Probabilité indisponible."}</p></div>`}</div></div>`;
}
const surfName = (s) => ({ Hard: "Dur", Clay: "Terre battue", Grass: "Gazon", Carpet: "Moquette" })[s] || s || "";
function h2hHtml(h) {
  const a = h.a, b = h.b, sf = h.surface || "Hard";
  const wa = h.meetings.filter((m) => m.winner === a.id).length, wb = h.meetings.length - wa;
  const sp = (p, k) => p.surf?.[k]?.pct ?? null;
  const hasNew = a.idx && Object.keys(a.idx).length && b.idx && Object.keys(b.idx).length;
  const surfIdx = (p) => p.idx?.[sf] ?? null;
  return `${mxDuel(h)}<div class="duel-hero"><div class="dp">${avatar(a, "lg")}<a class="plink" href="#tennis-${S.tour}~${esc(a.id)}"><b>${esc(a.name)}</b></a><span class="muted mono">${a.rank ? "n° " + a.rank : "non classé top 150"}${a.elo ? " · Elo " + a.elo : ""}</span>${styTag(a.style?.label)}</div>
  <div class="dmid">${h.prob != null ? `<div class="big mono">${h.prob}<small>%</small> <span class="dim">–</span> ${100 - h.prob}<small>%</small></div><div class="muted" style="font-size:.78rem">chances de victoire sur ${(SURF_FR[sf] || sf).toLowerCase()} ${h.model ? "(Elo + modèle point par point)" : "(modèle Elo)"}</div><div class="pbar" style="margin-top:8px"><i style="width:${h.prob}%"></i></div>` : ""}<div class="muted" style="font-size:.8rem;margin-top:8px">Face-à-face ${h.career ? `en carrière : <b style="color:var(--ink)">${h.career.a} - ${h.career.b}</b> · saison` : "2026"} : <b style="color:var(--ink)">${wa} - ${wb}</b></div></div>
  <div class="dp">${avatar(b, "lg")}<a class="plink" href="#tennis-${S.tour}~${esc(b.id)}"><b>${esc(b.name)}</b></a><span class="muted mono">${b.rank ? "n° " + b.rank : "non classé top 150"}${b.elo ? " · Elo " + b.elo : ""}</span>${styTag(b.style?.label)}</div></div>
  ${h.ai?.text ? `<section class="ai-auto"><div class="ai-auto-head">${I.spark}<b>L'analyse de l'IA</b><span class="dim">rédigée à ${fmtTime(new Date(h.ai.t).toISOString())}, à partir de nos statistiques</span></div>${aiBox(md(h.ai.text))}</section>` : ``}
  ${a.style && b.style ? `<section class="card matchup"><h3>Le duel des styles</h3><div class="mu"><div><span class="pill gold">${esc(a.style.label)}</span><b class="mono">${a.vsStyle?.[b.style.label] ? a.vsStyle[b.style.label].pct + " %" : "–"}</b><span class="muted">de victoires de ${esc(a.name)} face aux « ${esc(b.style.label.toLowerCase())} »${a.vsStyle?.[b.style.label] ? ` (${a.vsStyle[b.style.label].w}-${a.vsStyle[b.style.label].l})` : ""}</span></div><span class="vs">vs</span><div><span class="pill gold">${esc(b.style.label)}</span><b class="mono">${b.vsStyle?.[a.style.label] ? b.vsStyle[a.style.label].pct + " %" : "–"}</b><span class="muted">de victoires de ${esc(b.name)} face aux « ${esc(a.style.label.toLowerCase())} »${b.vsStyle?.[a.style.label] ? ` (${b.vsStyle[a.style.label].w}-${b.vsStyle[a.style.label].l})` : ""}</span></div></div><p class="dim" style="font-size:.74rem">12 derniers mois. Sous 5 matchs, le pourcentage est peu fiable.</p></section>` : ""}
  ${hasNew ? `<section class="card"><h3 style="margin-bottom:6px">Index de performance</h3><div class="muted" style="display:flex;justify-content:space-between;font-size:.8rem;margin-bottom:6px"><span>${esc(a.name)}</span><span>${esc(b.name)}</span></div>
    ${duelBars([...(a.idx.service != null && b.idx.service != null ? [["Service", a.idx.service, b.idx.service, IDX_INFO.service], ["Retour", a.idx.retour, b.idx.retour, IDX_INFO.retour]] : []), ["Domination (jeux)", a.idx.domination, b.idx.domination, IDX_INFO.domination], ["Clutch", a.idx.clutch, b.idx.clutch, IDX_INFO.clutch], ["Forme", a.idx.forme, b.idx.forme, IDX_INFO.forme], ["Sur " + (SURF_FR[sf] || sf).toLowerCase(), surfIdx(a), surfIdx(b), IDX_INFO.surface], ["Global", a.idx.global, b.idx.global, IDX_INFO.global]], a, b)}</section>
  ${a.style || b.style ? `<section class="card"><h3 style="margin-bottom:8px">Styles de jeu</h3><div class="grid2">${[a, b].map((p) => `<div><b>${esc(p.name)}</b> ${p.style ? `<span class="pill gold">${esc(p.style.label)}</span><p class="muted" style="font-size:.85rem;margin-top:6px">${esc(p.style.desc)}</p>${p.style.tags?.length ? `<div class="chips" style="flex-wrap:wrap">${p.style.tags.map((x) => `<span class="pill neutral">${esc(x)}</span>`).join("")}</div>` : ""}` : `<p class="dim">Pas assez de matchs avec statistiques.</p>`}</div>`).join("")}</div></section>` : ""}
  ${h.model ? projHtml(h, a, b) : ""}
  <section class="card"><h3 style="margin-bottom:10px">Moments clés</h3>${vsRows([["Jeux gagnés", a.games, b.games, "%"], ["Sets gagnés", a.sets, b.sets, "%"], ["Tie-breaks gagnés", a.tb?.pct, b.tb?.pct, "%"], ["Sets décisifs gagnés", a.dec?.pct, b.dec?.pct, "%"], ["Gagne après avoir perdu le 1er set", a.comeback?.pct, b.comeback?.pct, "%"], ["Gagne après avoir pris le 1er set", a.lead?.pct, b.lead?.pct, "%"]], a.name, b.name)}
    <p class="dim" style="font-size:.76rem;margin-top:8px">Tie-breaks : ${rec(a.tb)} / ${rec(b.tb)} · Sets décisifs : ${rec(a.dec)} / ${rec(b.dec)} · Après 1er set perdu : ${rec(a.comeback)} / ${rec(b.comeback)}</p></section>
  <div class="grid2">${tierBox(a, sf, b)}${tierBox(b, sf, a)}</div>` : ""}
  <section class="card"><h3 style="margin-bottom:10px">Par surface</h3>${vsRows([["Victoires (saison)", a.winPct, b.winPct, "%"], ["Sur dur", sp(a, "Hard"), sp(b, "Hard"), "%"], ["Sur terre battue", sp(a, "Clay"), sp(b, "Clay"), "%"], ["Sur gazon", sp(a, "Grass"), sp(b, "Grass"), "%"], ...(a.serve || b.serve ? [["1res balles", a.serve?.first, b.serve?.first, "%"], ["Points gagnés 1re balle", a.serve?.firstWon, b.serve?.firstWon, "%"], ["Points gagnés 2e balle", a.serve?.secondWon, b.serve?.secondWon, "%"], ["Balles de break sauvées", a.serve?.bpSaved, b.serve?.bpSaved, "%"], ["Retours gagnés sur 1re balle", a.serve?.ret1, b.serve?.ret1, "%"], ["Retours gagnés sur 2e balle", a.serve?.ret2, b.serve?.ret2, "%"], ["Balles de break converties", a.serve?.bpConv, b.serve?.bpConv, "%"], ["Aces par match", a.serve?.acesPerMatch, b.serve?.acesPerMatch], ["Doubles fautes par match", a.serve?.dfPerMatch, b.serve?.dfPerMatch]] : [])], a.name, b.name)}</section>
  ${h.meetings.length ? `<div class="tablewrap"><table><thead><tr><th>Date</th><th>Tournoi</th><th>Surface</th><th>Vainqueur</th><th>Score</th></tr></thead><tbody>${h.meetings.map((m) => `<tr><td class="mono">${ymdToFr(m.d)}</td><td>${esc(m.t)}</td><td>${SURF_FR[m.s] || esc(m.s)}</td><td>${esc(m.winner === a.id ? a.name : b.name)}</td><td class="mono">${esc(m.sc)}</td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">Aucun affrontement entre eux en 2026.</p>`}
  ${hasNew ? `<p class="dim" style="font-size:.76rem">${h.model ? "Calculé sur les deux dernières saisons ATP : scores, statistiques de chaque match au service et au retour (source BALLDONTLIE)." : "Calculé à partir des scores de la saison. Les stats au service ne sont pas disponibles avec la formule actuelle."}</p>` : ""}`;
}

/* Cotes justes de tous les marchés, avec vérification instantanée de la cote trouvée chez son bookmaker */
function fairHtml(list) {
  const groups = [...new Set(list.map((x) => x.group))];
  return `<details class="fair" open><summary><b>Toutes les cotes justes</b> <span class="muted" style="font-size:.8rem">· entre la cote de ton bookmaker pour voir tout de suite si c'est une value</span></summary>
  ${groups.map((g) => `<h4 style="margin:12px 0 6px">${esc(g)}</h4><div class="tablewrap"><table class="fairt"><thead><tr><th>Pari</th><th class="num">Chances</th><th class="num">Cote juste</th><th class="num">Ta cote</th><th>Verdict</th></tr></thead><tbody>${list.filter((x) => x.group === g).map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${String(x.prob).replace(".", ",")} %</td><td class="num"><b>${x.fair.toFixed(2)}</b></td><td class="num"><input class="evin" inputmode="decimal" data-evp="${x.prob}" placeholder="ex. ${(x.fair * 1.08).toFixed(2)}" aria-label="Ta cote pour ${esc(x.label)}"></td><td class="evout"></td></tr>`).join("")}</tbody></table></div>`).join("")}
  <p class="dim" style="font-size:.76rem">Cote juste = cote sans marge correspondant à nos chances. Une cote supérieure est une value selon le modèle, pas une certitude.</p></details>`;
}
function projHtml(h, a, b) {
  const m = h.model, p = m.proj;
  const parts = `<div class="tboxes">${[["Modèle Elo", m.elo != null ? m.elo + " %" : "–"], ["Modèle point par point", m.point != null ? m.point + " %" : "–"], ["Estimation finale", (m.prob ?? "–") + " %"]].map(([l, v]) => `<div class="tbox"><small>${l}</small><b>${v}</b><span>${esc(a.name)}</span></div>`).join("")}</div>`;
  if (!p) return `<section class="card"><h3>Projection du match</h3>${parts}</section>`;
  const sets = Object.entries(p.sets).sort((x, y) => y[1] - x[1]);
  return `<section class="card"><div class="card-head"><h3>Projection du match</h3><span class="muted" style="font-size:.8rem">Sur ${(SURF_FR[h.surface] || h.surface).toLowerCase()}, au meilleur des ${h.bestOf || 3} sets</span></div>${parts}
  ${vsRows([["Points gagnés sur son service (face à cet adversaire)", p.pointA, p.pointB, "%"], ["Jeux de service gagnés", Math.round(p.holdA * 100), Math.round(p.holdB * 100), "%"]], a.name, b.name)}
  <div class="grid2" style="margin-top:12px"><div><h4 style="margin-bottom:6px">Score en sets</h4>${bars(sets.map(([k, v]) => [k.replace("-", " – ") + (Number(k[0]) > Number(k[2]) ? " pour " + a.name : " pour " + b.name), v]))}</div>
  <div><h4 style="margin-bottom:6px">Nombre de jeux</h4><p class="muted" style="font-size:.85rem">Environ <b style="color:var(--ink)">${String(p.expectedGames).replace(".", ",")}</b> jeux attendus · tie-break dans le match : <b style="color:var(--ink)">${p.tiebreak} %</b></p>${bars(Object.entries(p.overGames).map(([l, v]) => ["Plus de " + String(l).replace(".", ","), v]))}</div></div>
  ${m.fatigueShift ? `<p class="dim" style="font-size:.78rem">Correction de fatigue appliquée (temps passé sur le court dans le tournoi) : ${m.fatigueShift > 0 ? "+" : ""}${Math.round(m.fatigueShift * 25)} points environ.</p>` : ""}
  ${m.fair?.length ? fairHtml(m.fair) : ""}
  <p class="dim" style="font-size:.76rem">Méthode : points gagnés au service et au retour de chaque joueur sur la surface (matchs récents pondérés, corrigés du niveau des adversaires), probabilité de gagner chaque jeu, tie-break et set calculée exactement, puis combinée au classement Elo. Une projection n'est pas une certitude.</p></section>`;
}
async function runDuel(a, b, surf, scroll = true) {
  S.h2h.s = surf || "Hard";
  S.h2h.res = await api(`/api/tennis?tour=${S.tour}&h2h=${encodeURIComponent(a)},${encodeURIComponent(b)}&s=${S.h2h.s}&bo=${S.h2h.bo || 3}`);
  render(); if ($("#h2h-a")) { $("#h2h-a").value = a; $("#h2h-b").value = b; }
  if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
}

const betText = (t) => (t.auto?.selections?.length ? t.auto.selections.map((x) => `${x.match} : ${x.market} @ ${x.odd.toFixed(2)}`).join("\n") + (t.auto.selections.length > 1 ? `\nCombiné @ ${Number(t.odds).toFixed(2)}` : "") : `${t.match} : ${t.bet} @ ${Number(t.odds).toFixed(2)}`);

/* ---------- Pronostics ---------- */
const profit = (b) => (b.status === "won" ? b.units * (b.odds - 1) : b.status === "lost" ? -b.units : 0);
function summary(bets) {
  const done = bets.filter((b) => b.status === "won" || b.status === "lost");
  const won = done.filter((b) => b.status === "won").length;
  const bal = done.reduce((s, b) => s + profit(b), 0), staked = done.reduce((s, b) => s + b.units, 0);
  return { n: done.length, rate: done.length ? Math.round((won / done.length) * 100) : 0, bal, roi: staked ? (bal / staked) * 100 : 0 };
}
function tipCard(t) {
  return `<article class="tip ${t.cat}"><div class="row"><span class="pill ${t.cat}">${LABEL[t.cat]}</span><span>${esc(t.sport)} · ${fmtDay(t.date)}</span></div>${t.author === "Agent IA" ? `<span class="ai-tag">${I.spark}<span>Pari publié par l'agent IA</span></span>` : ""}<h3 style="font-size:1.3rem">${esc(t.match)}</h3>${t.auto?.selections?.length > 1 ? `<ul class="legs">${t.auto.selections.map((x) => `<li><b>${esc(x.market)}</b> · ${esc(x.match)} · ${x.odd.toFixed(2)} <span class="dim">(${x.prob} %)</span></li>`).join("")}</ul>` : `<div style="font-weight:700">▪️ ${esc(t.bet)} @${Number(t.odds).toFixed(2)} <span class="dim">(${{ safe: "1,5 %", medium: "1 %", fun: "0,5 %" }[t.cat] || "1 %"})</span></div>`}<div class="row"><span class="odds">${Number(t.odds).toFixed(2)}</span><span>${t.prob != null ? `<b style="color:var(--ink)">${t.prob} %</b> de chances selon nos analyses · ` : ""}cote : ${Math.round(100 / t.odds)} %</span></div><button class="btn ghost copybet" type="button" data-copy="${esc(betText(t))}">Copier le pari</button>${t.analysis ? `<div class="tip-an">${md(t.analysis)}</div>` : ""}${t.proofAt ? `<button class="proof-btn" data-proof="${proofUrl(t)}" type="button"><img src="${proofUrl(t)}" alt="Capture du pari" loading="lazy">Voir la capture du pari</button>` : ""}</article>`;
}
const CAT_INFO = {
  safe: ["Safe", "Cote jusqu'à 1,69", "Paris vérifiés, sûrs sur le papier", "Mise 1 à 1,5 %"],
  medium: ["Fun", "Cote de 1,70 à 2,79", "Paris vérifiés, souvent en combiné", "Mise 0,75 à 1 %"],
  fun: ["Ultra fun", "Cote de 2,80 et plus", "Combinés et échelles vérifiés", "Mise 0,2 à 0,75 %"],
};
const FAM = { nba: "NBA", tennis: "Tennis", aces: "Aces" };
const pct = (x) => String(x).replace(".", ",") + " %";
const oddTxt = (o, known) => known ? "@" + Number(o).toFixed(2) : "cote mini " + Number(o).toFixed(2);
function propRow(p) {
  if (!p.legs) return "";
  const mark = (st) => st === "won" ? ' <span class="st-won">✅</span>' : st === "lost" ? ' <span class="st-lost">✖️</span>' : st === "void" ? ' <span class="dim">(annulé)</span>' : "";
  const sport = [...new Set(p.legs.map((l) => l.sport))].map((x) => x === "Tennis" ? "#Tennis 🎾" : "#NBA 🏀").join(" ");
  const where = [...new Set(p.legs.map((l) => l.league).filter(Boolean))].slice(0, 2).join(" · ");
  const book = (l) => l.book ? ` – ${esc(l.book)}` : "";
  let lines;
  if (p.ladder) lines = p.legs.map((l) => `<li>▪️ ${esc(l.market)} ${oddTxt(l.odd || l.fair, !!l.odd)} <b>(${pct(l.stake)})</b>${book(l)}${mark(l.status)}</li>`).join("");
  else if (p.legs.length === 1) { const l = p.legs[0]; lines = `<li>▪️ ${esc(l.market)} ${oddTxt(p.odd || p.fair, !!p.odd)} <b>(${pct(p.stake || 1)})</b>${book(l)}${mark(p.status)}</li>`; }
  else lines = `${p.legs.map((l) => `<li>▪️ ${esc(l.market)} <span class="dim">${l.odd ? "@" + Number(l.odd).toFixed(2) : ""}</span>${mark(l.status)}</li>`).join("")}<li class="combo-tot">Combiné ${oddTxt(p.odd || p.fair, !!p.odd)} <b>(${pct(p.stake || 1)})</b>${mark(p.status)}</li>`;
  const why = p.pourquoi || String(p.analysis || "").replace(/\*\*Risque :\*\*[\s\S]*/, "").replace(/[-*#]/g, " ").replace(/\s+/g, " ").trim().slice(0, 260);
  const copy = p.ladder ? p.legs.map((l) => `${l.market} ${oddTxt(l.odd || l.fair, !!l.odd)} (${pct(l.stake)})`).join("\n") : `${p.legs.map((l) => l.market).join(" + ")} ${oddTxt(p.odd || p.fair, !!p.odd)} (${pct(p.stake || 1)})`;
  return `<article class="ptip ${p.status}"><div class="ptip-top"><span class="ptag">${sport}</span><span class="dim">${esc(where)}</span>${p.ladder ? '<span class="pill neutral">Échelle</span>' : p.legs.length > 1 ? `<span class="pill neutral">Combiné ${p.legs.length}</span>` : ""}</div>
  <div class="ptip-match">${esc([...new Set(p.legs.map((l) => l.match))].join(" · "))}</div>
  <ul class="plines">${lines}</ul>
  <p class="pwhy">${esc(why)}</p>
  <div class="ptip-bottom"><span class="dim">${p.prob} % de chances${p.ladder ? " (1er palier)" : ""} · ${p.confiance === "chiffres" ? "publié sur les chiffres" : p.confiance === "prudence" ? "avis partagé, petite mise" : "vérifié par l'analyse complète"}${p.ev >= 1.02 ? ` · <span class="pill safe">Value +${Math.round((p.ev - 1) * 100)} %</span>` : ""}</span><button class="btn ghost copybet" type="button" data-copy="${esc(copy)}">Copier</button></div>
  <details class="pmore"><summary>Analyse complète</summary><div class="tip-an">${md(p.analysis || "")}</div></details></article>`;
}
function vProposes() {
  const d = S.prop;
  const today = d?.today?.list || [], yest = d?.yesterday?.list || [];
  return `<div class="head"><div><span class="eyebrow">Espace membres</span><h1>Nos paris du jour</h1><p class="lede">Au plus un pari par match, avec la cote française et l'analyse déjà prête.</p></div></div>
  ${pushBox()}${errBox("prop")}${d?.message ? empty(d.message) : ""}
  <details class="ai-details method"><summary><b>Comment on choisit nos paris</b></summary>
  <ul style="margin:.6rem 0 .2rem;padding-left:1.1rem;line-height:1.55">
    <li><b>NBA</b> · Vainqueur, handicap et total de points, prolongations comprises, à partir des points marqués et encaissés, du rythme, du repos et des absences.</li>
    <li><b>Tennis</b> · Niveau Elo, surface, forme récente, face-à-face et statistiques de service et de retour.</li>
    <li><b>Joueurs NBA</b> · Points, rebonds, passes, 3 points et combinaisons : seulement des paliers proposés par les bookmakers (15, 20, 25 points, 4, 6, 8 rebonds…), sur les séries du joueur, son temps de jeu et la défense adverse.</li>
    <li><b>Cote minimum 1,50</b> · En dessous, le gain ne vaut pas le risque : aucun pari n'est publié sous 1,50.</li>
    <li>La cote française est comparée à notre probabilité et au consensus des bookmakers. Les analyses sont rédigées à l'avance, avant la publication du pari.</li>
    <li><b>Nos limites :</b> une blessure annoncée au dernier moment, la motivation ou la météo ne sont pas toujours prises en compte. Aucun pari n'est certain.</li>
  </ul></details>
  ${d?.tonight?.list?.length ? `<section><h2>Cette nuit en NBA</h2><p class="dim">Publiés dans la journée pour les matchs de la nuit (heure de Paris). Aucun pari n'est certain : ne mise que ce que tu peux perdre. 18+.</p><div class="tips">${d.tonight.list.map(propRow).join("")}</div></section>` : ""}
  ${!d ? skel(3) : `<section${d?.tonight?.list?.length ? ' style="margin-top:1.5rem"' : ""}><h2>Aujourd'hui</h2>${today.length ? `<div class="tips">${today.map(propRow).join("")}</div>` : empty("Pas encore de pari proposé aujourd'hui.", "Un pari n'est publié que s'il passe tous nos filtres.")}</section>
  ${yest.length ? `<section style="margin-top:1.5rem"><h2>Hier</h2><div class="tips">${yest.map(propRow).join("")}</div></section>` : ""}`}
  <section class="card" style="margin-top:1.5rem"><h2>Les stats du soir</h2><p>Joueurs NBA, lignes, séries et défense adverse par poste : tout est dans l'onglet <a href="#joueurs">Joueurs NBA</a>.</p></section>`;
}
/* ---------- Joueurs NBA (façon matchup) : nos stats, séries par ligne, défense adverse par poste ---------- */
const PL_STATS = [["pts","Points"],["reb","Rebonds"],["ast","Passes"],["fg3m","3 pts"],["pr","Pts+Reb"],["pa","Pts+Pas"],["ra","Reb+Pas"],["stl","Interceptions"],["blk","Contres"]];
const PL_F = { pts:(g)=>g.pts, reb:(g)=>g.reb, ast:(g)=>g.ast, fg3m:(g)=>g.fg3m, pr:(g)=>g.pts+g.reb, pa:(g)=>g.pts+g.ast, ra:(g)=>g.reb+g.ast, stl:(g)=>g.stl, blk:(g)=>g.blk };
const POSN = { G:"Arrières", F:"Ailiers", C:"Pivots" };
const POS1 = { G:"arrières", F:"ailiers", C:"pivots" };
const plS = () => (S.plv ||= { stat:"pts", game:"", q:"", b2b:false, small:true, sort:"score", inj:false, open:null, line:null, pick:true });
const PICK_KEYS = new Set(["pts", "reb", "ast", "fg3m", "pr", "pa", "ra"]);
const pickTxt = (st) => st?.pick ? `Palier 1,50+ : au moins ${st.pick.n} · cote mini ${Number(st.pick.fair).toFixed(2).replace(".", ",")}` : "Pas de palier à 1,50+";
const nf = (v, d = 1) => v == null || !Number.isFinite(+v) ? "–" : Number(v).toLocaleString("fr-FR", { maximumFractionDigits: d });
const tone = (s) => s >= 70 ? "good" : s >= 55 ? "mid" : "bad";
const toneTxt = (s) => s >= 70 ? "Favorable" : s >= 55 ? "Neutre" : "Défavorable";
const pctTone = (p) => p == null ? "" : p >= 65 ? "good" : p >= 45 ? "mid" : "bad";
function ring(v, size = 64) {
  const r = size / 2 - 5, c = 2 * Math.PI * r, f = Math.max(0, Math.min(100, v || 0)) / 100;
  return `<svg class="mx-ring ${tone(v)}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-label="Score ${v} sur 100"><circle cx="${size/2}" cy="${size/2}" r="${r}" class="bg"/><circle cx="${size/2}" cy="${size/2}" r="${r}" class="fg" stroke-dasharray="${c*f} ${c}" transform="rotate(-90 ${size/2} ${size/2})"/><text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle">${v ?? "–"}</text></svg>`;
}
function plFiltered() {
  const v = plS(), d = S.pl;
  if (!d?.players) return [];
  const q = v.q.trim().toLowerCase();
  const list = d.players.filter((p) => (!v.game || String(p.game) === v.game) && (!q || p.name.toLowerCase().includes(q) || p.team.toLowerCase() === q) && (!v.b2b || p.b2b) && (!v.small || (p.min || 0) >= 18) && (!v.pick || !PICK_KEYS.has(v.stat) || !!p.stats[v.stat]?.pick) && !(p.injury && /out/i.test(p.injury.status)));
  const k = v.sort === "avg" ? (p) => p.stats[v.stat]?.l10 ?? -1 : v.sort === "l10" ? (p) => p.stats[v.stat]?.h.l10 ?? -1 : (p) => p.stats[v.stat]?.score ?? -1;
  return list.sort((a, b) => k(b) - k(a));
}
function vJoueurs() {
  const v = plS(), d = S.pl;
  const head = `<div class="head"><div><span class="eyebrow">NBA · stats joueurs</span><h1>Matchups du soir</h1><p class="lede">Séries sur les 5, 10 et 20 derniers matchs, face à l'adversaire et défense adverse par poste. Calculé par Jeu Décisif à partir des feuilles de match.</p></div></div>`;
  if (!d) return head + (errBox("pl") || skel(4));
  if (d.error) return head + empty(d.error);
  const loadNote = d.loading ? `<p class="dim" style="margin:0 0 10px">Chargement de la saison en cours (matchs jusqu'au ${esc((d.loading.done || "").split("-").reverse().join("/"))}) : les séries se complètent toutes les 5 minutes.</p>` : "";
  const list = plFiltered(), lab = PL_STATS.find((x) => x[0] === v.stat)[1];
  const top = list.filter((p) => !PICK_KEYS.has(v.stat) || p.stats[v.stat]?.pick).slice(0, 3);
  const inj = d.injuries || [], b2b = d.backToBack || [];
  return `<div class="mx">${head}${loadNote}
  <div class="mx-tabs" role="tablist">${PL_STATS.map(([k, l]) => `<button type="button" role="tab" aria-selected="${k === v.stat}" class="mx-tab ${k === v.stat ? "on" : ""}" data-plstat="${k}">${l}</button>`).join("")}</div>
  <div class="mx-row"><select id="pl-game" aria-label="Match"><option value="">Tous les matchs</option>${(d.games || []).map((g) => `<option value="${g.id}" ${String(g.id) === v.game ? "selected" : ""}>${esc(g.away)} @ ${esc(g.home)}</option>`).join("")}</select><input id="pl-q" type="search" placeholder="Rechercher un joueur" value="${esc(v.q)}" aria-label="Rechercher un joueur"></div>
  <div class="mx-chips"><button type="button" class="mx-chip ${v.inj ? "on" : ""}" data-pltoggle="inj">🚑 Absents <b>${inj.length}</b></button><button type="button" class="mx-chip ${v.b2b ? "on" : ""}" data-pltoggle="b2b">😴 Back-to-back <b>${b2b.length}</b></button><button type="button" class="mx-chip ${v.small ? "on" : ""}" data-pltoggle="small">👤 Masquer petits rôles</button>${PICK_KEYS.has(v.stat) ? `<button type="button" class="mx-chip ${v.pick ? "on" : ""}" data-pltoggle="pick">🎯 Cote 1,50+ seulement</button>` : ""}</div>
  ${v.inj ? `<section class="mx-card"><h3>Absents et incertains</h3>${inj.length ? inj.map((x) => `<div class="mx-line"><span><b>${esc(x.n)}</b> <span class="dim">${esc(x.team)}</span></span><span class="mx-tag ${/out/i.test(x.status) ? "bad" : "mid"}">${esc(x.status || "?")}</span></div>`).join("") : empty("Aucun absent signalé.")}</section>` : ""}
  <div class="mx-kpis"><div><small>Matchs</small><b>${(d.games || []).length}</b><span>ce soir</span></div><div><small>Joueurs analysés</small><b>${d.players.length}</b></div><div><small>Absences</small><b>${inj.filter((x) => /out/i.test(x.status)).length}</b><span>out</span></div></div>
  ${top.length ? `<h2 class="mx-h">🏆 Meilleurs matchups · ${lab}</h2><div class="mx-top">${top.map((p, i) => { const st = p.stats[v.stat]; return `<button type="button" class="mx-topcard ${i === 0 ? "first" : ""}" data-plopen="${p.id}"><span class="mx-medal">${["🥇","🥈","🥉"][i]}</span><b>${esc(p.name)}</b><span class="dim">${esc(p.team)} ${p.home ? "vs" : "@"} ${esc(p.opp)}</span>${ring(st.score, 78)}<span class="mx-tone ${tone(st.score)}">${toneTxt(st.score)}</span><span class="dim">Ligne ${nf(st.line)} · ${st.h.l10 ?? "–"} % sur 10</span>${PICK_KEYS.has(v.stat) ? `<span class="dim"><b>${pickTxt(st)}</b></span>` : ""}</button>`; }).join("")}</div>` : ""}
  <div class="mx-listhead"><h2>${list.length} joueurs</h2><label>Trier par <select id="pl-sort"><option value="score" ${v.sort === "score" ? "selected" : ""}>Score</option><option value="l10" ${v.sort === "l10" ? "selected" : ""}>% 10 derniers</option><option value="avg" ${v.sort === "avg" ? "selected" : ""}>Moyenne</option></select></label></div>
  <div class="mx-list">${list.slice(0, 120).map((p) => { const st = p.stats[v.stat]; return `<button type="button" class="mx-player" data-plopen="${p.id}"><span class="mx-team">${esc(p.team)}</span><span class="mx-who"><b>${esc(p.name)}</b><span class="dim">${p.home ? "vs" : "@"} ${esc(p.oppName)} ${p.pos ? `<span class="mx-pos">${POSN[p.pos] || ""}</span>` : ""}${p.b2b ? ` <span class="mx-pos">B2B</span>` : ""}${p.injury ? ` <span class="mx-tag mid">${esc(p.injury.status)}</span>` : ""}${PICK_KEYS.has(v.stat) ? `<br>${pickTxt(st)}` : ""}</span></span><span class="mx-avg"><small>Moy. 10</small><b>${nf(st.l10)}</b><span class="dim">ligne ${nf(st.line)}</span></span><span class="mx-pct ${pctTone(st.h.l10)}">${st.h.l10 ?? "–"}%</span>${ring(st.score, 46)}</button>`; }).join("") || empty("Aucun joueur pour ces filtres.")}</div>
  <p class="dim" style="margin-top:12px">${d.props ? "Lignes des bookmakers quand elles sont disponibles, sinon ligne de référence Jeu Décisif (moyenne des 10 derniers arrondie)." : "Ligne de référence Jeu Décisif : moyenne des 10 derniers matchs arrondie au demi-point. Ce n'est pas une cote de bookmaker."} Score sur 100 : séries sur la ligne + défense adverse au poste. Palier 1,50+ : le palier proposé par les bookmakers le plus sûr dont la cote mini atteint 1,50.</p></div>`;
}
function plSheet(p) {
  const v = plS(), k = v.stat, f = PL_F[k], st = p.stats[k], lab = PL_STATS.find((x) => x[0] === k)[1];
  const line = v.line ?? st.line, custom = v.line != null && v.line !== st.line;
  const L = p.logs, over = (arr) => arr.length ? Math.round(arr.filter((g) => f(g) > line).length / arr.length * 100) : null;
  const l10 = L.slice(0, 10), vsOpp = L.filter((g) => g.o === p.opp);
  const h = custom ? { season: null, l5: over(L.slice(0, 5)), l10: over(l10), l20: over(L.slice(0, 20)), opp: vsOpp.length ? over(vsOpp) : null } : st.h;
  const bars = l10.slice().reverse(), max = Math.max(line * 1.4, ...bars.map(f), 1), W = 320, H = 150, bw = W / Math.max(10, bars.length);
  const y = (val) => H - (val / max) * (H - 18);
  const chart = `<svg class="mx-chart" viewBox="0 0 ${W} ${H + 30}" role="img" aria-label="${lab} sur les ${bars.length} derniers matchs, ligne ${nf(line)}">${bars.map((g, i) => { const val = f(g), x = i * bw + 4, up = val > line; return `<rect x="${x}" y="${y(val)}" width="${bw - 8}" height="${H - y(val)}" rx="5" class="${up ? "up" : "down"}"/><text x="${x + (bw - 8) / 2}" y="${y(val) - 5}" text-anchor="middle" class="v">${val}</text><text x="${x + (bw - 8) / 2}" y="${H + 14}" text-anchor="middle" class="d">${g.h ? "" : "@"}${esc(g.o)}</text><text x="${x + (bw - 8) / 2}" y="${H + 26}" text-anchor="middle" class="d">${g.d.slice(8, 10)}/${g.d.slice(5, 7)}</text>`; }).join("")}<line x1="0" x2="${W}" y1="${y(line)}" y2="${y(line)}" class="line"/></svg>`;
  const lines = [...new Set([-3, -2, -1, 0, 1, 2, 3].map((dlt) => st.line + dlt).filter((x) => x > 0))];
  const def = S.pl.defense?.[p.opp] || {}, mine = def[p.pos]?.[k];
  const tile = (t, val, sub, hl) => `<div class="mx-tile ${hl ? "hl" : ""}"><small>${t}</small><b class="${pctTone(val)}">${val == null ? "–" : val + "%"}</b><span class="dim">${sub}</span></div>`;
  return `<div class="mx mx-sheet"><div class="mx-sheethead"><div><h2>${esc(p.name)}</h2><span class="dim">${esc(p.teamName)} · ${p.pos ? POSN[p.pos] : ""} · ${nf(p.min, 0)} min/match · ${p.home ? "vs" : "@"} ${esc(p.oppName)}</span></div>${ring(st.score, 64)}</div>
  ${p.injury ? `<div class="mx-alert">🚑 ${esc(p.injury.status)} ${p.injury.desc ? "· " + esc(p.injury.desc) : ""}</div>` : ""}${p.b2b ? `<div class="mx-alert mid">😴 Son équipe a joué hier (back-to-back).</div>` : ""}
  ${PICK_KEYS.has(k) ? `<section class="mx-card"><h3>🎯 ${st.pick ? `Palier conseillé : au moins ${st.pick.n} ${esc(lab.toLowerCase())}` : "Pas de palier à 1,50+"}</h3><p class="dim">${st.pick ? `Nos chances prudentes ${st.pick.prob} %, soit une cote mini de ${Number(st.pick.fair).toFixed(2).replace(".", ",")}. Palier proposé par les bookmakers ; ne le joue que si ta cote atteint la cote mini.` : "Aucun palier proposé par les bookmakers n'offre une cote d'au moins 1,50 avec des séries assez solides pour ce joueur."}</p></section>` : ""}
  <section class="mx-card"><div class="mx-cardhead"><h3>📈 ${lab} · match par match</h3><label class="mx-lineSel">Ligne <select id="pl-line">${lines.map((x) => `<option value="${x}" ${x === line ? "selected" : ""}>${nf(x)}</option>`).join("")}</select></label></div>
  <p class="${pctTone(h.l10)}" style="font-weight:700">${l10.filter((g) => f(g) > line).length}/${l10.length} au-dessus (${h.l10 ?? "–"} %)</p><p class="dim">Moyenne de ces 10 matchs ${nf(st.l10)} · saison ${nf(st.season)} · ${st.book ? `ligne ${esc(st.book)}` : "ligne de référence Jeu Décisif"}</p>${chart}</section>
  <section class="mx-card"><h3>Repères · ligne ${nf(line)}</h3><div class="mx-tiles">${custom ? "" : tile("Saison", h.season, `${p.gp} matchs`)}${tile("5 derniers", h.l5, "")}${tile("10 derniers", h.l10, "", true)}${tile("20 derniers", h.l20, "")}${tile("Face à " + esc(p.opp), h.opp, `${vsOpp.length} match${vsOpp.length > 1 ? "s" : ""}`)}</div></section>
  <section class="mx-card"><div class="mx-cardhead"><h3>🛡️ Défense adverse · ${lab}</h3>${mine ? `<span class="mx-tag ${mine.rank >= 20 ? "good" : mine.rank >= 11 ? "mid" : "bad"}">${mine.rank}e/${mine.of} vs ${POS1[p.pos] || ""}</span>` : ""}</div>
  <p class="dim">Ce que ${esc(p.oppName)} concède par match à chaque poste. Rang 30 = défense la plus permissive.</p>
  ${["G", "F", "C"].map((pos) => { const x = def[pos]?.[k]; if (!x) return ""; const w = Math.round((x.rank / x.of) * 100); return `<div class="mx-def ${pos === p.pos ? "mine" : ""}"><span>${POSN[pos]}${pos === p.pos ? " · son poste" : ""}</span><b>${nf(x.v)}</b><span class="mx-tag ${x.rank >= 20 ? "good" : x.rank >= 11 ? "mid" : "bad"}">Rang ${x.rank}</span><i style="--w:${w}%" class="${x.rank >= 20 ? "good" : x.rank >= 11 ? "mid" : "bad"}"></i></div>`; }).join("") || empty("Pas encore assez de matchs.")}</section>
  <section class="mx-card"><h3>Historique</h3>${L.slice(0, 12).map((g) => { const val = f(g), up = val > line; return `<div class="mx-line"><span><span class="mx-arrow ${up ? "good" : "bad"}">${up ? "▲" : "▼"}</span> ${g.h ? "vs" : "@"} ${esc(g.o)} <span class="dim">${g.d.slice(8, 10)}/${g.d.slice(5, 7)} · ${g.min} min</span></span><b class="${up ? "good" : "bad"}">${val} <span class="dim">/ ${nf(line)}</span></b></div>`; }).join("")}</section>
  <p class="dim">Statistiques Jeu Décisif calculées à partir des feuilles de match officielles. Aucune série ne garantit le prochain match.</p></div>`;
}
function plOpen(id) {
  const p = S.pl?.players?.find((x) => String(x.id) === String(id));
  if (!p) return;
  plS().open = p.id; plS().line = null;
  openModal(plSheet(p));
}
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tf]");
  if (t) { const [k, v] = t.dataset.tf.split(":"); (S.tf ||= {})[k] = v === "true" ? true : v === "false" ? false : v; return render(); }
});
document.addEventListener("change", (e) => { if (e.target.id === "tf-surf") { S.tf.surf = e.target.value; render(); } });
document.addEventListener("input", (e) => { if (e.target.id === "tf-q") { S.tf.q = e.target.value; const pos = e.target.selectionStart; render(); const i = $("#tf-q"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } } });
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-plstat],[data-pltoggle],[data-plopen]");
  if (!el) return;
  const v = plS();
  if (el.dataset.plstat) { v.stat = el.dataset.plstat; return render(); }
  if (el.dataset.pltoggle) { v[el.dataset.pltoggle] = !v[el.dataset.pltoggle]; return render(); }
  if (el.dataset.pldate && S.plDay?.[el.dataset.pldate]) S.pl = S.plDay[el.dataset.pldate];
  if (el.dataset.plopen) return plOpen(el.dataset.plopen);
});
document.addEventListener("change", (e) => {
  const v = plS();
  if (e.target.id === "pl-game") { v.game = e.target.value; render(); }
  if (e.target.id === "pl-sort") { v.sort = e.target.value; render(); }
  if (e.target.id === "pl-line") { v.line = Number(e.target.value); const p = S.pl.players.find((x) => x.id === v.open); if (p) $("#modal-body").innerHTML = plSheet(p); }
});
document.addEventListener("input", (e) => { if (e.target.id === "pl-q") { plS().q = e.target.value; const pos = e.target.selectionStart; render(); const i = $("#pl-q"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } } });
/* ---------- Notifications sur le téléphone (même site fermé) ---------- */
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const u8 = (b64) => { const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
async function pushState() {
  if (!pushSupported()) { S.push = "unsupported"; return; }
  try { const reg = await navigator.serviceWorker.getRegistration("/"); const sub = reg && (await reg.pushManager.getSubscription()); S.push = sub && Notification.permission === "granted" ? "on" : "off"; } catch { S.push = "off"; }
}
async function enablePush() {
  if (!pushSupported()) throw new Error(isIOS() && !isStandalone() ? "Sur iPhone, ajoute d'abord le site à l'écran d'accueil (bouton Partager puis « Sur l'écran d'accueil »), ouvre-le depuis l'icône, connecte-toi et reviens sur cette page." : "Ce navigateur ne peut pas recevoir de notifications. Essaie avec Chrome ou Safari à jour.");
  const perm = await Notification.requestPermission();
  if (perm !== "granted") throw new Error("Notifications refusées. Autorise-les pour ce site dans les réglages du téléphone, puis réessaie.");
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  const { key } = await api("/api/push");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(key) });
  await api("/api/push", { method: "POST", body: JSON.stringify({ sub: sub.toJSON() }) });
  S.push = "on";
}
async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration("/"); const sub = reg && (await reg.pushManager.getSubscription());
  if (sub) { await api("/api/push", { method: "DELETE", body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {}); await sub.unsubscribe(); }
  S.push = "off";
}
function pushBox() {
  if (isPublic() || !S.push) return "";
  if (S.push === "on") return `<div class="notice ok"><div><b>Notifications activées sur cet appareil.</b> Tu reçois chaque nouveau pari proposé. <button class="linkish" type="button" data-pushoff="1">Désactiver</button></div></div>`;
  if (isIOS() && !isStandalone()) return `<details class="notice push"><summary><b>Recevoir les nouveaux paris sur ton iPhone</b></summary><div>Sur iPhone, les notifications ne marchent que si le site est installé comme une appli :<br>1. Dans Safari, touche le bouton Partager.<br>2. Choisis « Sur l'écran d'accueil ».<br>3. Ouvre Jeu Décisif depuis la nouvelle icône, connecte-toi, puis touche « Activer les notifications » sur cette page.</div></details>`;
  if (S.push === "unsupported") return "";
  return `<div class="notice push"><div><b>Recevoir les nouveaux paris sur ton téléphone</b>, même site fermé.</div><button class="btn" type="button" data-pushon="1">Activer les notifications</button></div>`;
}

const proofUrl = (b) => `/api/proof?id=${b.id}&v=${b.proofAt}`;
let jdMonth='',jdSport='';
function vStats(){
 const b=S.bilan;
 const head='<section class="jd-panel"><span class="eyebrow">Tennis ATP + NBA · Suivi statistique</span><h1>Bilan des paris</h1><p>Suivi interne, visible uniquement par les admins.</p></section>';
 if(!b)return head+(S.errors.bilan?'<div class="jd-panel">Données indisponibles. <button class="btn" data-jdretry>Réessayer</button></div>':skel(2));
 const statNum=(v,s='')=>v==null||!Number.isFinite(+v)?'–':Number(v).toLocaleString('fr-FR',{maximumFractionDigits:2})+s;
 const num=(v,s='')=>v==null||!Number.isFinite(+v)?'–':Number(v).toLocaleString('fr-FR',{maximumFractionDigits:2})+s;
 const metrics=z=>`<div class="jd-kpis">${kpi(z.paris,'Sélections réglées')}${kpi(num(z.reussite,' %'),'Réussite')}${kpi(num(z.roi??z.rendement,' %'),'Rendement')}${kpi(num(z.cote_moyenne),'Cote moyenne')}${z.unites!=null?kpi(num(z.unites,' u'),'Solde simulé'):''}</div>`;
 const recent=b.derniers||[],months=[...new Set(recent.map(x=>x.date?.slice(0,7)).filter(Boolean))].sort().reverse(),sports=[...new Set(recent.map(x=>x.sport).filter(Boolean))];
 const opts=(arr,v)=>arr.map(a=>`<option value="${esc(a)}" ${a===v?'selected':''}>${esc(a)}</option>`).join('');
 const rows=recent.filter(x=>(!jdSport||x.sport===jdSport)&&(!jdMonth||x.date?.startsWith(jdMonth)));
 const valid=rows.filter(x=>['won','lost'].includes(x.status)&&Number(x.odd)>1).sort((a,b)=>a.date.localeCompare(b.date));
 let sum=0;const series=[0,...valid.map(x=>sum+=x.status==='won'?Number(x.odd)-1:-1)],lo=Math.min(...series),hi=Math.max(...series),y=n=>110-100*(n-lo)/(hi-lo||1);
 const chart=valid.length<2?'':`<h3>Évolution à mise fixe · ${num(sum,' u')}</h3><svg viewBox="0 0 600 120" role="img" aria-label="Solde simulé sur ${valid.length} sélections, de zéro à ${num(sum)} unités"><path stroke="#8193ad" stroke-dasharray="5 5" d="M5 ${y(0)} H595"/><polyline fill="none" stroke="#dcf345" stroke-width="3" points="${series.map((v,i)=>(5+590*i/valid.length)+','+y(v)).join(' ')}"/></svg><p>Simulation illustrative sur les ${valid.length} lignes filtrées avec une cote exploitable, de la plus ancienne à la plus récente. Une unité par sélection, indépendamment des mises du bilan global.</p>`;
 const lines=list=>list.map(x=>`<div class="jd-game"><span>${esc(x.match)}<small>${esc(x.date)} · ${esc(x.market)} · cote ${num(x.odd)} ${esc(x.book||'')}${x.stake!=null?' · mise '+num(x.stake,' %'):''}</small></span><b>${({won:'Gagné',lost:'Perdu',void:'Annulé'})[x.status]||'En attente'}</b></div>`).join('');
 return `<div class="lp">${head}<section class="jd-panel"><h2>Suivi global simulé</h2>${b.paris?`<p>Depuis le ${b.since?new Date(b.since+'T12:00:00Z').toLocaleDateString('fr-FR',{day:'numeric',month:'long',year:'numeric'}):'début du test'} · Toutes méthodes, mises variables.</p>${metrics(b)}`:'<p>Le suivi commence dès la première sélection réglée. Aucun résultat à afficher pour le moment.</p>'}
 <details><summary>Comprendre le calcul</summary><p>Le rendement rapporte le solde net au total des mises. Une cote de référence a parfois remplacé la cote observée dans les archives. Chaque mise peut être perdue.</p></details></section>
 ${recent.length?`<section class="jd-panel"><h2>Dernières sélections</h2><p>Les filtres portent sur les ${recent.length} lignes disponibles sur ${b.paris}. Le bilan global reste inchangé.</p><div class="jd-actions"><label>Mois <select id="jdmonth"><option value="">Tous</option>${opts(months,jdMonth)}</select></label>${sports.length?`<label>Sport <select id="jdsport"><option value="">Tous</option>${opts(sports,jdSport)}</select></label>`:'<span>Sport non renseigné dans les archives.</span>'}</div>${chart}${lines(rows)||'Aucun résultat pour ce filtre.'}</section>`:''}
 ${[b.methode,b.simulation].map((z,i)=>!z?.paris?'':`<section class="jd-panel"><h2>${i?'Test rétrospectif':'Suivi à mise fixe'}</h2><p>${i?'Du '+esc(z.du)+' au '+esc(z.au)+'. Les réglages ont été sélectionnés sur les mêmes données. Ce résultat peut surestimer la performance.':'Depuis le '+esc(z.depuis)+'. Une unité simulée par sélection.'}</p>${metrics(z)}<details><summary>Voir les sélections disponibles</summary>${lines(z.paris_liste||z.derniers||[])}</details></section>`).join('')}</div>`
}
document.addEventListener('change',e=>{if(['jdmonth','jdsport'].includes(e.target.id)){const id=e.target.id;if(id==='jdmonth')jdMonth=e.target.value;else jdSport=e.target.value;render();document.getElementById(id)?.focus({preventScroll:true})}});
document.addEventListener('click',e=>{if(e.target.closest('[data-jdretry]'))loadBilan()});

/* Bilan public : la liste complète des paris réglés, sans pourcentage, rendement ni montant. */
function vBilan(){
 const d=S.pubBilan,list=d?.list;
 const long=x=>new Date(x+'T12:00:00Z').toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 const label={won:'Gagné',lost:'Perdu',void:'Annulé'},n=(s,one,many)=>{const k=list.filter(x=>x.statut===s).length;return k+' '+(k>1?many:one)};
 const cote=x=>x.cote==null?'':` · ${x.coteMini?'cote mini':'cote'} ${Number(x.cote).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
 const res=x=>!x.resultat?'':` · ${x.joueur?'réalisé':'score'} : ${esc(x.resultat)}`;
 const row=x=>`<div class="jd-game"><span><b class="bl-pari">${esc(x.pari)}</b><small>${esc(x.match)} · ${esc(x.sport)}${cote(x)}${res(x)}</small></span><b class="bl-st ${label[x.statut]?x.statut:''}">${label[x.statut]||''}</b></div>`;
 const head=`<section class="jd-panel"><span class="eyebrow">Transparence · 18+</span><h1>Nos résultats</h1><p>Tous les paris proposés aux membres et réglés depuis le 16 décembre 2026, date de nos premiers paris NBA. Les perdants restent affichés comme les gagnants. Un pari en cours apparaît ici une fois son résultat connu.</p>${list?.length?`<p>${list.length} pari${list.length>1?'s':''} réglé${list.length>1?'s':''} : ${n('won','gagné','gagnés')}, ${n('lost','perdu','perdus')}, ${n('void','annulé','annulés')}.</p>`:''}</section>`;
 const days=[...new Set((list||[]).map(x=>x.date))];
 const body=list?.length?days.map(k=>`<section class="jd-panel"><h2 class="bl-day">${long(k)}</h2>${list.filter(x=>x.date===k).map(row).join('')}</section>`).join('')
  :S.errors.pubBilan?'<section class="jd-panel"><p>Résultats momentanément indisponibles.</p><button class="btn" type="button" data-bilanretry>Réessayer</button></section>'
  :!d?skel(2):`<section class="jd-panel"><p>${list?'Aucun pari réglé pour le moment.':'La liste est en cours de préparation. Reviens dans quelques minutes.'}</p></section>`;
 return `<div class="lp">${head}${body}<section class="jd-panel"><h2>Bien lire cette page</h2><p>La date est celle du match à l’heure de Paris. « Annulé » : match reporté ou joueur qui n’a pas joué. « Cote mini » : aucune cote relevée automatiquement, c’est la cote minimale à laquelle le pari était proposé.</p><p>Les résultats passés ne préjugent pas des résultats à venir. Jouer comporte des risques : endettement, isolement, dépendance. Interdit aux moins de 18 ans. Aide gratuite et anonyme : 09 74 75 13 13.</p><a href="#risques">Jeu responsable →</a></section></div>`;
}
document.addEventListener('click',e=>{if(e.target.closest('[data-bilanretry]'))loadPublicBilan()});

function openProof(srcs) {
  openModal(`<h2>Capture du pari</h2><div class="proof-view">${srcs.split("|").map((u) => `<img src="${esc(u)}" alt="Capture du pari">`).join("")}</div><p class="dim" style="font-size:.8rem">Montants et références masqués.</p>`);
}
function openProofEditor(betId, file) {
  const pick = !file;
  openModal(`<h2>Capture du pari</h2><p class="muted">${pick ? "Choisis la capture d'écran du ticket." : ""} Dessine des rectangles sur la mise, les gains, le solde et la référence du pari pour les masquer. Seule l'image masquée est envoyée.</p>
  ${pick ? `<input type="file" id="proof-file" accept="image/*">` : ""}
  <div class="editor"><canvas id="proof-canvas" hidden></canvas></div>
  <div class="row-actions"><button class="btn ghost" id="proof-undo" type="button">Annuler le dernier masque</button><button class="btn" id="proof-send" type="button" disabled>Envoyer la capture masquée</button></div>
  <p class="muted" id="proof-msg" aria-live="polite"></p>`);
  const cv = $("#proof-canvas"), ctx = cv.getContext("2d");
  let img = null, rects = [], drag = null;
  const draw = (extra) => {
    if (!img) return;
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    for (const r of [...rects, ...(extra ? [extra] : [])]) {
      ctx.fillStyle = "#131a23"; ctx.fillRect(r.x, r.y, r.w, r.h);
      if (Math.abs(r.w) > 60 && Math.abs(r.h) > 22) { ctx.fillStyle = "#f4b740"; ctx.font = `bold ${Math.max(14, Math.min(28, Math.abs(r.h) / 2.5))}px Manrope, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("MASQUÉ", r.x + r.w / 2, r.y + r.h / 2); }
    }
  };
  const load = (f) => {
    const url = URL.createObjectURL(f);
    const im = new Image();
    im.onload = () => {
      const scale = Math.min(1, 1100 / im.width);
      cv.width = Math.round(im.width * scale); cv.height = Math.round(im.height * scale);
      img = im; rects = []; cv.hidden = false; draw(); $("#proof-send").disabled = false;
    };
    im.onerror = () => { $("#proof-msg").textContent = "Image illisible. Essaie une capture en JPEG ou PNG."; };
    im.src = url;
  };
  const pos = (e) => { const b = cv.getBoundingClientRect(); return { x: ((e.clientX - b.left) / b.width) * cv.width, y: ((e.clientY - b.top) / b.height) * cv.height }; };
  cv.addEventListener("pointerdown", (e) => { if (!img) return; cv.setPointerCapture(e.pointerId); const p = pos(e); drag = { x: p.x, y: p.y, w: 0, h: 0 }; });
  cv.addEventListener("pointermove", (e) => { if (!drag) return; const p = pos(e); drag.w = p.x - drag.x; drag.h = p.y - drag.y; draw(drag); });
  cv.addEventListener("pointerup", () => { if (drag && Math.abs(drag.w) > 4 && Math.abs(drag.h) > 4) rects.push(drag); drag = null; draw(); });
  $("#proof-undo").addEventListener("click", () => { rects.pop(); draw(); });
  if (pick) $("#proof-file").addEventListener("change", (e) => e.target.files[0] && load(e.target.files[0]));
  else load(file);
  $("#proof-send").addEventListener("click", () => {
    const btn = $("#proof-send"); btn.disabled = true; $("#proof-msg").textContent = "Envoi…";
    draw();
    cv.toBlob(async (blob) => {
      try {
        const r = await fetch(`/api/proof?id=${betId}`, { method: "POST", credentials: "same-origin", headers: { "content-type": "image/jpeg" }, body: blob });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Envoi impossible");
        closeModal(); S.bets = null; loadBets();
      } catch (err) { $("#proof-msg").textContent = err.message; btn.disabled = false; }
    }, "image/jpeg", 0.85);
  });
}

/* ---------- Pages fixes ---------- */
function vRisques() {
  return `<section class="prose"><span class="eyebrow">À lire avant de parier</span><h1>Jeu responsable</h1>
  <p>Les paris sportifs sont des jeux d'argent. Le résultat d'un match reste incertain, quelle que soit la qualité de l'analyse. Nos pronostics sont des opinions : ils ne garantissent aucun gain et peuvent faire perdre de l'argent.</p>
  <div class="hotline"><span>Joueurs Info Service · aide gratuite et anonyme</span><b>09 74 75 13 13</b><span>Appel non surtaxé</span></div>
  <h2>Les règles qu'on applique nous-mêmes</h2>
  <ul><li>Ne parie que l'argent que tu peux perdre sans conséquence sur ton budget.</li><li>Fixe une unité de mise et ne l'augmente jamais pour « se refaire ».</li><li>Ne parie pas à crédit, ni sous l'effet de l'alcool ou de la colère.</li><li>Parie uniquement chez des opérateurs agréés par l'Autorité nationale des jeux (ANJ).</li></ul>
  <h2>Signes d'alerte</h2>
  <ul><li>Tu mises plus que prévu ou plus souvent qu'avant.</li><li>Tu caches tes paris à ton entourage.</li><li>Tu empruntes ou repousses des dépenses pour jouer.</li><li>Tu penses aux paris en permanence.</li></ul>
  <p>Tu peux demander une interdiction volontaire de jeux auprès de l'ANJ : elle s'applique à tous les opérateurs agréés en France.</p>
  <h2>Responsabilité</h2>
  <p>Chaque utilisateur décide seul de ses paris et des montants engagés. Les pertes liées aux paris restent à la charge du parieur. Les résultats passés affichés sur ce site ne préjugent pas des résultats futurs. Les jeux d'argent sont interdits aux mineurs.</p></section>`;
}
function vLegal() {
  const adr = S.me?.adresse ? esc(S.me.adresse) : "adresse communiquée sur simple demande à l’adresse de contact";
  const prix = S.me?.price ? esc(S.me.price) : "le prix affiché sur la page Espace membres";
  const duree = S.me?.duree || 92;
  const liste = (S.me?.offres||[]).map(o=>`${o.duree} jours pour ${eurosJD(o.cents)}${o.promo?' (offre de lancement)':''}`);
  const offreTxt = liste.length ? `pendant la durée choisie à compter du paiement, selon l'offre retenue : ${liste.join(' ; ')}, prix TTC` : `pendant ${duree} jours à compter du paiement, pour ${prix} TTC`;
  return `<section class="prose"><h1>Mentions légales</h1>
  <h2>Éditeur</h2><p>Jeu Décisif est édité par Benjamin Jérôme, entrepreneur individuel (micro-entreprise), nom commercial « Jeu Décisif ». SIREN 133 622 696. Adresse : ${adr}. TVA non applicable, art. 293 B du CGI. Directeur de la publication : Benjamin Jérôme. Contact : <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a>.</p>
  <h2>Hébergeur</h2><p>Netlify, Inc. · 101 2nd Street, San Francisco, CA 94105, États-Unis · www.netlify.com</p>
  <h2>Nature du service</h2><p>Ce site publie des statistiques et des analyses sportives. Il ne prend aucun pari, n'est pas un opérateur de jeux et n'est lié à aucun bookmaker (aucune affiliation, aucune rémunération sur les mises). Les analyses sont des opinions fondées sur des statistiques : elles n'augmentent pas les chances de gagner et ne garantissent aucun gain. Service réservé aux personnes majeures.</p>
  <h2>Sources des données</h2><p>ESPN et BALLDONTLIE pour le tennis et la NBA. Cotes selon disponibilité via The Odds API et OddsPapi. Analyses rédigées selon disponibilité avec Groq ou Anthropic. Archives tennis facultatives de Jeff Sackmann (Tennis Abstract, CC BY-NC-SA 4.0).</p>
  <h2>Données personnelles et cookies</h2>
  <p>Responsable du traitement : Benjamin Jérôme (Jeu Décisif), joignable à l'adresse de contact.</p>
  <ul><li><b>Visiteurs :</b> aucun outil de mesure d'audience ni de publicité. Les polices sont hébergées sur le site (aucun appel à Google).</li>
  <li><b>Comptes :</b> adresse e-mail, mot de passe chiffré (jamais lisible), statut gratuit ou Premium et sa date de fin, dates de connexion et pages consultées (pour le suivi du service). Un cookie de session strictement nécessaire est déposé à la connexion.</li>
  <li><b>Sécurité :</b> l'adresse IP est conservée 15 minutes en cas d'erreurs de connexion répétées, pour bloquer les essais en rafale. Les pages réservées affichent en filigrane l'e-mail masqué du compte, pour décourager la diffusion des contenus.</li>
  <li><b>Notifications :</b> si tu les actives, l'adresse technique de ton navigateur est gardée jusqu'à la désactivation.</li>
  <li><b>Paiement :</b> traité par Stripe (Stripe Payments Europe, Ltd., Irlande), qui ne transmet jamais tes coordonnées bancaires au site. Le site garde seulement l'adresse e-mail du paiement et la référence Stripe de l'achat.</li></ul>
  <p>Les données d'un compte sont conservées tant que le compte existe, puis supprimées dans les 3 ans suivant la dernière connexion ; les pièces comptables liées aux paiements sont gardées 10 ans (obligation légale). Tu peux demander l'accès, la rectification ou la suppression de tes données à l'adresse de contact, et saisir la CNIL (www.cnil.fr).</p>
  <h2 id="cgv">Conditions générales de vente</h2>
  <p><b>Offre.</b> L'accès Premium donne accès aux analyses réservées aux membres ${offreTxt} (TVA non applicable, art. 293 B du CGI). Il s'agit d'un <b>paiement unique, sans renouvellement automatique</b> : à la fin de la période, le compte repasse en accès gratuit, sans aucun prélèvement. Un nouveau paiement avant la fin ajoute la durée achetée à la date de fin.</p>
  <p><b>Commande et paiement.</b> La commande se fait depuis la page Espace membres, avec un compte e-mail. Le paiement par carte est traité par Stripe. L'accès est activé dès la confirmation du paiement.</p>
  <p><b>Droit de rétractation.</b> L'accès Premium est un contenu numérique fourni immédiatement. Au moment de payer, tu demandes expressément cet accès immédiat et reconnais perdre ton droit de rétractation de 14 jours (article L221-28, 13° du Code de la consommation).</p>
  <p><b>Absence de garantie de résultat.</b> Les analyses sont des opinions. Aucun gain n'est garanti ni promis ; les pertes éventuelles liées aux paris restent à la charge du parieur. Service réservé aux majeurs.</p>
  <p><b>Réclamations et médiation.</b> Toute réclamation s'adresse d'abord à <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a>. En cas de désaccord persistant, tu peux recourir gratuitement à un médiateur de la consommation${S.me?.mediateur ? ` : ${esc(S.me.mediateur)}` : " (coordonnées communiquées sur demande)"}. Droit français applicable.</p></section>`;
}
const KIND = { matin: "Programme du jour", soir: "Bilan du soir", semaine: "Bilan de la semaine" };
const pubState = (p, on) => !on ? '<span class="dim">non branché</span>' : !p ? '<span class="dim">pas encore</span>' : p.ok ? '<span class="st-won">publié ✓</span>' : `<span class="st-lost">échec : ${esc(p.err || "")}</span>`;
function comBox() {
  const c = S.com;
  if (!c) return `<section class="card"><h2>Agent communication</h2>${skel(2)}</section>`;
  const acc = c.comptes?.[0];
  const kits = c.kits || [];
  return `<section class="card"><h2>Agent communication</h2>
  <p class="muted" style="font-size:.85rem">Actif tous les jours : programme du jour dès 8 h, bilan du soir dès 21 h 30, bilan de la semaine le lundi. Il publie seul sur Telegram et X (une fois branchés) et prépare ici les textes Instagram et TikTok. Mention 18+ et prévention ajoutées à chaque texte.</p>
  <div class="kpis">${kpi(c.channels.telegram ? (acc?.telegram?.abonnes ?? "✓") : "–", c.channels.telegram ? "abonnés Telegram" : "Telegram non branché")}${kpi(c.channels.x ? (acc?.x?.abonnes ?? "✓") : "–", c.channels.x ? "abonnés X" : "X non branché")}${kpi(kits.length, "kits rédigés (7 j)")}</div>
  ${c.last?.err ? `<p class="st-lost" style="font-size:.85rem">Dernier passage : ${esc(c.last.err)}</p>` : c.last ? `<p class="dim" style="font-size:.8rem">Dernier passage : ${fmtTime(c.last.t)}</p>` : ""}
  <div class="row-actions" style="margin:.5rem 0 1rem"><button class="btn" data-com="matin">Rédiger et publier le programme</button><button class="btn ghost" data-com="soir">Bilan du soir</button><button class="btn ghost" data-com="semaine">Bilan de la semaine</button>${c.channels.telegram || c.channels.x ? '<button class="btn ghost" data-comcheck="1">Vérifier les comptes</button>' : ""}</div>
  ${(c.posts || []).length ? `<h3 style="margin:.4rem 0">Posts des paris (aujourd'hui)</h3>${c.posts.map((p) => `<div class="com-item"><div class="row" style="justify-content:space-between"><b>${p.kind === "resultat" ? "Résultat" : "Nouveau pari"} · ${fmtTime(p.t)} · Telegram : ${pubState(p.published?.telegram, c.channels.telegram)} · X : ${pubState(p.published?.x, c.channels.x)}</b><button class="btn ghost" type="button" data-copy="${esc(p.text)}">Copier</button></div><pre class="com-text">${esc(p.text)}</pre></div>`).join("")}<h3 style="margin:.8rem 0 .4rem">Kits du jour</h3>` : ""}
  ${kits.length ? kits.map((k, i) => `<details class="ai-details" ${i === 0 ? "open" : ""}><summary>${KIND[k.kind] || k.kind} · ${fmtDay(k.date)} · Telegram : ${pubState(k.published?.telegram, c.channels.telegram)} · X : ${pubState(k.published?.x, c.channels.x)}</summary>
    ${[["X", k.x], ["Telegram", k.telegram], ["Instagram : légende", k.instagram?.legende], ["Instagram : textes des visuels", (k.instagram?.visuels || []).map((v, j) => `${j + 1}. ${v}`).join("\n")], ["Instagram : texte alternatif", k.instagram?.alt], ["Instagram : reel (accroche + script)", k.instagram?.reel ? `${k.instagram.reel.accroche || ""}\n\n${k.instagram.reel.script || ""}` : ""], ["Instagram : reel, textes à l'écran", (k.instagram?.reel?.ecran || []).map((v, j) => `${j + 1}. ${v}`).join("\n")], ["TikTok : accroche + script", `${k.tiktok?.accroche || ""}\n\n${k.tiktok?.script || ""}`], ["TikTok : légende", k.tiktok?.legende]].map(([t, v]) => v ? `<div class="com-item"><div class="row" style="justify-content:space-between"><b>${t}</b><button class="btn ghost" type="button" data-copy="${esc(v)}">Copier</button></div><pre class="com-text">${esc(v)}</pre></div>` : "").join("")}
  </details>`).join("") : empty("Aucun kit pour l'instant.", "Le premier arrive au prochain passage de l'agent (toutes les heures).")}
  </section>`;
}
document.querySelector('.jd-skip')?.addEventListener('click',e=>{e.preventDefault();$('#main').focus()});
function jdAudit(){
 const m=S.jdAudit?.suivi;
 const show=(label,z)=>`<article><h3>${esc(label)}</h3><p>${z.hits} succès sur ${z.n} · Rendement ${z.roi??'–'} % · À mise fixe ${z.flat??'–'} %</p>
 <p>Mises cumulées ${z.total} u · Solde ${z.net} u · Repli maximal en fin de journée ${z.drop} u</p>
 <p>Score de Brier sur ${z.paired} comparaisons · modèle ${z.brier??'–'} · marché ${z.market??'–'}</p></article>`;
 return `<section class="jd-panel"><h2>Audit des simulations</h2><button class="btn" data-refreshjd ${S.loading.jdAudit?'disabled':''}>Actualiser le rapport</button>
 ${errBox('jdAudit')}${m?`<p>Relevé du ${new Date(S.jdAudit.t).toLocaleString('fr-FR',tz)}. Un score de Brier plus bas indique une erreur de prévision plus faible. Seules les probabilités comparables sont retenues.</p>
 ${show('Ensemble des simulations',m.all)}${m.segments.map(z=>show(z.sport,z)).join('')}
 <h3>Contrôles</h3><p>${m.invalid} lignes invalides exclues · ${m.unversioned} sans version · ${m.flags.length} répétitions à vérifier, conservées dans le bilan.</p>
 ${m.flags.map(x=>`<p>${esc(x.match)} · ${esc(x.market)} · ${esc(x.prev)} / ${esc(x.date)}</p>`).join('')}
 <h3>Suivi prospectif</h3><p>Sélections simples versionnées, enregistrées avant la rencontre avec une cote observée. Ne pas modifier une version en cours de test.</p>
 ${m.versions.map(z=>show(z.version,z)).join('')||'Aucune série versionnée disponible.'}`:'<p>Actualise pour recalculer le suivi sur les archives disponibles.</p>'}</section>`
}
document.addEventListener('click',e=>{if(S.me?.role==='admin'&&e.target.closest('[data-refreshjd]'))load('jdAudit',async()=>{S.jdAudit=await api('/api/audit?refresh=1',{cache:'no-store'})})});
const VIEW_NAMES = { accueil: "Accueil", proposes: "Espace membres", paris: "Paris", tennis: "Tennis", tournois: "Tournois", direct: "Matchs NBA", classements: "Classements", joueurs: "Joueurs NBA", resultats: "Bilan", bilan: "Nos résultats", admin: "Admin", vip: "Offres", risques: "Jeu responsable" };
const ago = (t) => { if (!t) return "jamais"; const m = Math.round((Date.now() - t) / 60e3); return m < 1 ? "à l'instant" : m < 60 ? `il y a ${m} min` : m < 1440 ? `il y a ${Math.round(m / 60)} h` : `il y a ${Math.round(m / 1440)} j`; };
function usageBox() {
  const a = S.accounts;
  if (!a) return `<section class="card"><h2>Comptes et utilisation</h2>${errBox("accounts") || skel(2)}</section>`;
  const now = Date.now(), act = (h) => a.filter((x) => x.lastSeen && now - x.lastSeen < h * 3600e3).length;
  const views = {}; for (const x of a) for (const [k, n] of Object.entries(x.views || {})) views[k] = (views[k] || 0) + n;
  const top = Object.entries(views).sort((x, y) => y[1] - x[1]).slice(0, 6);
  const fav = (v) => Object.entries(v || {}).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k, n]) => `${VIEW_NAMES[k] || k} (${n})`).join(", ") || "—";
  return `<section class="card"><h2>Comptes et utilisation</h2><p class="muted" style="font-size:.85rem">Visible uniquement par les admins. Activité enregistrée quand un compte connecté ouvre une page.</p>
  <div class="kpis">${kpi(a.length, "comptes", true)}${kpi(a.filter((x) => x.role === "abonné").length, "abonnés")}${kpi(act(24), "actifs 24 h")}${kpi(act(168), "actifs 7 jours")}</div>
  ${top.length ? `<p style="margin:10px 0 4px"><b>Pages les plus vues</b> · ${top.map(([k, n]) => `${VIEW_NAMES[k] || k} ${n}`).join(" · ")}</p>` : ""}
  ${a.length ? `<div class="tablewrap"><table><thead><tr><th>Compte</th><th>Statut</th><th>Dernière visite</th><th class="num">Jours actifs</th><th>Pages préférées</th><th>Inscrit</th></tr></thead><tbody>${a.map((x) => `<tr><td>${esc(x.email)}</td><td>${esc(x.role)}${x.role === "abonné" && x.expires ? ` <span class="dim">jusqu'au ${fmtDay(new Date(x.expires).toISOString())}</span>` : ""}</td><td>${ago(x.lastSeen)}</td><td class="num">${x.days || 0}</td><td>${esc(fav(x.views))}</td><td class="mono">${x.createdAt ? fmtDay(new Date(x.createdAt).toISOString()) : "—"}</td></tr>`).join("")}</tbody></table></div>` : empty("Aucun compte pour l'instant.")}</section>`;
}
function vAdmin() {
  const codes = S.codes || [];
  const today = parisToday();
  return `<div class="head"><div><span class="eyebrow">Réservé aux admins</span><h1>Espace admin</h1></div></div>${usageBox()}${jdAudit()}
  ${comBox()}
  <section class="card"><h2>Publier un pari</h2>
  <form class="grid" id="f-bet">
    <label for="b-date">Date du match<input id="b-date" type="date" value="${today}" required></label>
    <label for="b-sport">Sport<select id="b-sport"><option>NBA</option><option>Tennis</option><option>Multi</option></select></label>
    <label for="b-cat">Niveau<select id="b-cat"><option value="safe">Safe</option><option value="medium">Fun</option><option value="fun">Ultra fun</option></select></label>
    <label for="b-match">Match<input id="b-match" required placeholder="Équipe A – Équipe B"></label>
    <label for="b-bet">Pari<input id="b-bet" required placeholder="Victoire A"></label>
    <label for="b-odds">Cote<input id="b-odds" type="number" step="0.01" min="1.01" required></label>
    <label for="b-units">Mise en unités (privée, sert au ROI)<input id="b-units" type="number" step="0.25" min="0.25" value="1" required></label>
    <label for="b-analysis" class="wide">Analyse<textarea id="b-analysis" placeholder="Forme, stats domicile/extérieur, surface, absences…"></textarea></label>
    <label for="b-proof" class="wide">Capture du ticket (facultatif, tu masqueras les montants à l'étape suivante)<input id="b-proof" type="file" accept="image/*"></label>
    <div><button class="btn" type="submit">Publier</button></div>
  </form><p class="muted" id="msg-bet" aria-live="polite">Le pari apparaît dans Paris du moment tant qu'il est en cours, puis reste dans Résultats.</p></section>
  <section class="card"><h2>Joueurs de tennis (saisie manuelle)</h2><p class="muted" style="font-size:.85rem">Utilisé tant que la source gratuite de données tennis ne répond pas.</p>
  <form class="grid" id="f-tennis">
    <label for="t-name">Nom<input id="t-name" required></label>
    <label for="t-tour">Circuit<select id="t-tour"><option>ATP</option><option>WTA</option></select></label>
    <label for="t-ioc">Pays (3 lettres)<input id="t-ioc" maxlength="3" placeholder="FRA"></label>
    <label for="t-rank">Classement<input id="t-rank" type="number" min="1"></label>
    <label for="t-w">Victoires (saison)<input id="t-w" type="number" min="0"></label>
    <label for="t-l">Défaites (saison)<input id="t-l" type="number" min="0"></label>
    <label for="t-hard">% victoires dur<input id="t-hard" type="number" min="0" max="100"></label>
    <label for="t-clay">% victoires terre<input id="t-clay" type="number" min="0" max="100"></label>
    <label for="t-grass">% victoires gazon<input id="t-grass" type="number" min="0" max="100"></label>
    <label for="t-firstWon">% pts gagnés 1re balle<input id="t-firstWon" type="number" min="0" max="100"></label>
    <label for="t-secondWon">% pts gagnés 2e balle<input id="t-secondWon" type="number" min="0" max="100"></label>
    <label for="t-bpSaved">% breaks sauvés<input id="t-bpSaved" type="number" min="0" max="100"></label>
    <label for="t-form">Forme (ex. VVDVV)<input id="t-form" maxlength="10"></label>
    <label for="t-notes" class="wide">Analyse<textarea id="t-notes"></textarea></label>
    <div><button class="btn" type="submit">Enregistrer le joueur</button></div>
  </form><p class="muted" id="msg-tennis" aria-live="polite"></p></section>
  <section class="card"><h2>Codes VIP</h2><p class="muted" style="font-size:.85rem">Les abonnés qui paient par Stripe reçoivent leur code tout seuls (marqués « Stripe », avec leur e-mail) : il se prolonge à chaque mois payé et s'arrête à la résiliation. Ici, tu crées les codes à la main (offerts, associés, dépannage).</p>
  <form class="grid" id="f-code"><input type="hidden" id="c-role" value="vip"><input type="hidden" id="c-email" value=""><label for="c-label">Abonné (pseudo Telegram)<input id="c-label" placeholder="@pseudo"></label><label for="c-days">Durée (jours, abonnés)<input id="c-days" type="number" min="1" max="366" value="30"></label><div><button class="btn" type="submit">Générer un code</button></div></form>
  <p class="muted" style="font-size:.85rem">Anciens codes abonnés (vente par Telegram). Les abonnés qui paient sur le site n'en ont pas besoin : ils se connectent avec leur e-mail et leur mot de passe.</p>
  <p class="muted" id="msg-code" aria-live="polite"></p>
  <h3 style="margin-top:18px">Admins</h3><p class="muted" style="font-size:.85rem">Un admin se connecte comme tout le monde, avec son e-mail et son mot de passe. S'il n'a pas encore de compte, il reçoit un e-mail l'invitant à le créer avec cette adresse. Accès à vie, retirable à tout moment.</p>
  <form class="grid" id="f-admin"><label for="ad-email">E-mail de l'admin<input id="ad-email" type="email" required placeholder="associe@email.com"></label><div><button class="btn" type="submit">Donner l'accès admin</button></div></form>
  <p class="muted" id="msg-admin" aria-live="polite"></p>
  ${S.admins ? `<div class="tablewrap"><table><tbody>${S.admins.map((a) => `<tr><td>${esc(a.email)}</td><td>${a.fixed ? "admin principal" : a.invited ? "invité, compte pas encore créé" : "admin"}</td><td>${a.fixed ? "" : `<button class="btn ghost" data-adrevoke="${esc(a.email)}">Retirer</button>`}</td></tr>`).join("")}</tbody></table></div>` : ""}
  <h3 style="margin-top:18px">Mot de passe oublié d'un membre</h3><form class="grid" id="f-reset-link"><label for="rl-email">E-mail du compte<input id="rl-email" type="email" required></label><div><button class="btn ghost" type="submit">Créer un lien de réinitialisation</button></div></form>
  <p class="muted" id="msg-reset" aria-live="polite"></p>
  ${codes.length ? `<div class="tablewrap"><table><thead><tr><th>Code</th><th>Abonné</th><th>Expire</th><th class="num">Connexions</th><th>État</th><th></th></tr></thead><tbody>${codes.map((c) => `<tr><td class="mono">${esc(c.code)}</td><td>${c.role === "admin" ? "<b>Admin</b> · " : ""}${esc(c.label)}${c.source === "stripe" ? ` <span class="pill">${c.sub ? "abonnement Stripe" : "Stripe"}</span>` : ""}</td><td class="mono">${c.expires ? fmtDay(c.expires) : "—"}</td><td class="num">${c.logins || 0}</td><td class="${c.active ? "st-won" : "st-lost"}">${c.revoked ? "Révoqué" : c.active ? "Actif" : "Expiré"}${c.active && c.shared ? ` <span class="pill fun" title="${c.switches} changements d'appareil en 7 jours">partage ?</span>` : ""}</td><td><div class="row-actions"><button class="btn ghost" data-copy="${esc(c.code)}">Copier</button>${c.revoked ? "" : `<button class="btn ghost" data-revoke="${esc(c.code)}">Révoquer</button>`}</div></td></tr>`).join("")}</tbody></table></div>` : ""}</section>`;
}

const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

async function pollPayment() {
  const p = S.pay;
  if (!p || p.state !== "pending" || p.busy) return;
  p.busy = true;
  try {
    const r = await fetch("/api/paiement?session=" + encodeURIComponent(p.session), { credentials: "same-origin" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { p.state = "error"; p.err = j.error || "Impossible de retrouver le paiement."; }
    else if (j.status === "ok") { p.state = "ok"; p.email = j.email; p.expires = j.expires; p.sub = j.abonnement; }
    else if (++p.tries >= 30) { p.state = "slow"; }
  } catch { if (++p.tries >= 30) p.state = "slow"; }
  p.busy = false;
  if (S.view === "merci") { render(); if (p.state === "pending") setTimeout(pollPayment, 2000); }
}
function vMerci() {
  const p = S.pay;
  if (!p) return `<div class="lp"><section class="lp-sec"><h1>Merci</h1><p>Si tu viens de payer, ouvre le lien de retour envoyé par Stripe, ou écris-nous à <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a> avec l'adresse e-mail du paiement.</p></section></div>`;
  const body = p.state === "ok" ? `<h1>Compte Premium activé</h1>
    <p>Ton compte <b>${esc(p.email || "e-mail")}</b> est maintenant Premium. Connecte-toi avec ton e-mail et ton mot de passe.</p>
    <div class="lp-offer"><button class="btn" type="button" data-login>Se connecter</button>
    <small>${p.sub ? "Ton accès se prolonge automatiquement tant que l'abonnement reste actif." : `Paiement unique : accès Premium valable jusqu'au ${dateJD(p.expires)}, sans renouvellement automatique.`}</small>
    ${p.sub && S.me?.portal ? `<a class="linkish" href="${esc(S.me.portal)}" rel="noopener" style="text-align:center">Gérer ou résilier mon abonnement</a>` : ""}</div>`
    : p.state === "error" ? `<h1>Paiement introuvable</h1><p>${esc(p.err)}</p><p>Écris-nous à <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a> avec l'adresse e-mail utilisée pour le paiement : on t'envoie ton code.</p>`
    : p.state === "slow" ? `<h1>Paiement reçu, code en préparation</h1><p>La confirmation de Stripe prend plus de temps que prévu. <button class="linkish" type="button" data-payretry>Réessayer</button></p><p class="muted">Si rien ne change d'ici quelques minutes, écris-nous à <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a> avec l'adresse e-mail du paiement.</p>`
    : `<h1>Paiement reçu</h1><p>On active ton compte Premium… (quelques secondes)</p>${skel(1)}`;
  return `<div class="lp"><section class="lp-sec"><span class="eyebrow">Paiement</span>${body}</section></div>`;
}
/* Offres : avec le paiement intégré, /api/me renvoie la liste (tarifs de base + offre de lancement VIP_PRICE / STRIPE_DUREE_JOURS),
   prix fixés côté serveur. Sans clé Stripe, une seule offre (lien de paiement). */
const dureeJD = d => !d ? 'Abonnement mensuel' : d>=89&&d<=93 ? '3 mois' : d>=28&&d<=31 ? '1 mois' : d>=180&&d<=184 ? '6 mois' : d>=365&&d<=366 ? '1 an' : d+' jours';
const dateJD = t => new Date(t).toLocaleDateString('fr-FR',{...tz,day:'numeric',month:'long',year:'numeric'});
const eurosJD = cents => (cents/100).toLocaleString('fr-FR',{style:'currency',currency:'EUR'});
const offresJD = () => (S.me?.offres||[]).length ? S.me.offres.map(o=>({ id:o.id, duree:dureeJD(o.duree), prix:eurosJD(o.cents), cents:o.cents, jours:o.duree, promo:!!o.promo }))
 : [{ id:'', duree: dureeJD(S.me?.abonnement === false ? S.me?.duree : 0), prix: S.me?.price || '' }];
const offreJD = id => offresJD().find(o=>o.id===id) || offresJD()[0];
function plansJD(){
 const unique = S.me?.abonnement === false, list = offresJD();
 const ref = list.find(o=>o.id==='1m'); // tarif de référence (1 mois) pour afficher l'économie
 const actif = S.me?.premium && S.me?.expires ? `<p class="muted">Ton accès Premium est actif jusqu’au ${dateJD(S.me.expires)}.</p>` : '';
 const card = o => {
  const mois = o.jours ? Math.max(1, Math.round(o.jours/30.4)) : 0;
  const parMois = mois > 1 && o.cents ? `<span>${eurosJD(o.cents/mois)} / mois</span>` : '';
  const eco = o.promo ? 'Offre de lancement' : o.id==='1m' ? 'Tarif de référence' : ref && mois > 1 && ref.cents*mois > o.cents ? 'Économie de '+eurosJD(ref.cents*mois-o.cents) : (unique?'Paiement unique':'Sans engagement');
  return `<article${o.promo?' class="jd-promo"':''}><strong>${o.duree}</strong>${o.prix?`<b>${esc(o.prix)}</b>`:''}${parMois}<small>${eco}</small><button class="btn" type="button" data-buy="${esc(o.id)}" ${S.me?.pay?'':'disabled'}>${S.me?.pay?(S.me?.premium?'Prolonger mon accès':'Choisir cette offre'):'Ouverture prochaine'}</button></article>`;
 };
 return `<section class="jd-panel"><span class="eyebrow">Premium · 18+</span><h2>Crée ton accès membre</h2><p>Choisis ta durée, indique ton e-mail, puis règle ton accès via Stripe. Ton accès s’active sur ton compte dès la confirmation du paiement.</p>${actif}
 <div class="jd-plans">${list.map(card).join('')}</div>
 <p>${unique?'Paiement unique, sans renouvellement automatique : l’accès Premium s’arrête tout seul à la fin de la période.':'L’abonnement se renouvelle chaque mois ; tu peux le résilier à tout moment depuis le portail Stripe.'}</p>
 <div class="jd-actions"><button class="btn ghost" type="button" data-login>J’ai déjà un compte</button><a href="mailto:jeudecisif.contact@gmail.com">Nous contacter</a></div></section>`
}
function faqJD(){return `<section class="jd-panel"><h2>Questions fréquentes</h2>${[
['Que peut-on consulter gratuitement ?','Un pari offert chaque jour avec son analyse, les calendriers, scores et classements. Les autres paris du jour et leurs analyses sont réservés aux membres.'],
['Comment sont choisis les paris ?','Chaque match est analysé avec nos statistiques (forme, matchups, défense adverse, absences, surface et Elo pour le tennis). Un pari n’est proposé que si notre probabilité est supérieure à celle de la cote française.'],
['Pourquoi certains matchs restent-ils sans analyse ?','Une donnée absente, une composition incertaine ou un échantillon trop court peut limiter l’analyse. On précise les informations disponibles.'],
['Comment devenir membre ?', S.me?.pay ? 'Choisis l’offre, crée ton compte avec ton e-mail et un mot de passe, puis paie via Stripe. Ton compte passe Premium dès la confirmation du paiement.' : 'Crée ton compte avec ton e-mail et un mot de passe. L’abonnement ouvre très bientôt : tu seras prévenu dès l’ouverture.'],
['Que se passe-t-il à la fin de la période ?', S.me?.abonnement === false ? 'Rien n’est prélevé ensuite. Ton compte reste ouvert et repasse en accès gratuit ; tu peux reprendre l’offre quand tu veux.' : 'L’abonnement se renouvelle tant que tu ne le résilies pas. Après résiliation, ton compte reste ouvert en accès gratuit.'],
['Les résultats sont-ils garantis ?','Non. Les analyses sont des opinions. Jouer peut entraîner des pertes et une dépendance. Le site est réservé aux majeurs.']
].map(([q,a])=>`<details><summary>${q}</summary><p>${a}</p></details>`).join('')}</section>`}
function productJD(){return `<section class="jd-panel jd-product"><span class="eyebrow">Notre méthode</span><h2>Les informations utiles, au même endroit</h2><p>Jeu Décisif rassemble les éléments qui aident à comprendre une rencontre avant de prendre une décision : forme, contexte, opposition et données disponibles.</p><div class="jd-feature-grid"><article><span class="eyebrow">NBA</span><h3>Matchup et rotation</h3><p>Calendrier, absences, rythme, temps de jeu et comparaison des profils pour lire la soirée avec plus de contexte.</p><a href="#direct">Explorer la NBA ↗</a></article><article><span class="eyebrow">Tennis ATP</span><h3>Surface et duel</h3><p>Classement, forme récente, historique face-à-face et repères par surface pour comparer les joueurs.</p><a href="#tennis">Explorer le tennis ↗</a></article><article><span class="eyebrow">Suivi</span><h3>Nos paris</h3><p>Au plus un pari par match, seulement quand nos statistiques et la cote française vont dans le même sens. Un pari offert chaque jour sur l’accueil.</p><a href="#vip">Accès membres ↗</a></article></div></section>`}
function howJD(){return `<section class="jd-panel jd-how"><span class="eyebrow">Comment ça marche</span><h2>Trois étapes avant de décider</h2><div class="jd-feature-grid"><article><b>01</b><h3>Choisis ton sport</h3><p>Ouvre le programme NBA ou la page Tennis ATP, puis sélectionne la rencontre qui t’intéresse.</p></article><article><b>02</b><h3>Compare les éléments</h3><p>Lis les données disponibles dans leur contexte : forme, opposition, surface, absences et rythme.</p></article><article><b>03</b><h3>Garde ton jugement</h3><p>Jeu Décisif fournit une analyse, jamais une promesse. Tu restes seul décisionnaire de tes mises.</p></article></div></section>`}
function statsJD(){return `<section class="jd-kpis"><div class="kpi"><b>2</b><small>sports suivis</small></div><div class="kpi"><b>ATP</b><small>tournois et joueurs</small></div><div class="kpi"><b>NBA</b><small>matchs et rotations</small></div><div class="kpi"><b>18+</b><small>jeu responsable</small></div></section>`}
function freeJD(){
 const f=S.free, p=f?.today;
 const head='<span class="eyebrow">Pari gratuit du jour</span>';
 if(!f)return `<section class="jd-panel">${head}${S.errors.free?'<p>Pari du jour momentanément indisponible.</p>':skel(1)}</section>`;
 return `<section class="jd-panel">${head}${p?`<h2>Notre sélection offerte aujourd’hui</h2><div class="tips">${propRow(p)}</div><p class="dim">Les membres reçoivent tous les paris du jour. Aucun pari n’est certain : ne mise que ce que tu peux perdre.</p>`:`<h2>Pas encore de pari aujourd’hui</h2><p>Le pari offert est publié dès qu’une sélection passe nos filtres (cote française, comparaison au marché, vérification). Certains jours, aucun pari ne passe : c’est voulu.</p>`}<a href="#vip">Recevoir tous les paris du jour →</a></section>`;
}
function vAccueil(){
 const atp=S.tennis.atp?.today, games=S.jdToday?.games;
 const topGames=games?.slice().sort((a,b)=>['live','scheduled','final','void'].indexOf(a.status)-['live','scheduled','final','void'].indexOf(b.status)).slice(0,3);
 return `<div class="lp jd-home">
 <section class="jd-cover"><div><span class="eyebrow">Jeu Décisif &nbsp; / &nbsp; Tennis ATP + NBA</span><h1>Analyses tennis<br>et NBA.<br><em>Nos paris<br>du jour.</em></h1>
 <p>Chaque jour, on analyse les matchs avec nos statistiques et on propose les paris qu’on en tire, avec les cotes des bookmakers français. Un pari offert chaque jour.</p>
 <div class="jd-actions"><a class="btn" href="#vip">Accès membres</a><a href="#tennis">Voir le circuit ATP ↗</a></div></div>
 <div class="jd-art">${ART.tennis}${ART.nba}</div></section>
 <div class="jd-pair">${[['tennis','Tennis ATP','Voir le circuit',atp?.length?atp.length+' rencontres au programme':atp?(S.tennis.atp?.tournaments?.length?'Pas de match suivi aujourd’hui. Explore les tournois.':'Trêve du circuit ATP : le suivi reprend avec la nouvelle saison.'):S.errors.tnatp?'Programme indisponible':'Chargement du programme…'],['direct','NBA','Matchs et scores',games?.length?games.length+(games.length>1?' matchs au calendrier':' match au calendrier'):games?'Aucun match aujourd’hui. Voir demain.':S.errors.jdtoday?'Calendrier indisponible':'Chargement du calendrier…']].map(([url,n,cta,msg])=>`<a class="jd-tile" href="#${url}"><span class="eyebrow">${n}</span><strong>${cta} ↗</strong><span>${msg}</span></a>`).join('')}</div>
 ${statsJD()}
 ${topGames?.length?`<section class="jd-panel"><span class="eyebrow">NBA · Heure de Paris</span><h2>${fmtLong(S.jdToday.date||parisToday())}</h2>${topGames.map(g=>`<a class="jd-game" href="#direct"><span>${esc(g.home)} – ${esc(g.away)}</span><b>${g.status==='scheduled'?fmtTime(g.date):g.status==='void'?'Reporté':esc(g.hs??'–')+' : '+esc(g.as??'–')+' · '+(g.status==='live'?'Direct':'Terminé')}</b></a>`).join('')}<a href="#direct">Tout le calendrier NBA →</a></section>`:''}
 ${freeJD()}
 <section class="jd-panel"><h2>Gagné ou perdu, tout est affiché</h2><p>Tous nos paris réglés depuis le 16 décembre 2026, les perdants comme les gagnants.</p><a href="#bilan">Voir nos résultats →</a></section>
 ${productJD()}${howJD()}
 <section class="jd-panel"><h2>Qui sommes-nous ?</h2><p>Deux associés derrière Jeu Décisif, un même rendez-vous avant et après les rencontres. Nous séparons les observations de terrain, les estimations statistiques et les simulations.</p><a href="https://x.com/JeuDecisifprono" target="_blank" rel="noopener">Retrouve-nous sur X · @JeuDecisifprono ↗</a></section>
 ${plansJD()}${faqJD()}</div>`;
}
function vVip(){return `<div class="lp"><section class="jd-panel"><span class="eyebrow">Tennis ATP + NBA</span><h1>Espace membres</h1><p>Analyses détaillées selon les données disponibles, suivi des sélections et notifications facultatives. Les scores et classements restent gratuits.</p></section>${plansJD()}${faqJD()}</div>`}

const jdPlayers={};
function jdCompare(d){
 if(!d?.players?.length)return '';
 const people=d.players.filter(p=>p.name&&p.rank).sort((a,b)=>a.rank-b.rank);
 if(people.length<2)return '';
 const ids=jdPlayers[S.tour]??=[0,1];
 return `<section class="jd-panel"><h2>Comparer deux joueurs</h2><p>Victoires et défaites par surface sur les rencontres de la base. Les adversaires et le nombre de matchs peuvent différer.</p><div class="jd-pair">${ids.map((n,i)=>{
 const a=people[n]||people[i];
 const f=String(a.form||'').slice(-10);
 return `<div class="jd-pick"><label>Joueur ${i+1}<select data-jdplayer="${i}">${people.map((x,j)=>`<option value="${j}" ${x===a?'selected':''} ${j===ids[1-i]?'disabled':''}>${esc(x.rank)} · ${esc(x.name)}</option>`).join('')}</select></label>
 <b>${esc(a.name)}</b><p>${[['Hard','Dur'],['Clay','Terre battue'],['Grass','Gazon']].map(([k,label])=>{const z=a.surf?.[k];return label+' · '+(z&&z.w+z.l?esc(z.w)+' V / '+esc(z.l)+' D':'–')}).join('<br>')}</p>
 ${f&&/^[VD]+$/.test(f)?`<p>Sur les ${f.length} derniers matchs, ${f.split('V').length-1} victoires.</p>`:''}</div>`
 }).join('')}</div></section>`
}
document.addEventListener('change',e=>{let i=e.target.dataset.jdplayer;if(i==null)return;jdPlayers[S.tour][+i]=+e.target.value;render();document.querySelector('[data-jdplayer="'+i+'"]')?.focus({preventScroll:true})});

const VIEWS = { joueurs: vJoueurs, accueil: vAccueil, resultats: vStats, bilan: vBilan, proposes: vProposes, paris: vProposes, tournois: vTournois, vip: vVip, direct: vDirect, classements: vClassements, tennis: vTennis, risques: vRisques, legal: vLegal, merci: vMerci, admin: vAdmin };

/* ---------- Modale ---------- */
async function submitResetForm(e) {
  e.preventDefault(); e.stopPropagation();
  const f = e.currentTarget, btn = f.querySelector('button[type="submit"]'), err = $("#reset-err");
  btn.disabled = true; if (err) err.textContent = "";
  try {
    const p = $("#reset-password").value, p2 = $("#reset-password2").value;
    if (p.length < 8) throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
    if (p !== p2) throw new Error("Les mots de passe ne correspondent pas.");
    const token = new URLSearchParams(location.search).get("reset");
    const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reset-password", token, password: p }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Lien invalide ou expiré.");
    closeModal(); history.replaceState({}, "", location.pathname); showGate("Mot de passe modifié. Connecte-toi avec ton nouvel accès.", true);
  } catch (x) { if (err) err.textContent = x.message; btn.disabled = false; }
}
function openModal(html) { $("#modal-body").innerHTML = html; const reset = $("#reset-form"); if (reset) reset.addEventListener("submit", submitResetForm); $("#modal").hidden = false; document.body.style.overflow = "hidden"; }
function closeModal() { $("#modal").hidden = true; document.body.style.overflow = ""; if (document.body.classList.contains("locked") && $("#gate").hidden && S.me?.role === "public") $("#gate").hidden = false; }
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal" || e.target.closest("[data-close]")) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

/* ---------- Actions ---------- */
const armed = new WeakSet();
const confirmClick = (b) => { if (armed.has(b)) return true; armed.add(b); b.textContent = "Confirmer"; return false; };
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-copy],button,[data-tplayer],[data-proof]");
  if (!el) return;
  const d = el.dataset;
  if (d.nbadetail != null && !S.me) {
    const g = S.live?.games?.[d.nbadetail]; if (!g) return;
    const target = document.querySelector(`#nba-detail-${d.nbadetail}`);
    if (target?.hidden) { target.hidden = false; target.innerHTML = `<div class="skel"></div>`; try { target.innerHTML = nbaDetailHtml(await api(`/api/nba?r=detail&id=${encodeURIComponent(g.id)}&home=${encodeURIComponent(g.home)}&away=${encodeURIComponent(g.away)}&date=${S.live?.date || ""}`)); } catch (err) { target.innerHTML = `<div class="errbox">${esc(err.message)}</div>`; } }
    return;
  }
  if (!S.me) return;
  try {
    if (d.buy != null) {
      const plan = offreJD(d.buy);
      if (!S.me?.pay) return flash("Le paiement sera bientôt disponible.");
      S.buy = plan.id;
      openModal(`<div class="pay-modal"><button class="modal-x" type="button" data-close aria-label="Fermer">×</button><span class="eyebrow">Premium · ${plan.duree}${plan.prix ? " · " + esc(plan.prix) : ""}</span><h2>Crée ton compte et paie</h2><p>Ton compte est lié à ton e-mail. Après confirmation Stripe, l’accès Premium sera activé automatiquement.</p><form id="pay-form"><label for="pay-email">E-mail</label><input id="pay-email" name="email" type="email" autocomplete="email" placeholder="vous@email.com" required><label for="pay-password">Mot de passe</label><input id="pay-password" name="password" type="password" minlength="8" autocomplete="new-password" placeholder="8 caractères minimum" required><label class="pay-consent"><input name="consent" type="checkbox" required><span>J’accepte de recevoir les informations liées à mon compte et de gérer mes préférences à tout moment.</span></label><label class="pay-consent"><input name="retract" type="checkbox" required><span>Je demande l’accès immédiat à mon accès Premium et reconnais perdre mon droit de rétractation de 14 jours. J’accepte les <a href="#legal" data-close>conditions de vente</a>, je suis majeur.</span></label><button class="btn" type="submit">Créer mon compte et payer</button><small>🔒 Paiement sécurisé via Stripe. Aucun numéro de carte n’est conservé sur le site.</small></form></div>`);
      return;
    }
    if (el.id === "login-btn" || el.id === "vip-login" || el.id === "bottom-login" || el.dataset.login != null) return showGate("", true);
    if (d.payretry != null) { S.pay.state = "pending"; S.pay.tries = 0; render(); return pollPayment(); }
    if (d.paylogin) {
      const r = await fetch("/api/login", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: d.paylogin }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { $("#paylogin-err").textContent = j.error || "Connexion impossible : utilise « J'ai déjà un code »."; return; }
      S.pay = null; S.bets = null; S.tennis = {}; S.live = null; location.hash = "proposes"; await boot(); return;
    }
    if (el.id === "gate-close") { $("#gate").hidden = true; document.body.classList.remove("locked"); return; }
    if (el.id === "logout") { await fetch("/api/login", { method: "DELETE", credentials: "same-origin" }); location.hash = ""; location.reload(); return; }
    if ("back" in d) { history.length > 1 ? history.back() : (location.hash = "direct"); return; }
    if (d.offset != null) { S.offset = Number(d.offset); S.live = null; return loadLive(); }
    if (d.nbadetail != null) {
      const g = S.live?.games?.[d.nbadetail]; if (!g) return;
      const target = document.querySelector(`#nba-detail-${d.nbadetail}`);
      if (!target) return;
      if (!target.hidden) { target.hidden = true; return; }
      target.hidden = false; target.innerHTML = `<div class="skel"></div>`;
      const date = S.live.date;
      const [pl, detail] = await Promise.all([
        isPublic() ? null : (S.plDay?.[date] || api(`/api/nba?r=players&date=${date}`).then((x) => ((S.plDay ||= {})[date] = x)).catch((err) => ({ error: err.message }))),
        g.status === "scheduled" ? null : api(`/api/nba?r=detail&id=${encodeURIComponent(g.id)}&home=${encodeURIComponent(g.home)}&away=${encodeURIComponent(g.away)}&date=${S.live?.date || ""}`).catch((err) => ({ error: err.message })),
      ]);
      target.innerHTML = (isPublic() ? "" : nbaMatchHtml(g, pl)) + (detail ? nbaDetailHtml(detail) : "");
      return;
    }
    if (d.nba != null) return aiRun({mode:"nba",id:S.live.games[d.nba].id,date:S.live.date}, "#nba-"+d.nba);
    if (d.aiplayer) { const p = S.tPlayer[d.aiplayer]; if (!p) return; return aiRun({ mode: "tplayer", data: { nom: p.name, classement: p.rank, elo: p.elo, elo_par_surface: p.eloS, bilan_2026: `${p.w}-${p.l}`, victoires_pct: p.winPct, surfaces: p.surf, jeux_gagnes_pct: p.games, sets_gagnes_pct: p.sets, tie_breaks: p.tb, sets_decisifs: p.dec, apres_1er_set_perdu: p.comeback, selon_niveau_adverse: p.tiers, indices_0_100: p.idx, forme_10_derniers: p.form, service_retour: p.serve || undefined, style_de_jeu: p.style || undefined, bilan_face_aux_styles: p.vsStyle || undefined, derniers_matchs: (p.recent || []).slice(0, 10).map((m) => `${m.won ? "V" : "D"} ${m.sc} contre ${m.oppName} (${m.t}, ${m.s})`) } }, "#ai-player"); }
    if (d.aitennis) { const h = S.h2h.res; const pick = (p) => ({ nom: p.name, classement: p.rank, points: p.points, elo: p.elo, elo_surface: p.eloS?.[h.surface], bilan: `${p.w}-${p.l}`, victoires_pct: p.winPct, surfaces: p.surf, jeux_gagnes_pct: p.games, sets_gagnes_pct: p.sets, tie_breaks: p.tb, sets_decisifs: p.dec, apres_1er_set_perdu: p.comeback, selon_niveau_adverse: p.tiers, indices_0_100: p.idx, forme_10_derniers: p.form, service: p.serve || undefined, style_de_jeu: p.style || undefined, bilan_face_aux_styles: p.vsStyle || undefined }); return aiRun({ mode: "tennis", data: { surface_du_match: h.surface, meilleur_des_sets: h.bestOf || 3, modele: h.model || null, face_a_face_carriere: h.career || null, probabilite_pct: h.prob != null ? { [h.a.name]: h.prob, [h.b.name]: 100 - h.prob } : null, a: pick(h.a), b: pick(h.b), confrontations_2026: h.meetings.slice(0, 8) } }, "#ai-tennis"); }
    if (d.proof) return openProof(d.proof);
    if (d.addproof) return openProofEditor(d.addproof);
    if (d.copy != null) { e.stopPropagation(); try { await navigator.clipboard.writeText(d.copy); el.textContent = "Copié ✓"; } catch { el.textContent = "Copie impossible"; } setTimeout(() => (el.textContent = "Copier le pari"), 2000); return; }
    if (d.ttab) { S.tTab = d.ttab; render(); window.scrollTo({ top: 0 }); return; }
    if (d.tduel) { const [a, b, sf, bo] = d.tduel.split(","); S.h2h.bo = bo || 3; S.tTab = "duel"; if (S.view !== "tennis" || String(S.param || "").includes("~")) { const tour = el.closest("[data-tour-of]")?.dataset.tourOf; if (tour) S.tour = tour; location.hash = "tennis-" + S.tour; } return runDuel(a, b, sf); }
    if (d.tplayer) { location.hash = `tennis-${S.tour}~${d.tplayer}`; return; }
    if (d.pushon) { el.disabled = true; el.textContent = "Activation…"; try { await enablePush(); } catch (err) { S.push = "off"; render(); return flash(err.message); } return render(); }
    if (d.pushoff) { await disablePush(); return render(); }
    if (d.tour) { S.tour = d.tour; S.h2h.res = null; location.hash = "tennis-" + d.tour; return; }
    if (d.cat) { S.cat = d.cat; return render(); }
    if (d.settle) { await api(`/api/bets?id=${d.settle}`, { method: "PATCH", body: JSON.stringify({ status: d.st }) }); S.bets = null; return loadBets(); }
    if (d.delbet) { if (!confirmClick(el)) return; await api(`/api/bets?id=${d.delbet}`, { method: "DELETE" }); S.bets = null; return loadBets(); }
    if (d.com) { el.disabled = true; el.textContent = "Rédaction…"; try { await api("/api/com", { method: "POST", body: JSON.stringify({ action: "run", kind: d.com }) }); } catch (err) { el.textContent = err.message; return; } S.com = null; return loadCom(); }
    if (d.comcheck) { el.disabled = true; try { await api("/api/com", { method: "POST", body: JSON.stringify({ action: "check" }) }); } catch {} S.com = null; return loadCom(); }
    if (d.adrevoke) { if (!confirmClick(el)) return; await api("/api/codes", { method: "POST", body: JSON.stringify({ action: "admin-revoke", email: d.adrevoke }) }); S.admins = null; return loadAdmins(); }
    if (d.revoke) { if (!confirmClick(el)) return; await api(`/api/codes?code=${encodeURIComponent(d.revoke)}`, { method: "DELETE" }); S.codes = null; return loadCodes(); }
    if (d.copy) { try { await navigator.clipboard.writeText(d.copy); el.textContent = "Copié"; } catch { el.textContent = d.copy; } }
  } catch (err) { flash(err.message); }
});
function flash(msg) { const el = document.createElement("div"); el.className = "errbox"; el.textContent = msg; $("#view").prepend(el); setTimeout(() => el.remove(), 6000); }
document.addEventListener("input", (e) => {
  const el = e.target; if (!el.classList?.contains("evin")) return;
  const p = Number(el.dataset.evp) / 100, o = Number(String(el.value).replace(",", "."));
  const out = el.closest("tr")?.querySelector(".evout"); if (!out) return;
  if (!(o > 1)) { out.innerHTML = ""; return; }
  const ev = Math.round((p * o - 1) * 1000) / 10;
  out.innerHTML = ev > 0 ? `<span class="pill safe">Value +${String(ev).replace(".", ",")} %</span>` : `<span class="pill fun">${String(ev).replace(".", ",")} %</span>`;
});
let searchTimer;
document.addEventListener("input", (e) => {
  if (e.target.id !== "t-search") return;
  S.tSearch = e.target.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { const pos = e.target.selectionStart; render(); const i = $("#t-search"); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 200);
});
document.addEventListener("submit", async (e) => {
  const f = e.target; if (f.id === "gate-form") return;
  e.preventDefault();
  const v = (id) => $("#" + id).value;
  const btn = f.querySelector("button[type=submit]"); btn.disabled = true;
  try {
    if (f.id === "forgot-form") {
      const er = $("#forgot-err");
      try {
        const r = await fetch("/api/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reset-request", email: v("forgot-email").trim() }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Demande impossible pour le moment.");
        er.textContent = "Si ce compte existe, le lien vient d’être envoyé (pense à regarder les spams).";
      } catch (x) { er.textContent = x.message; }
      btn.disabled = false; return;
    }
    if (f.id === "f-admin") {
      const email = v("ad-email").trim();
      const r = await api("/api/codes", { method: "POST", body: JSON.stringify({ action: "admin-grant", email }) });
      S.admins = null; await loadAdmins(); $("#msg-admin").textContent = r.existing ? `${email} est maintenant admin.` : `Invitation envoyée à ${email} : il devient admin dès qu'il crée son compte avec cette adresse.`;
    }
    if (f.id === "f-reset-link") {
      const r = await api("/api/codes", { method: "POST", body: JSON.stringify({ action: "reset-link", email: v("rl-email") }) });
      $("#msg-reset").innerHTML = `Lien valable 24 h, à envoyer à la personne : <span class="mono">${esc(r.link)}</span> <button class="btn ghost" type="button" data-copy="${esc(r.link)}">Copier</button>`;
    }
    if (f.id === "pay-form") {
      const email = String(v("pay-email") || "").trim();
      const password = String(v("pay-password") || "");
      if (!email) throw new Error("Indique ton e-mail.");
      if (password.length < 8) throw new Error("Le mot de passe doit contenir au moins 8 caractères.");
      const account = await fetch("/api/login", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, action: "register" }) });
      const accountJson = await account.json().catch(() => ({}));
      if (!account.ok && account.status !== 409) throw new Error(accountJson.error || "Impossible de créer le compte.");
      if (account.status === 409) {
        const login = await fetch("/api/login", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, action: "login" }) });
        if (!login.ok) throw new Error("Un compte existe déjà : vérifie ton mot de passe.");
      }
      if (S.me.pay === "checkout") {
        const r = await fetch("/api/checkout", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ offre: S.buy || "" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.url) throw new Error(j.error || "Paiement indisponible, réessaie dans un instant.");
        location.href = j.url;
        return;
      }
      const url = new URL(S.me.pay, location.origin);
      url.searchParams.set("prefilled_email", email);
      location.href = url.toString();
      return;
    }
    if (f.id === "f-h2h") {
      const a = v("h2h-a"), b = v("h2h-b"); S.h2h.s = v("h2h-s") || "Hard"; S.h2h.bo = 3;
      if (a === b) throw new Error("Choisis deux joueurs différents.");
      return runDuel(a, b, S.h2h.s, false);
    }
    if (f.id === "f-bet") {
      const file = $("#b-proof").files[0];
      const r = await api("/api/bets", { method: "POST", body: JSON.stringify({ date: v("b-date"), sport: v("b-sport"), cat: v("b-cat"), match: v("b-match"), bet: v("b-bet"), odds: v("b-odds"), units: v("b-units"), analysis: v("b-analysis") }) });
      S.bets = null; await loadBets(); $("#msg-bet").textContent = "Pari publié.";
      if (file) openProofEditor(r.bet.id, file);
    }
    if (f.id === "f-tennis") {
      const body = {}; for (const k of ["name", "tour", "ioc", "rank", "w", "l", "hard", "clay", "grass", "firstWon", "secondWon", "bpSaved", "form", "notes"]) body[k] = v("t-" + k);
      await api("/api/tennis", { method: "POST", body: JSON.stringify(body) });
      S.tennis = {}; S.tPlayer = {}; f.reset(); $("#msg-tennis").textContent = "Joueur enregistré.";
    }
    if (f.id === "f-code") {
      const r = await api("/api/codes", { method: "POST", body: JSON.stringify({ role: v("c-role"), email: v("c-email"), label: v("c-label"), days: v("c-days") }) });
      S.codes = null; await loadCodes(); $("#msg-code").textContent = `Code créé : ${r.code.code}` + (r.code.role === "admin" ? (r.mailed ? ` (envoyé par e-mail à ${r.code.email})` : ` · à envoyer à ${r.code.email} : l'envoi d'e-mails n'est pas branché`) : "");
    }
  } catch (err) { flash(err.message); }
  const b2 = document.querySelector(`#${f.id} button[type=submit]`); if (b2) b2.disabled = false;
});

/* ---------- Protections anti-capture (mode VIP uniquement, dissuasives) ---------- */
const subscriber = () => S.me?.role === "vip" || S.me?.role === "member";
const hide = () => { if (subscriber()) document.body.classList.add("away"); };
const show = () => document.body.classList.remove("away");
window.addEventListener("blur", hide);
window.addEventListener("focus", show);
document.addEventListener("visibilitychange", () => (document.hidden ? hide() : show()));
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.me && (S.view === "accueil" || (S.view === "tennis" && S.tTab === "jour"))) { lastTLive = Date.now(); pollTennisLive(); } });
document.addEventListener("contextmenu", (e) => { if (subscriber()) e.preventDefault(); });
/* Premium : une analyse ne se lit qu'en maintenant le doigt ou la souris dessus (rend les captures pénibles, avec le filigrane). */
const PEEK = ".tip,.ai-box,.tip-an";
let peeked = null;
const unpeek = () => { peeked?.classList.remove("peek"); peeked = null; };
document.addEventListener("pointerdown", (e) => { if (S.me?.role !== "vip") return; const el = e.target.closest?.(PEEK); if (!el) return; const box = el.parentElement?.closest?.(PEEK) || el; unpeek(); box.classList.add("peek"); peeked = box; });
for (const ev of ["pointerup", "pointercancel", "blur"]) window.addEventListener(ev, unpeek);
document.addEventListener("visibilitychange", unpeek);
document.addEventListener("copy", (e) => { if (subscriber() && !e.target.closest?.("input,textarea")) e.preventDefault(); });

/* Retour de Stripe après paiement : /?paiement=cs_... → page « Merci » qui affiche le code d'accès. */
{
  const ps = new URLSearchParams(location.search).get("paiement");
  if (ps && /^cs_(test|live)_[A-Za-z0-9]+$/.test(ps)) { S.pay = { session: ps, state: "pending", tries: 0 }; history.replaceState(null, "", "/#merci"); }
}
boot();

/* Photo de joueur introuvable : on affiche ses initiales à la place */
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.classList.contains("avatar")) return;
  const sp = document.createElement("span");
  sp.className = img.className + " avatar-fb"; sp.style.background = img.dataset.bg || ""; sp.textContent = img.dataset.ini || "";
  img.replaceWith(sp);
}, true);
