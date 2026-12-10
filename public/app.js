"use strict";
/* Jeu Décisif — interface. Toutes les données viennent des fonctions /api/*. */

const S = {
  me: null, view: "direct", param: null,
  league: null, live: null, day: null, dayDate: null, status: null,
  standings: {}, standMode: "all", teams: {}, team: {}, top: {},
  scorers: {}, scWhen: "today", year: {}, yMonth: "all", aiCache: {},
  tour: "atp", tTab: "jour", tennis: {}, tPlayer: {}, tSearch: "", h2h: { a: "", b: "", res: null },
  bets: null, cat: "safe", codes: null, fl: "all", alFilter: "all", tours: null, tourDetail: {},
  loading: {}, errors: {},
};
const LABEL = { safe: "Safe", medium: "Fun", fun: "Ultra fun", live: "Direct" };
const TABS = { safe: "Safe", medium: "Fun", fun: "Ultra fun", match: "Pari du match", live: "Direct" };
const STATUS = { pending: ["En cours", "st-pending"], won: ["Gagné", "st-won"], lost: ["Perdu", "st-lost"], void: ["Remboursé", "st-void"] };
const LIVE = new Set(["1H", "HT", "2H", "ET", "BT", "P", "LIVE", "INT", "SUSP"]);
const OVER = new Set(["FT", "AET", "PEN"]);
const POS = { G: "Gardien", D: "Défenseur", M: "Milieu", F: "Attaquant" };
const SURF_FR = { Hard: "Dur", Clay: "Terre battue", Grass: "Gazon", Carpet: "Moquette" };
const STAT_FR = [["possession", "Possession", "%"], ["xg", "Buts attendus (xG)", ""], ["shots", "Tirs", ""], ["shotsOn", "Tirs cadrés", ""], ["corners", "Corners", ""], ["fouls", "Fautes", ""], ["yellow", "Cartons jaunes", ""], ["passPct", "Passes réussies", "%"], ["saves", "Arrêts", ""]];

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
const logo = (t, cls = "") => t?.logo && S.me?.showMedia
  ? `<img class="logo ${cls}" src="${esc(t.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
  : `<span class="mono-badge ${cls}" style="background:${hue(t?.name)};${cls === "lg" ? "width:64px;height:64px;font-size:1.3rem" : cls === "xl" ? "width:96px;height:96px;font-size:1.8rem" : ""}">${esc(initials(t?.name))}</span>`;
const photoOf = (p) => p?.photo || (/^\d+$/.test(String(p?.id ?? "")) ? `https://media.api-sports.io/football/players/${p.id}.png` : null);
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
  ["Nos paris"], ["proposes", "Nos paris proposés", I.ticket],
  ["Tennis"], ["tennis", "Matchs du jour", I.ball], ["tournois", "Tournois", I.table],
  ["Football"], ["direct", "Scores en direct", I.live], ["classements", "Classements", I.table],
  ["Suivi"], ["resultats", "Nos résultats", I.chart], ["risques", "Jeu responsable", I.heart], ["admin", "Admin", I.cog],
];
/* Alertes pas encore vues (mémorisées dans ce navigateur) */
const seenAt = () => { try { return Number(localStorage.getItem("tp_alerts_seen") || 0); } catch { return 0; } };
const markSeen = () => { try { localStorage.setItem("tp_alerts_seen", String(Date.now())); } catch {} };
const unseen = () => (S.alerts || []).filter((a) => a.t > seenAt()).length;
function renderNav() {
  const liveCount = (S.live?.fixtures || []).filter((f) => LIVE.has(f.status)).length;
  const top = S.view.split("-")[0];
  const map = { equipe: "equipes", joueur: "joueurs" };
  const cur = map[top] || top;
  const navList = isPublic()
    ? [["Jeu Décisif"], ["accueil", "Accueil", I.spark], ["vip", "Espace membres", I.ticket], ["Tennis"], ["tennis", "Matchs du jour", I.ball], ["tournois", "Tournois", I.table], ["Football"], ["direct", "Scores en direct", I.live], ["classements", "Classements", I.table], ["Suivi"], ["resultats", "Nos résultats", I.chart], ["risques", "Jeu responsable", I.heart]]
    : NAV.filter((n) => n[0] !== "admin" || S.me?.role === "admin");
  const gcls = (g) => (/tennis/i.test(g) ? "g-tennis" : /foot/i.test(g) ? "g-foot" : "g-values");
  const groups = []; for (const n of navList) { if (n.length === 1) groups.push({ name: n[0], items: [] }); else (groups[groups.length - 1] || groups[groups.push({ name: "", items: [] }) - 1]).items.push(n); }
  const curG = groups.find((g) => g.items.some((n) => n[0] === cur)) || groups[0];
  $("#nav").innerHTML = groups.map((g) => `${g.name ? `<div class="nav-group ${gcls(g.name)}">${g.name}</div>` : ""}${g.items.map((n) =>
    `<a class="nav-item ${g === curG ? "cur-g" : ""}" href="#${n[0]}" ${cur === n[0] ? 'aria-current="page"' : ""}>${n[2]}<span>${n[1]}</span>${n[0] === "direct" && liveCount ? `<span class="count">${liveCount}</span>` : ""}${n[0] === "alertes" && unseen() ? `<span class="count">${unseen()}</span>` : ""}</a>`).join("")}`).join("");
  let sw = $("#sportsw"); if (!sw) { sw = document.createElement("div"); sw.id = "sportsw"; sw.className = "sportsw"; sw.setAttribute("role", "navigation"); sw.setAttribute("aria-label", "Rubriques"); $("#nav").before(sw); }
  sw.innerHTML = groups.filter((g) => g.name && g.items.length).map((g) => `<a class="${gcls(g.name)}" href="#${g.items[0][0]}" aria-current="${g === curG}">${esc(g.name)}</a>`).join("");
  const st = S.status?.sync;
  $("#side-foot").innerHTML = `${S.theme?.team ? `<div class="theme-note"><i style="background:var(--gold)"></i><i style="background:var(--gold2,var(--gold))"></i><span>Aux couleurs du favori de la Ligue des champions : <b>${esc(S.theme.team.name)}</b></span></div>` : ""}${st ? `<div class="sync"><div><b>${st.limited ? "Base de stats" : `Base de stats : ${st.pct} %`}</b></div>${st.limited ? "" : `<div class="meter"><i style="width:${st.pct}%"></i></div>`}<div>${st.matches} matchs depuis le ${new Date(st.since + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long" })} · ${st.detailed} analysés en détail</div></div>` : ""}
  ${S.me?.role === "public" ? `<button class="btn ghost" id="login-btn" type="button">Connexion</button>` : S.me?.role === "member" ? `<button class="btn ghost" id="login-btn" type="button">Connexion admin</button>` : ""}${S.me && S.me.role !== "public" ? `<button class="btn ghost" id="logout" type="button">Déconnexion</button>` : ""}`;
}

function parseHash() {
  const h = decodeURIComponent(location.hash.slice(1)) || (S.me?.role === "public" ? "accueil" : "proposes");
  const [view, ...rest] = h.split("-");
  return { view, param: rest.join("-") };
}
/* Partie publique : le minimum (scores, classements, équipes, résultats). Tout le reste demande une connexion. */
const PUBLIC_VIEWS = new Set(["accueil", "direct", "hier", "matchs", "classements", "equipes", "equipe", "tennis", "tournois", "resultats", "risques", "legal", "vip", "merci"]);
const isPublic = () => S.me?.role === "public";
function route() {
  if (!S.me) return;
  const { view, param } = parseHash();
  S.view = VIEWS[view] ? view : isPublic() ? "accueil" : "proposes";
  S.param = param;
  if (isPublic() && !PUBLIC_VIEWS.has(S.view)) { S.locked = S.view; S.view = "vip"; } else S.locked = null;
  if (S.view === "admin" && S.me.role !== "admin") { location.hash = "direct"; return; }
  render(); window.scrollTo(0, 0);
  LOADERS[S.view]?.();
}
window.addEventListener("hashchange", route);

/* ---------- Illustrations des en-têtes (dessins maison, par rubrique) ---------- */
const SPORT_OF = { accueil: "tennis", vip: "values", merci: "values", risques: "values", legal: "values", admin: "values", tennis: "tennis", tournois: "tennis", alertes: "tennis", rapport: "foot", direct: "foot", classements: "foot", equipes: "foot", equipe: "foot", joueurs: "foot", matchs: "foot", buteurs: "foot", hier: "foot", proposes: "values", paris: "values", resultats: "values" };
const ART = {
  tennis: `<svg viewBox="0 0 360 200" aria-hidden="true"><defs><linearGradient id="gc" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A74E0"/><stop offset="1" stop-color="#2C52C0"/></linearGradient></defs>
    <path d="M70 196 L130 40 L300 40 L360 196 Z" fill="url(#gc)"/>
    <g fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" opacity=".95"><path d="M70 196 L130 40 L300 40 L360 196 Z"/><path d="M92 196 L146 40 M338 196 L284 40"/><path d="M113 118 L317 118"/><path d="M134 66 L296 66"/><path d="M215 66 L215 118"/><path d="M215 118 L215 196"/></g>
    <g><path d="M96 104 L334 104" stroke="#2b2b2b" stroke-width="3"/><path d="M96 104 L96 86 L334 86 L334 104" fill="none" stroke="#f4f1ea" stroke-width="2"/><path d="M100 88 L330 88" stroke="#000" stroke-opacity=".25" stroke-width="14" stroke-dasharray="2 4"/></g>
    <path class="traj" d="M60 150 Q170 -10 268 78" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="3 7" opacity=".8"/>
    <g class="ball"><circle cx="268" cy="78" r="11" fill="#d7f04b"/><path d="M259 72 Q268 80 277 72 M259 85 Q268 77 277 85" stroke="#fff" stroke-width="1.8" fill="none"/></g></svg>`,
  foot: `<svg viewBox="0 0 360 200" aria-hidden="true"><defs><linearGradient id="gp" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a9a58"/><stop offset="1" stop-color="#257a41"/></linearGradient><clipPath id="pc"><path d="M60 196 L125 40 L305 40 L370 196 Z"/></clipPath></defs>
    <path d="M60 196 L125 40 L305 40 L370 196 Z" fill="url(#gp)"/>
    <g clip-path="url(#pc)" fill="#000" opacity=".07"><rect x="0" y="40" width="400" height="26"/><rect x="0" y="92" width="400" height="30"/><rect x="0" y="152" width="400" height="44"/></g>
    <g fill="none" stroke="#fff" stroke-width="2.4" stroke-linejoin="round" opacity=".95"><path d="M60 196 L125 40 L305 40 L370 196 Z"/><path d="M95 112 L335 112"/><ellipse cx="215" cy="112" rx="44" ry="16"/><path d="M176 40 L172 58 L258 58 L254 40"/><path d="M160 196 L166 166 L264 166 L270 196"/></g>
    <circle cx="215" cy="112" r="3" fill="#fff"/>
    <g class="ball"><circle cx="150" cy="140" r="15" fill="#fff" stroke="#1d1d1d" stroke-width="1.5"/><path d="M150 133 l6 4.5 -2.5 7 h-7 l-2.5 -7 Z" fill="#1d1d1d"/><path d="M150 125 V133 M156 137.5 l7 -2.5 M153.5 144.5 l4.5 6 M146.5 144.5 l-4.5 6 M144 137.5 l-7 -2.5" stroke="#1d1d1d" stroke-width="1.3"/></g></svg>`,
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
  setTimeout(() => $("#code").focus(), 50);
}
$("#gate-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector("button[type=submit]"); btn.disabled = true; $("#gate-err").textContent = "";
  try {
    const r = await fetch("/api/login", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: $("#code").value }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Connexion impossible");
    $("#code").value = ""; S.bets = null; S.tennis = {}; S.live = null; await boot(); if (S.view === "vip") location.hash = S.locked || "tennis";
  } catch (err) { $("#gate-err").textContent = err.message; }
  btn.disabled = false;
});

/* Couleurs du site : celles du favori de la Ligue des champions, choisies et mises à jour automatiquement par le serveur */
function applyTheme(t) {
  if (!t?.primary || !/^#[0-9a-f]{6}$/i.test(t.primary)) return;
  const r = document.documentElement.style;
  r.setProperty("--gold", t.primary);
  r.setProperty("--gold-ink", /^#[0-9a-f]{6}$/i.test(t.ink || "") ? t.ink : "#14110a");
  if (/^#[0-9a-f]{6}$/i.test(t.secondary || "")) r.setProperty("--gold2", t.secondary);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0a0e13");
  S.theme = t;
}
async function boot() {
  try { S.me = await api("/api/me"); } catch { S.me = { role: "public", code: "", leagues: [], showMedia: true, liveRefresh: 1800 }; }
  $("#gate").hidden = true; document.body.classList.remove("locked");
  document.body.classList.toggle("public", S.me.role === "public");
  if (S.me.telegram) { $("#gate-tg").href = S.me.telegram; $("#gate-tg").hidden = false; }
  if (S.me.role === "vip" || S.me.role === "member") {
    // Filigrane : nom du site + code de l'abonné + date. Une capture qui circule désigne le code à révoquer.
    const stamp = `Jeu Décisif · ${S.me.code} · ${new Date().toLocaleDateString("fr-FR")}`;
    $("#mark").innerHTML = Array(140).fill(`<span>${esc(stamp)}</span>`).join("");
  } else $("#mark").innerHTML = "";
  if (!S.league) S.league = S.me.leagues[0]?.id;
  // Nouvelle DA tennis premium : les couleurs ne changent plus selon le club favori de la LDC
  route();
  // Fait avancer la base de stats en arrière-plan, puis rafraîchit l'état
  pulse();
}
async function pulse() {
  // La base de stats avance seule (tâche planifiée) : seul un admin la pousse en plus depuis son navigateur.
  if (S.me?.role === "admin") try { await fetch("/api/sync", { method: "POST", credentials: "same-origin" }); } catch {}
  try { S.status = await api("/api/football?r=status"); renderNav(); } catch {}
}
setInterval(() => { if (!document.hidden && S.me) pulse(); }, 15 * 60e3);
/* Direct : rafraîchi au rythme annoncé par le serveur (30 min en gratuit, quelques dizaines de secondes en formule payante). */
let lastLive = 0, lastTennis = Date.now(), lastSheet = 0, lastTLive = 0, tLiveBusy = false;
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

  if (S.sheet && !$("#modal").hidden && S.sheet.live && Date.now() - lastSheet > Math.max(20, S.sheet.refresh || 60) * 1000) { lastSheet = Date.now(); refreshSheet(); }
}, 10e3);

/* ---------- Chargements ---------- */
const loadReport = () => load("report", async () => { S.report = await api("/api/football?r=report"); });
const loadLive = (quiet) => load("live", async () => { S.live = await api("/api/football?r=live"); }, quiet);
const loadDay = () => load("day", async () => { S.day = await api(`/api/football?r=day&date=${S.dayDate}`); });
const loadStandings = (l) => load("st" + l, async () => { S.standings[l] = await api(`/api/football?r=standings&league=${l}`); });
const loadTeams = (l) => load("tm" + l, async () => { S.teams[l] = (await api(`/api/football?r=teams&league=${l}`)).teams; });
const loadTeam = (id) => load("team" + id, async () => { S.team[id] = await api(`/api/football?r=team&id=${id}`); });
const loadScorers = (w) => load("sc" + w, async () => { S.scorers[w] = await api(`/api/football?r=scorers&when=${w}`); });
const loadYear = (l) => load("yr" + l, async () => { S.year[l] = await api(`/api/football?r=year&league=${l}`); });
const loadTop = (l) => load("top" + l, async () => { S.top[l] = await api(`/api/football?r=top&league=${l}`); });
const loadTennis = (t) => load("tn" + t, async () => { S.tennis[t] = await api(`/api/tennis?tour=${t}`); });
const loadTPlayer = (t, id) => load("tp" + id, async () => { S.tPlayer[id] = (await api(`/api/tennis?tour=${t}&id=${encodeURIComponent(id)}`)).player; });
const loadExtras = () => { if (isPublic()) return; if (!S.mp) load("mp", async () => { S.mp = await api("/api/football?r=matchpicks"); }, true); if (!S.alerts) loadAlerts(); };
/* Alertes : rechargées toutes les 2 minutes pour les membres ; notification du navigateur si elle est activée */
async function loadAlerts() {
  try {
    const before = new Set((S.alerts || []).map((a) => a.t + a.match));
    const list = (await api("/api/football?r=alerts")).alerts || [];
    const fresh = S.alerts ? list.filter((a) => !before.has(a.t + a.match)) : [];
    S.alerts = list; S.errors.alerts = null;
    if (S.view === "alertes") markSeen();
    try { if (fresh.length && "Notification" in window && Notification.permission === "granted") for (const a of fresh.slice(0, 3)) new Notification("Jeu Décisif · " + a.sport, { body: `${a.match}\n${a.event}` }); } catch {}
  } catch (e) { S.errors.alerts = e.message; }
  // On ne redessine que le menu (badge), sauf sur les pages qui affichent les alertes
  if (S.view === "alertes" || (S.view === "paris" && S.cat === "live")) render(); else renderNav();
}
let lastAlerts = 0;
/* Mise à jour automatique de la page affichée (scores, matchs, paris) toutes les 60 secondes, sans recharger */
setInterval(() => {
  if (document.hidden || !S.me || document.querySelector(".modal.open, dialog[open]")) return;
  const v = S.view;
  if (v === "tournois" || (v === "tennis" && S.tTab !== "jour")) { const t = S.tour || "atp"; load("tn" + t, async () => { S.tennis[t] = await api(`/api/tennis?tour=${t}`); }, true); }
  else if (v === "direct") load("live", async () => { S.live = await api("/api/football?r=live"); }, true);
  else if (v === "proposes" || v === "paris") load("prop", async () => { S.prop = await api("/api/football?r=proposes"); }, true);
}, 60e3);

const loadBets = () => load("bets", async () => { const r = await api("/api/bets"); S.bets = r.bets; S.history = r.history || []; S.roi = r.roi || {}; S.clv = r.clv || null; S.since = r.since || null; S.archiveRoi = r.archiveRoi || null; });
const loadCodes = () => load("codes", async () => { S.codes = (await api("/api/codes")).codes; });
const loadBilan = () => { if (!S.bilan) load("bilan", async () => { S.bilan = (await api("/api/football?r=bilan")).summary || { paris: 0, derniers: [] }; }, true); };
const loadCom = () => load("com", async () => { S.com = await api("/api/com"); });

const LOADERS = {
  merci: () => pollPayment(),
  direct: () => loadLive(),
  rapport: () => { if (!S.report) loadReport(); loadExtras(); if (!S.push) pushState().then(render); },
  hier: () => { if (!S.dayDate) S.dayDate = shiftDay(parisToday(), -1); if (!S.day || S.day.date !== S.dayDate) loadDay(); },
  classements: () => !S.standings[S.league] && loadStandings(S.league),
  matchs: () => !S.year[S.league] && loadYear(S.league),
  equipes: () => !S.teams[S.league] && loadTeams(S.league),
  equipe: () => S.param && !S.team[S.param] && loadTeam(S.param),
  joueurs: () => !S.top[S.league] && loadTop(S.league),
  buteurs: () => { if (!S.scorers[S.scWhen]) loadScorers(S.scWhen); if (!S.top[S.league]) loadTop(S.league); },
  accueil: () => { if (!S.tennis.atp) loadTennis("atp"); loadBilan(); },
  tennis: () => {
    const [t, id] = (S.param || "").split("~");
    if (t) S.tour = t;
    if (!S.tennis[S.tour]) loadTennis(S.tour);
    if (id && !S.tPlayer[id]) loadTPlayer(S.tour, id);
  },
  proposes: () => { if (!S.prop) load("prop", async () => { S.prop = await api("/api/football?r=proposes"); }); if (!S.push) pushState().then(render); },
  alertes: () => { loadAlerts(); },
  tournois: () => { if (!S.tours) load("tours", async () => { S.tours = (await api("/api/tennis?tournois=1")).tours; }); if (S.param && !S.tourDetail[S.param]) load("td" + S.param, async () => { S.tourDetail[S.param] = await api(`/api/tennis?tid=${encodeURIComponent(S.param)}`); }); },
  resultats: () => { loadBilan(); },
  admin: () => { if (!S.codes) loadCodes(); if (!S.bets) loadBets(); if (!S.com) loadCom(); },
};

function leagueChips(extra = "") {
  return `<div class="chips" role="group" aria-label="Championnat">${S.me.leagues.map((l) => `<button class="chip" data-league="${l.id}" aria-pressed="${l.id === S.league}">${esc(l.name)}</button>`).join("")}${extra}</div>`;
}
const sinceFr = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long" });
function syncNotice() {
  const st = S.status?.sync;
  if (!st) return "";
  if (st.limited) return `<div class="notice"><div><b>Statistiques calculées sur les matchs depuis le ${sinceFr(st.since)} (${st.matches} matchs).</b> La version gratuite de l'API ne donne accès qu'aux matchs de la veille au lendemain : la base s'enrichit automatiquement chaque jour.</div></div>`;
  if (st.pct >= 100) return "";
  return `<div class="notice"><div><b>La base de statistiques se construit (${st.pct} %).</b> Les chiffres se complètent automatiquement au fil des heures.</div></div>`;
}

/* ---------- Direct ---------- */
function matchRow(f, opts = {}) {
  const live = LIVE.has(f.status), over = OVER.has(f.status);
  const time = live ? `<div class="mtime live">${f.status === "HT" ? "MT" : (f.elapsed ?? "") + "'"}</div>` : over ? `<div class="mtime">Fin</div>` : f.status === "PST" ? `<div class="mtime">Reporté</div>` : `<div class="mtime">${fmtTime(f.date)}</div>`;
  const hl = over && f.gh < f.ga, al = over && f.ga < f.gh;
  return `<button class="mrow" data-match="${f.id}" type="button">${opts.date ? `<div class="mtime">${fmtDay(f.date)}</div>` : time}
    <div class="mteams"><div class="mteam ${hl ? "lose" : ""}">${logo(f.home)}<span>${esc(f.home.name)}</span></div><div class="mteam ${al ? "lose" : ""}">${logo(f.away)}<span>${esc(f.away.name)}</span></div>${oddsMini(f)}</div>
    <div class="mscore ${live ? "live" : ""}"><span class="${hl ? "lose" : ""}">${f.gh ?? "–"}</span><span class="${al ? "lose" : ""}">${f.ga ?? "–"}</span></div></button>`;
}
function oddsMini(f) {
  const lo = LIVE.has(f.status) ? f.liveOdds : null;
  const o = lo?.home ? lo : f.odds?.home ? f.odds : null;
  const x = (v) => (v ? Number(v).toFixed(2) : "–");
  if (!o && !lo?.ou) return "";
  return `<div class="odds-mini ${lo ? "is-live" : ""}">${lo ? `<span class="pill live" style="padding:0 6px">cotes live</span>` : ""}${o ? `<span>1 <b>${x(o.home)}</b></span><span>N <b>${x(o.draw)}</b></span><span>2 <b>${x(o.away)}</b></span>` : ""}${lo?.ou ? `<span>+${lo.ou.line} <b>${x(lo.ou.over)}</b></span><span>−${lo.ou.line} <b>${x(lo.ou.under)}</b></span>` : ""}</div>`;
}
function groupByLeague(list) {
  const g = new Map();
  for (const f of list) { if (!g.has(f.league)) g.set(f.league, { name: f.leagueName, logo: f.leagueLogo, list: [] }); g.get(f.league).list.push(f); }
  return [...g.values()];
}
/* Filtre par championnat, partagé entre le Direct et « Le jour en bref » */
function leagueFilter(items, get = (x) => x) {
  const seen = new Map();
  for (const x of items) { const f = get(x); if (!seen.has(f.league)) seen.set(f.league, { name: f.leagueName, n: 0 }); seen.get(f.league).n++; }
  if (S.fl !== "all" && !seen.has(Number(S.fl))) S.fl = "all";
  const chips = seen.size > 1 ? `<div class="chips" role="group" aria-label="Filtrer par championnat"><button class="chip" data-fl="all" aria-pressed="${S.fl === "all"}">Tous <span class="dim">${items.length}</span></button>${[...seen].map(([id, l]) => `<button class="chip" data-fl="${id}" aria-pressed="${String(S.fl) === String(id)}">${esc(l.name)} <span class="dim">${l.n}</span></button>`).join("")}</div>` : "";
  return { chips, keep: (x) => S.fl === "all" || String(get(x).league) === String(S.fl) };
}
function vDirect() {
  const d = S.live;
  const all = d?.fixtures || [];
  const lf = leagueFilter(all);
  const list = all.filter(lf.keep);
  const nLive = list.filter((f) => LIVE.has(f.status)).length;
  const upd = d?.updatedAt ? `Mis à jour à ${fmtTime(d.updatedAt)}` : "";
  return `<div class="head"><div><span class="eyebrow">${d ? fmtLong(d.date) : "Aujourd'hui"}</span><h1>Direct</h1>
    <p class="lede">${nLive ? `<span class="pill live">${nLive} en cours</span> ` : ""}${list.length} match${list.length > 1 ? "s" : ""} aujourd'hui dans les championnats suivis. ${upd}</p></div>
    <a class="btn ghost" href="#hier">Bilan d'hier →</a></div>
  ${errBox("live")}
  ${!d && S.loading.live ? skel(4) : ""}
  ${lf.chips}
  ${d && !all.length ? empty("Pas de match aujourd'hui dans les championnats suivis.", "Consulte le bilan d'hier ou les classements.") : ""}
  ${groupByLeague(list).map((g) => `<section class="league-block"><div class="league-head">${g.logo && S.me.showMedia ? `<img class="logo" src="${esc(g.logo)}" alt="">` : ""}${esc(g.name)}<span class="n">${g.list.length} match${g.list.length > 1 ? "s" : ""}</span></div>${g.list.map((f) => matchRow(f)).join("")}</section>`).join("")}`;
}

/* ---------- Analyse d'une journée ---------- */
function vHier() {
  if (!S.dayDate) S.dayDate = shiftDay(parisToday(), -1);
  const d = S.day && S.day.date === S.dayDate ? S.day : null;
  const today = parisToday();
  const head = `<div class="head"><div><span class="eyebrow">Analyse</span><h1>Bilan de la journée</h1><p class="lede">Tendances, joueurs du jour et statistiques de chaque match.</p></div>
    <div class="daynav"><button class="btn icon" data-day="-1" aria-label="Jour précédent">‹</button><strong>${fmtLong(S.dayDate)}</strong><button class="btn icon" data-day="1" aria-label="Jour suivant" ${S.dayDate >= shiftDay(today, -1) ? "disabled" : ""}>›</button></div></div>`;
  if (!d) return head + errBox("day") + skel(4);
  if (!d.count) return head + syncNotice() + empty(d.swept ? "Aucun match terminé ce jour-là dans les championnats suivis." : "Cette journée n'est pas encore dans la base.", d.swept ? "" : "Elle sera ajoutée automatiquement dans les prochaines heures.");
  const s = d.summary;
  return head + `
  <div class="kpis">${kpi(d.count, "matchs joués", true)}${kpi(s.goalsAvg, "buts par match")}${kpi(s.o25Pct + " %", "plus de 2,5 buts")}${kpi(s.bttsPct + " %", "les deux équipes marquent")}${kpi(s.homePct + " %", "victoires à domicile")}${kpi(s.drawPct + " %", "matchs nuls")}${kpi(s.awayPct + " %", "victoires à l'extérieur")}${kpi(s.comebacks, "remontées après la mi-temps")}</div>
  ${d.stars.length ? `<section class="card"><div class="card-head"><h2>Joueurs du jour</h2><span class="muted">Meilleures notes du jour</span></div><div class="stars">${d.stars.map((p) => `<div class="star">${avatar(p)}<div><b>${p.rating.toFixed(1)}</b><div style="font-weight:700">${esc(p.name)}</div><div class="muted" style="font-size:.76rem">${esc(p.teamName)} · ${p.g ? p.g + " but" + (p.g > 1 ? "s" : "") : ""}${p.g && p.a ? ", " : ""}${p.a ? p.a + " passe" + (p.a > 1 ? "s" : "") : ""}${!p.g && !p.a ? esc(p.match) : ""}</div></div></div>`).join("")}</div></section>` : ""}
  ${groupByLeague(d.matches).map((g) => `<section class="grid2" style="gap:14px"><h2 style="grid-column:1/-1">${esc(g.name)}</h2>${g.list.map(dayCard).join("")}</section>`).join("")}`;
}
function dayCard(m) {
  const st = m.stats;
  const H = st ? st[m.home.id] || {} : {}, A = st ? st[m.away.id] || {} : {};
  const gH = (m.goals || []).filter((g) => g.team === m.home.id), gA = (m.goals || []).filter((g) => g.team === m.away.id);
  const gl = (g) => `${esc(g.player)}${g.min ? ` ${g.min}'` : ""}${g.goals > 1 ? ` ×${g.goals}` : ""}${g.detail === "Penalty" ? " (pén.)" : g.detail === "Own Goal" ? " (csc)" : ""}`;
  return `<article class="mcard" data-match="${m.id}">
    <div class="mcard-top"><div class="t">${logo(m.home)}<span>${esc(m.home.name)}</span></div><div class="sc">${m.gh} - ${m.ga}${m.hth != null ? `<small>MT ${m.hth}-${m.hta}</small>` : ""}</div><div class="t a"><span>${esc(m.away.name)}</span>${logo(m.away)}</div></div>
    ${gH.length || gA.length ? `<div class="scorers"><div>${gH.map(gl).join("<br>")}</div><div class="a">${gA.map(gl).join("<br>")}</div></div>` : ""}
    ${st ? vsRows([["Possession", H.possession, A.possession, "%"], ["xG", H.xg, A.xg], ["Tirs", H.shots, A.shots], ["Tirs cadrés", H.shotsOn, A.shotsOn]], m.home.name, m.away.name) : `<p class="dim" style="font-size:.8rem">Statistiques détaillées en cours de récupération.</p>`}
    ${m.top ? `<div class="row"><span>Homme du match : <b style="color:var(--ink)">${esc(m.top.name)}</b></span>${rt(m.top.rating)}</div>` : ""}
  </article>`;
}

/* ---------- Matchs de l'année ---------- */
function vMatchs() {
  const d = S.year[S.league];
  const months = d ? [...new Set(d.matches.map((m) => m.date.slice(0, 7)))] : [];
  const list = d ? d.matches.filter((m) => S.yMonth === "all" || m.date.startsWith(S.yMonth)) : [];
  const groups = {};
  for (const m of list) (groups[m.date.slice(0, 10)] ||= []).push(m);
  const s = d?.summary;
  return `<div class="head"><div><span class="eyebrow">Historique</span><h1>Matchs de l'année ${d?.year || ""}</h1><p class="lede">Tous les matchs de l'année civile : fin de la saison précédente depuis janvier, puis la saison en cours. Ce sont ces matchs que l'agent IA utilise pour ses analyses.</p></div></div>
  ${leagueChips()}${errBox("yr" + S.league)}
  ${!d ? skel(5) : `<div class="kpis">${kpi(s.played, "matchs joués", true)}${kpi(s.goalsAvg, "buts par match")}${kpi(s.o25Pct + " %", "plus de 2,5 buts")}${kpi(s.bttsPct + " %", "les deux marquent")}${kpi(s.homePct + " %", "victoires à domicile")}${kpi(s.drawPct + " %", "nuls")}${kpi(s.awayPct + " %", "victoires à l'extérieur")}${kpi(s.upcoming, "matchs à venir")}</div>
  <div class="chips" role="group" aria-label="Mois"><button class="chip" data-ymonth="all" aria-pressed="${S.yMonth === "all"}">Tous</button>${months.map((mo) => `<button class="chip" data-ymonth="${mo}" aria-pressed="${S.yMonth === mo}">${new Date(mo + "-15T12:00:00Z").toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</button>`).join("")}</div>
  ${Object.entries(groups).slice(0, 60).map(([day, ms]) => `<section class="league-block"><div class="league-head">${fmtLong(day)}<span class="n">${esc(ms[0].round || "")}</span></div>${ms.map((f) => matchRow(f)).join("")}</section>`).join("") || empty("Aucun match pour cette période.")}`}`;
}

/* ---------- Classements ---------- */
function vClassements() {
  const st = S.standings[S.league];
  const mode = S.standMode;
  const rows = st?.rows || [];
  const n = rows.length;
  const pick = (r) => (mode === "all" ? r : r[mode]);
  const sorted = mode === "all" ? rows : [...rows].sort((a, b) => pick(b).pts - pick(a).pts || pick(b).diff - pick(a).diff);
  return `<div class="head"><div><span class="eyebrow">Football</span><h1>Classements</h1><p class="lede">${S.status?.fd ? "Saison complète." : `Calculés à partir des matchs enregistrés${S.status?.sync ? " depuis le " + sinceFr(S.status.sync.since) : ""}.`} Domicile et extérieur séparés pour repérer les équipes qui changent de visage.</p></div>
  <div class="seg" role="group" aria-label="Type de classement">${[["all", "Général"], ["home", "Domicile"], ["away", "Extérieur"]].map(([k, l]) => `<button data-stand="${k}" aria-pressed="${mode === k}">${l}</button>`).join("")}</div></div>
  ${leagueChips()}${S.status?.fd ? "" : syncNotice()}${errBox("st" + S.league)}
  ${!st ? skel(6) : !n ? empty("Pas encore de match enregistré pour ce championnat.") : `<section class="card flush"><div class="tablewrap"><table><thead><tr><th>#</th><th>Équipe</th><th class="num">J</th><th class="num">V</th><th class="num">N</th><th class="num">D</th><th class="num">Buts</th><th class="num">Diff</th><th class="num">Pts</th><th class="num">+2,5</th><th class="num">BTTS</th><th>Forme</th></tr></thead><tbody>
  ${sorted.map((r, i) => { const x = pick(r); return `<tr class="clickable ${i < 4 && n > 10 ? "zone-ucl" : ""} ${i >= n - 3 && n > 10 ? "zone-down" : ""}" data-team="${r.team.id}"><td class="rank">${i + 1}</td><td class="team">${logo(r.team)}${esc(r.team.name)}</td><td class="num">${x.p}</td><td class="num">${x.w}</td><td class="num">${x.d}</td><td class="num">${x.l}</td><td class="num">${x.gf}:${x.ga}</td><td class="num">${x.diff > 0 ? "+" : ""}${x.diff}</td><td class="num"><b>${x.pts}</b></td><td class="num">${x.o25Pct}%</td><td class="num">${x.bttsPct}%</td><td>${form(r.form)}</td></tr>`; }).join("")}
  </tbody></table></div></section>`}`;
}

/* ---------- Équipes ---------- */
function vEquipes() {
  const list = S.teams[S.league];
  return `<div class="head"><div><span class="eyebrow">Football</span><h1>Équipes</h1><p class="lede">Choisis une équipe : bilan domicile / extérieur, tendances de buts, statistiques de match et effectif complet.</p></div></div>
  ${leagueChips()}${errBox("tm" + S.league)}
  ${!list ? skel(3) : !list.length ? empty("Pas encore d'équipe enregistrée pour ce championnat.") : `<div class="tiles">${list.map((t) => `<button class="tile" data-team="${t.id}" type="button">${logo(t, "lg")}<span>${esc(t.name)}</span></button>`).join("")}</div>`}`;
}
function vEquipe() {
  const t = S.team[S.param];
  if (!t) return `<button class="back" data-back>‹ Retour</button>${errBox("team" + S.param)}${skel(5)}`;
  const A = t.all, H = t.home, W = t.away, ms = t.matchStats;
  const sq = t.squad || [];
  const groups = {};
  for (const p of sq) (groups[p.pos || "?"] ||= []).push(p);
  return `<button class="back" data-back>‹ Retour</button>
  <section class="hero">${logo(t.team, "xl")}<div style="flex:1;min-width:220px"><span class="eyebrow">Fiche équipe</span><h1>${esc(t.team.name)}</h1>
    <div class="hero-meta">${form(t.form)}<span>${A.p} matchs analysés</span>${t.leagues.map((l) => `<span class="pill neutral">${esc(l.name)} · ${l.pts} pts</span>`).join("")}</div></div><button class="btn" data-aiteam="${S.param}" type="button">${I.spark}Analyse IA de l'équipe</button></section>
  <div id="ai-team"></div>
  <div class="kpis">${kpi(A.winPct + " %", "victoires", true)}${kpi(A.gfAvg, "buts marqués / match")}${kpi(A.gaAvg, "buts encaissés / match")}${kpi(A.o25Pct + " %", "matchs à +2,5 buts")}${kpi(A.bttsPct + " %", "les deux marquent")}${kpi(A.csPct + " %", "clean sheets")}</div>
  ${t.year && t.year.matches > A.p ? `<section class="card"><div class="card-head"><h2>Toute l'année ${new Date().getFullYear()}</h2><span class="muted" style="font-size:.8rem">${t.year.matches} matchs, fin de saison précédente comprise</span></div><div class="kpis">${kpi(t.year.all.winPct + " %", "victoires", true)}${kpi(t.year.all.gfAvg, "buts marqués / match")}${kpi(t.year.all.gaAvg, "buts encaissés / match")}${kpi(t.year.all.o25Pct + " %", "+2,5 buts")}${kpi(t.year.all.bttsPct + " %", "les deux marquent")}${kpi(t.year.home.winPct + " % / " + t.year.away.winPct + " %", "victoires dom. / ext.")}</div></section>` : ""}
  <div class="grid2">
    <section class="card"><div class="card-head"><h2>Domicile vs extérieur</h2></div>
    ${vsRows([["Matchs", H.p, W.p], ["Victoires", H.winPct, W.winPct, "%"], ["Nuls", H.drawPct, W.drawPct, "%"], ["Buts marqués / match", H.gfAvg, W.gfAvg], ["Buts encaissés / match", H.gaAvg, W.gaAvg], ["+2,5 buts", H.o25Pct, W.o25Pct, "%"], ["Les deux marquent", H.bttsPct, W.bttsPct, "%"], ["Clean sheets", H.csPct, W.csPct, "%"], ["Points", H.pts, W.pts]], "Domicile", "Extérieur")}</section>
    <section class="card"><div class="card-head"><h2>Profil de jeu</h2><span class="muted" style="font-size:.8rem">Moyenne sur ${ms.matches} matchs détaillés${S.status?.sync?.limited ? " depuis le " + sinceFr(S.status.sync.since) : ""}</span></div>
    ${ms.matches ? vsRows(STAT_FR.slice(0, 7).map(([k, l, u]) => [l, ms.for[k], ms.against[k], u]), t.team.name, "Adversaires") : `<p class="muted">Les statistiques de match (tirs, possession, xG) arrivent au fil de la synchronisation.</p>`}
    <div class="row"><span>Mène à la pause : ${t.halfTime.lead} fois, gagne ${t.halfTime.leadWonPct} %</span><span>Mené à la pause : ${t.halfTime.behind} fois, ${t.halfTime.behindPts} pts récupérés</span></div></section>
  </div>
  <div class="grid2">
    <section class="league-block"><div class="league-head">Derniers matchs</div>${t.recent.map((r) => `<button class="mrow" data-match="${r.id}" type="button"><div class="mtime">${fmtDay(r.date)}</div><div class="mteams"><div class="mteam">${logo(r.opp)}<span>${r.home ? "vs" : "à"} ${esc(r.opp.name)}</span></div><div class="dim" style="font-size:.74rem">${esc(r.league)}</div></div><div class="mscore">${form(r.res)}<span style="font-size:.85rem">${r.gf}-${r.ga}</span></div></button>`).join("") || `<div class="empty">Aucun match</div>`}</section>
    <section class="league-block"><div class="league-head">Prochains matchs</div>${t.upcoming.map((r) => `<div class="mrow" style="cursor:default"><div class="mtime">${fmtDay(r.date)}<br>${fmtTime(r.date)}</div><div class="mteams"><div class="mteam">${logo(r.opp)}<span>${r.home ? "vs" : "à"} ${esc(r.opp.name)}</span></div><div class="dim" style="font-size:.74rem">${esc(r.league)}</div></div><div></div></div>`).join("") || `<div class="empty">Calendrier à venir après la prochaine synchronisation</div>`}</section>
  </div>
  <section class="card"><div class="card-head"><h2>Effectif</h2><span class="muted" style="font-size:.8rem">${sq.length} joueurs utilisés${S.status?.sync?.limited ? " depuis le " + sinceFr(S.status.sync.since) : ""} · note moyenne API-Football</span></div>
  ${sq.length ? ["G", "D", "M", "F", "?"].filter((k) => groups[k]).map((k) => `<div style="display:grid;gap:10px"><h3 class="muted">${POS[k] || "Autres"}s</h3><div class="players">${groups[k].map((p) => `<button class="pcard" data-player="${t.apiTeamId ?? t.team.id}~${p.id}" type="button">${avatar(p)}<div style="min-width:0"><div class="pn">${esc(p.name)}</div><div class="ps">${p.all.matches} m · ${p.all.goals} b · ${p.all.assists} p</div></div>${rt(p.all.rating)}</button>`).join("")}</div></div>`).join("") : `<p class="muted">L'effectif apparaît dès que les détails des matchs sont synchronisés.</p>`}
  </section>`;
}

/* ---------- Rapport IA du jour ---------- */
function oddCell(label, odd, prob) {
  return `<div class="oc"><span class="ol">${label}</span><b>${odd ? odd.toFixed(2) : "–"}</b>${prob != null ? `<small>nous : ${prob} %</small>` : ""}</div>`;
}
function vRapport() {
  const r = S.report;
  const head = (lede) => `<div class="head"><div><span class="eyebrow">${r ? fmtLong(r.date) : "Aujourd'hui"}</span><h1>Values foot</h1><p class="lede">${lede}</p></div></div>`;
  if (!r) return head("Résumé de l'IA, values et matchs du jour.") + errBox("report") + skel(4);
  const upAll = r.cards.filter((c) => !OVER.has(c.fixture.status));
  const lf = leagueFilter(upAll, (c) => c.fixture);
  const upcoming = upAll.filter(lf.keep);
  const values = upcoming.flatMap((c) => c.values.map((v) => ({ ...v, c }))).sort((a, b) => b.edge - a.edge);
  const tv = []; // les values tennis restent dans la partie tennis
  const nVal = values.length + tv.length;
  return head(`Résumé écrit par l'IA, values repérées et matchs du jour. ${r.summaryAt ? `Mis à jour à ${fmtTime(r.summaryAt)}.` : ""}`) + `
  <div class="kpis">${kpi(upAll.length, "matchs de foot à venir", true)}${kpi(nVal, nVal > 1 ? "values repérées" : "value repérée")}<a class="kpi kpi-link" href="#proposes"><b>Paris</b><span>Nos paris proposés →</span></a><a class="kpi kpi-link" href="#alertes"><b>${(S.alerts || []).length}</b><span>alertes aujourd'hui →</span></a></div>
  ${S.push && S.push !== "on" ? `<a class="notice push" href="#alertes" style="text-decoration:none;color:inherit"><div><b>Reçois les values et les alertes sur ton téléphone</b>, même site fermé.</div><span class="btn ghost">Activer →</span></a>` : ""}
  ${r.summary ? `<details class="ai-details" open><summary>${I.spark}Le résumé de l'IA</summary>${aiBox(md(r.summary))}</details>` : `<div class="notice"><div><b>L'IA rédige le résumé du jour.</b> Il apparaît dès que les cotes des matchs sont disponibles.</div></div>`}
  <section class="card"><div class="card-head"><h2>Values du jour</h2><span class="muted" style="font-size:.8rem">Seulement les écarts nets sur des issues plausibles</span></div>
  ${nVal ? `<div class="vals">${values.map((v) => `<button class="val" data-match="${v.c.fixture.id}" type="button"><div><b>${esc(v.market)}</b><div class="muted" style="font-size:.78rem">${esc(v.c.fixture.home.name)} – ${esc(v.c.fixture.away.name)} · ${esc(v.c.fixture.leagueName)} · ${fmtTime(v.c.fixture.date)}</div></div><div class="val-n"><span class="odds-big">${v.odd.toFixed(2)}</span><small>nos chances ${v.prob} % · la cote dit ${v.implied} %</small></div><span class="pill safe">+${v.edge} %</span></button>`).join("")}${tv.map((v) => `<button class="val" type="button" data-tour-of="atp" data-tduel="${esc(v.side === 1 ? v.p1 : v.p2)},${esc(v.side === 1 ? v.p2 : v.p1)},${esc(v.s)}"><div><b>Victoire ${esc(v.player)}</b><div class="muted" style="font-size:.78rem">Tennis · face à ${esc(v.opp)} · ${esc(v.t)}</div></div><div class="val-n"><span class="odds-big">${v.odd.toFixed(2)}</span><small>nos chances ${v.prob} % · la cote dit ${Math.round(100 / v.odd)} %</small></div><span class="pill safe">+${v.ev} %</span></button>`).join("")}</div>`
  : `<p class="muted">Rien d'assez intéressant pour l'instant${upcoming.some((c) => c.odds) ? "" : " (les cotes arrivent au fil de la journée)"}. Pas de value, pas de pari : c'est voulu.</p>`}
  <p class="dim" style="font-size:.76rem">Une value = la cote paie au moins 5 % de plus que nos chances, sur une issue qui a au moins 35 % de chances (cote 4 maximum). Ce n'est jamais une certitude.</p></section>
  ${lf.chips}
  ${upcoming.length ? `<h2>Matchs du jour</h2><div class="grid2">${upcoming.map(reportCard).join("")}</div>` : empty("Pas de match à venir aujourd'hui dans les championnats suivis.")}
  <p class="dim" style="font-size:.78rem">Estimations statistiques, pas des conseils de mise. Jouer comporte des risques : endettement, isolement, dépendance. 09 74 75 13 13.</p>`;
}
function reportCard(c) {
  const f = c.fixture, m = c.model, o = c.odds;
  return `<section class="card"><div class="mcard-top"><div class="t">${logo(f.home)}<span>${esc(f.home.name)}</span></div><div class="sc" style="font-size:1rem">${LIVE.has(f.status) ? `<span class="live">${f.elapsed ?? ""}'</span>` : fmtTime(f.date)}<small>${esc(f.leagueName)}</small></div><div class="t a"><span>${esc(f.away.name)}</span>${logo(f.away)}</div></div>
  <div class="odds-grid">${oddCell("1", o?.home, m?.home)}${oddCell("N", o?.draw, m?.draw)}${oddCell("2", o?.away, m?.away)}${oddCell("+2,5", o?.over25, m?.over25)}${oddCell("Les 2 marquent", o?.bttsYes, m?.bttsYes)}</div>
  ${c.values.length ? `<div class="chips" style="flex-wrap:wrap">${c.values.map((v) => `<span class="pill safe">Value : ${esc(v.market)} à ${v.odd.toFixed(2)} (+${v.edge} %)</span>`).join("")}</div>` : `<div class="dim" style="font-size:.78rem">${o ? "Pas de value sur ce match." : "Cotes pas encore disponibles."}</div>`}
  <details class="ai-details"><summary>Détails : buteurs${c.ai ? " et analyse de l'IA" : ""}</summary>
  <div class="row" style="font-size:.76rem"><span>${o ? `Cotes ${esc(o.bookmaker)}` : ""}</span><span>${m ? `Buts attendus ${String(m.xgHome).replace(".", ",")} – ${String(m.xgAway).replace(".", ",")}` : "Pas assez de matchs pour le modèle"}</span></div>
  ${c.picks.length ? `<h3 style="margin:8px 0">Buteurs avec des chances</h3>${c.picks.slice(0, 3).map((p) => `<div class="pick" style="margin-bottom:8px"><div class="pick-head">${avatar(p, "head")}<div style="min-width:0"><div style="font-weight:800">${esc(p.name)}</div><div class="muted" style="font-size:.76rem">${esc(p.team.name)}${p.odd ? ` · cote ${p.odd.toFixed(2)}` : ""}</div></div><div class="pick-prob"><b>${p.prob} %</b><span class="pill ${{ solide: "safe", moyen: "medium", faible: "fun" }[p.level]}">${p.level}</span></div></div><ul>${p.reasons.slice(0, 3).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`).join("")}` : ""}
  ${c.ai ? aiBox(md(c.ai)) : `<div id="ai-rp-${f.id}"><button class="btn ghost" data-aimatch="${f.id}" data-aitarget="ai-rp-${f.id}" type="button">${I.spark}Analyse IA du match</button></div>`}
  </details></section>`;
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
async function aiRun(payload, target) {
  const key = JSON.stringify(payload);
  const el = typeof target === "string" ? $(target) : target;
  if (S.aiCache[key]) { el.innerHTML = aiBox(md(S.aiCache[key])); return; }
  el.innerHTML = aiBox(`<div class="ai-wait"><span class="dot"></span>L'IA analyse les statistiques…</div>`);
  try {
    const r = await api("/api/agent", { method: "POST", body: JSON.stringify(payload) });
    S.aiCache[key] = r.text;
    if (el.isConnected) el.innerHTML = aiBox(md(r.text));
  } catch (e) { if (el.isConnected) el.innerHTML = `<div class="errbox">${esc(e.message)}</div>`; }
}
/* ---------- Qui mettre buteur ---------- */
function vButeurs() {
  const d = S.scorers[S.scWhen];
  const t = S.top[S.league];
  const lvl = { solide: "safe", moyen: "medium", faible: "fun" };
  return `<div class="head"><div><span class="eyebrow">Analyse buteurs</span><h1>Qui mettre buteur</h1><p class="lede">Pour chaque match à venir, les joueurs les plus susceptibles de marquer, avec les chiffres qui justifient le choix : buts et tirs par 90 minutes, temps de jeu, attaque de son équipe et défense adverse au même lieu.</p></div>
  <div class="seg" role="group" aria-label="Jour">${[["today", "Aujourd'hui"], ["tomorrow", "Demain"]].map(([k, l]) => `<button data-scwhen="${k}" aria-pressed="${S.scWhen === k}">${l}</button>`).join("")}</div></div>
  <div class="notice"><div><b>Estimation de notre modèle, pas une certitude.</b> La fiabilité dépend du nombre de matchs analysés pour le joueur : <span class="pill safe">solide</span> 6 matchs et plus, <span class="pill medium">moyen</span> 3 à 5, <span class="pill fun">faible</span> moins de 3.</div></div>
  ${errBox("sc" + S.scWhen)}
  ${!d ? skel(3) : !d.matches.length ? empty(`Pas de match à venir ${S.scWhen === "today" ? "aujourd'hui" : "demain"} dans les championnats suivis.`) : `<div class="grid2">${d.matches.map((m) => { const f = m.fixture; return `<section class="card"><div class="mcard-top"><div class="t">${logo(f.home)}<span>${esc(f.home.name)}</span></div><div class="sc" style="font-size:1rem">${fmtTime(f.date)}<small>${esc(f.leagueName)}</small></div><div class="t a"><span>${esc(f.away.name)}</span>${logo(f.away)}</div></div>
    <div id="ai-sc-${f.id}"><button class="btn ghost" data-aimatch="${f.id}" data-aitarget="ai-sc-${f.id}" type="button">${I.spark}Analyse IA du match</button></div>
    ${m.picks.length ? m.picks.slice(0, 5).map((p) => `<div class="pick"><div class="pick-head">${avatar(p, "head")}<div style="min-width:0"><div style="font-weight:800">${esc(p.name)}</div><div class="muted" style="font-size:.76rem">${esc(p.team.name)} · ${esc(POS[p.pos] || "")}</div></div><div class="pick-prob"><b>${p.prob} %</b><span class="pill ${lvl[p.level]}">${p.level}</span></div></div><ul>${p.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul></div>`).join("") : `<p class="muted">${esc(m.note || "Pas assez de données sur les joueurs de ce match pour l'instant.")}</p>`}</section>`; }).join("")}</div>`}
  <div class="head" style="margin-top:12px"><div><span class="eyebrow">Saison</span><h2 style="font-size:1.8rem">Meilleurs buteurs</h2></div></div>
  ${leagueChips()}${errBox("top" + S.league)}
  ${!t ? skel(2) : t.season?.length ? `<section class="card flush"><div class="tablewrap"><table><thead><tr><th>#</th><th>Joueur</th><th>Club</th><th class="num">Buts</th><th class="num">Passes</th><th class="num">Péno</th><th class="num">Matchs</th><th class="num">Buts / match</th></tr></thead><tbody>${t.season.map((x, i) => `<tr><td class="rank">${i + 1}</td><td><span class="who">${avatar(x)}<span><b>${esc(x.name)}</b> <span class="dim">${esc(x.nationality)}</span></span></span></td><td class="team">${logo(x.team)}${esc(x.team.name)}</td><td class="num"><b style="color:var(--gold)">${x.goals}</b></td><td class="num">${x.assists ?? "–"}</td><td class="num">${x.penalties ?? "–"}</td><td class="num">${x.played ?? "–"}</td><td class="num">${x.played ? (x.goals / x.played).toFixed(2) : "–"}</td></tr>`).join("")}</tbody></table></div></section>`
    : `<section class="card"><div class="card-head"><h3>Buteurs ${S.status?.sync?.limited ? "depuis le " + sinceFr(S.status.sync.since) : ""}</h3></div>${t.scorers?.length ? t.scorers.map((p, i) => `<div class="leader" data-player="${p.team.id}~${p.id}"><span class="dim mono">${i + 1}</span>${avatar(p)}<div style="min-width:0"><div style="font-weight:700">${esc(p.name)}</div><div class="sub">${esc(p.team.name)} · ${p.matches} m · ${p.assists} p</div></div><span class="val">${p.value}</span></div>`).join("") : `<p class="muted">Données en cours de construction.</p>`}<p class="dim" style="font-size:.78rem">Le classement officiel des buteurs de toute la saison n'est pas inclus dans les sources gratuites : ce tableau est calculé à partir des matchs analysés par le site.</p></section>`}`;
}

/* ---------- Joueurs ---------- */
function vJoueurs() {
  const t = S.top[S.league];
  const block = (title, list, unit, fmt = (v) => v) => `<section class="card"><div class="card-head"><h2>${title}</h2></div>${list?.length ? list.map((p, i) => `<div class="leader" data-player="${p.team.id}~${p.id}"><span class="dim mono">${i + 1}</span>${avatar(p)}<div style="min-width:0"><div style="font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(p.name)}</div><div class="sub">${p.team.logo && S.me.showMedia ? `<img src="${esc(p.team.logo)}" alt="">` : ""}${esc(p.team.name)} · ${p.matches} m</div></div><span class="val">${fmt(p.value)}${unit}</span></div>`).join("") : `<p class="muted">Données en cours de construction.</p>`}</section>`;
  return `<div class="head"><div><span class="eyebrow">Football</span><h1>Joueurs</h1><p class="lede">Meilleurs buteurs, passeurs et joueurs les mieux notés du championnat. Clique sur un joueur pour son analyse domicile / extérieur.</p></div></div>
  ${leagueChips()}${syncNotice()}${errBox("top" + S.league)}
  ${!t ? skel(4) : `<div class="grid2">${block("Buteurs", t.scorers, "")}${block("Passeurs", t.assists, "")}${block("Buts + passes", t.contributions, "")}${block("Meilleures notes", t.rating, "", (v) => Number(v).toFixed(2))}</div>`}`;
}
async function openPlayer(teamId, playerId) {
  openModal(skel(3));
  try {
    S.squads ||= {};
    if (!S.squads[teamId]) S.squads[teamId] = await api(`/api/football?r=squad&id=${teamId}`);
    const t = S.squads[teamId];
    const p = t.squad.find((x) => String(x.id) === String(playerId));
    if (!p) return openModal(empty("Joueur introuvable dans les matchs enregistrés."));
    const a = p.all, h = p.home, w = p.away;
    openModal(`<div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">${avatar(p, "lg")}<div><span class="eyebrow">${esc(POS[p.pos] || "")} · ${esc(t.team.name)}</span><h2 style="font-size:2rem">${esc(p.name)}</h2><div class="hero-meta">${rt(a.rating)}<span>${a.matches} matchs · ${a.starts} titularisations · ${a.minutes} min</span></div></div></div>
    <div class="kpis">${kpi(a.goals, "buts", true)}${kpi(a.assists, "passes déc.")}${kpi(a.per90, "B+P / 90 min")}${kpi(a.shots ? `${a.shotsOn}/${a.shots}` : "–", "tirs cadrés")}${kpi(a.keyPasses, "passes clés")}${kpi(a.duelsPct + " %", "duels gagnés")}${kpi(a.winPct + " %", "victoires quand il joue")}${kpi(a.yellow + " / " + a.red, "cartons J / R")}</div>
    <div><h3 style="margin-bottom:12px">Domicile vs extérieur</h3>${vsRows([["Matchs", h.matches, w.matches], ["Buts", h.goals, w.goals], ["Passes déc.", h.assists, w.assists], ["Note moyenne", h.rating, w.rating], ["Victoires de l'équipe", h.winPct, w.winPct, "%"], ["Tirs", h.shots, w.shots]], "Domicile", "Extérieur")}</div>
    <div><h3 style="margin-bottom:8px">Forme récente (notes)</h3>${spark(p.last.slice().reverse().map((l) => l.rating))}
    <div class="tablewrap"><table><thead><tr><th>Date</th><th>Adversaire</th><th class="num">Min</th><th class="num">B</th><th class="num">P</th><th class="num">Note</th></tr></thead><tbody>${p.last.map((l) => `<tr><td class="mono">${fmtDay(l.date)}</td><td>${l.home ? "vs" : "à"} ${esc(l.opp)} ${form(l.res)}</td><td class="num">${l.min}</td><td class="num">${l.g}</td><td class="num">${l.a}</td><td class="num">${l.rating ?? "–"}</td></tr>`).join("")}</tbody></table></div></div>`);
  } catch (e) { openModal(`<div class="errbox">${esc(e.message)}</div>`); }
}

/* ---------- Détail d'un match ---------- */
async function openMatch(id) {
  const local = [...(S.live?.fixtures || []), ...(S.day?.matches || [])].find((f) => String(f.id) === String(id));
  if (local) openModal(matchHtml(local, null, true));
  else openModal(skel(3));
  try {
    const r = await api(`/api/football?r=match&id=${id}`);
    S.sheet = { id, live: !!r.live, refresh: r.refresh }; lastSheet = Date.now();
    openModal(matchHtml(r.fixture, r.details));
  } catch (e) {
    if (!local) openModal(`<div class="errbox">${esc(e.message)}</div>`);
  }
}
async function refreshSheet() {
  try { const r = await api(`/api/football?r=match&id=${S.sheet.id}`); S.sheet.live = !!r.live; if (!$("#modal").hidden) $("#modal-body").innerHTML = matchHtml(r.fixture, r.details); } catch {}
}
function lineupsHtml(f, d) {
  if (!d?.lineups?.length) return "";
  const side = (l, t) => `<div><h4 style="margin-bottom:6px">${esc(t.name)} <span class="dim mono">${esc(l.formation)}</span></h4><ol class="xi">${l.xi.map((p) => `<li><span class="mono dim">${p.num ?? ""}</span> ${esc(p.n)}</li>`).join("")}</ol>${l.coach ? `<div class="dim" style="font-size:.76rem;margin-top:6px">Entraîneur : ${esc(l.coach)}</div>` : ""}</div>`;
  const h = d.lineups.find((l) => l.team === f.home.id), a = d.lineups.find((l) => l.team === f.away.id);
  return h && a ? `<div><h3 style="margin-bottom:10px">Compositions</h3><div class="grid2">${side(h, f.home)}${side(a, f.away)}</div></div>` : "";
}
function matchHtml(f, d, loading) {
  const live = LIVE.has(f.status);
  const st = d?.stats, H = st?.[f.home.id] || {}, A = st?.[f.away.id] || {};
  const goals = d ? (d.events?.length ? d.events.filter((e) => e.type === "Goal" || (e.type === "Card" && e.detail === "Red Card")) : (d.scorers || []).map((s) => ({ ...s, type: "Goal" }))) : [];
  goals.sort((x, y) => (x.min || 0) - (y.min || 0));
  const top = d?.players?.filter((p) => p.rating).sort((a, b) => b.rating - a.rating).slice(0, 6) || [];
  return `<div class="eyebrow" style="text-align:center">${esc(f.leagueName)} · ${fmtLong(f.date)} · ${fmtTime(f.date)}</div>
  <div class="match-hero"><div class="tm">${logo(f.home, "lg")}${esc(f.home.name)}</div><div><div class="big" style="${live ? "color:var(--live)" : ""}">${f.gh ?? "–"} - ${f.ga ?? "–"}</div><div class="muted" style="margin-top:6px">${live ? `<span class="pill live">${f.status === "HT" ? "Mi-temps" : (f.elapsed ?? "") + "'"}</span>` : OVER.has(f.status) ? "Terminé" : "À venir"}${f.hth != null && OVER.has(f.status) ? ` · MT ${f.hth}-${f.hta}` : ""}</div></div><div class="tm">${logo(f.away, "lg")}${esc(f.away.name)}</div></div>
  ${goals.length ? `<div class="timeline">${goals.map((g) => { const home = g.team === f.home.id; const txt = `${g.type === "Card" ? "🟥 " : ""}${esc(g.player)}${g.goals > 1 ? " ×" + g.goals : ""}${g.detail === "Penalty" ? " (pén.)" : g.detail === "Own Goal" ? " (csc)" : ""}`; return `<div class="tl"><div class="h">${home ? txt : ""}</div><div class="m">${g.min ? g.min + "'" : "⚽"}</div><div class="a">${home ? "" : txt}</div></div>`; }).join("")}</div>` : ""}
  ${st ? vsRows(STAT_FR.map(([k, l, u]) => [l, H[k], A[k], u]), f.home.name, f.away.name) : loading ? "" : OVER.has(f.status) ? `<p class="muted" style="text-align:center">Statistiques détaillées pas encore disponibles pour ce match.</p>` : ""}
  ${f.liveOdds ? `<div class="card" style="padding:12px"><div class="row" style="justify-content:space-between;margin-bottom:8px"><b>Cotes en direct</b><span class="pill live">live</span></div>${oddsMini({ ...f, odds: null })}<p class="dim" style="font-size:.74rem;margin-top:6px">Cotes indicatives, elles bougent à chaque action : vérifie chez ton bookmaker.</p></div>` : ""}
  ${lineupsHtml(f, d)}
  ${top.length ? `<div><h3 style="margin-bottom:10px">Meilleurs joueurs</h3><div class="players">${top.map((p) => `<button class="pcard" data-player="${p.team}~${p.id}" type="button">${avatar(p)}<div style="min-width:0"><div class="pn">${esc(p.name)}</div><div class="ps">${p.g ? p.g + " b " : ""}${p.a ? p.a + " p " : ""}${p.min} min</div></div>${rt(p.rating)}</button>`).join("")}</div></div>` : ""}
  ${String(f.id).startsWith("fd") ? "" : `<div id="ai-match"><button class="btn" data-aimatch="${f.id}" type="button">${I.spark}Analyse IA du match</button></div>`}
  ${f.venue ? `<p class="dim" style="text-align:center;font-size:.8rem">${esc(f.venue)}${f.referee ? " · Arbitre : " + esc(f.referee) : ""}</p>` : ""}`;
}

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
  return `<div class="head"><div><span class="eyebrow">Tennis ${S.tour.toUpperCase()}</span><h1>Tennis</h1><p class="lede">Touche un match pour son analyse complète.</p></div>
  <div class="seg" role="group" aria-label="Circuit">${["atp", "wta"].map((t) => `<button data-tour="${t}" aria-pressed="${S.tour === t}">${t.toUpperCase()}</button>`).join("")}</div></div>
  <div class="subtabs" role="group" aria-label="Sections tennis">${tabs.map(([k, l, n]) => `<button type="button" data-ttab="${k}" aria-pressed="${tab === k}">${l}${n ? `<span class="n">${n}</span>` : ""}</button>`).join("")}</div>
  ${errBox("tn" + S.tour)}
  ${d?.manual ? `<div class="notice"><div><b>Fiches saisies par les admins.</b> La source automatique ne répond pas pour l'instant.</div></div>` : ""}
  ${d && !d.manual && !d.matchesTier ? `<div class="notice"><div><b>Classement officiel uniquement pour l'instant.</b> Les matchs du jour, les résultats de la saison, les duels et les values tennis s'activent automatiquement avec l'abonnement BALLDONTLIE qui inclut les matchs : il suffit de mettre la nouvelle clé dans Netlify.</div></div>` : ""}
  ${d?.engine && !d.goat ? `<div class="notice"><div><b>Stats au service et au retour non disponibles avec la formule actuelle.</b> Elles s'activent avec la formule GOAT de BALLDONTLIE. En attendant, les probabilités reposent sur le classement Elo.</div></div>` : ""}
  ${d?.matchesTier && !d.seasonComplete ? `<div class="notice"><div><b>Chargement de la saison 2026 : ${d.matchesCount} matchs récupérés${d.progress ? ` (${Math.round((d.progress.done / d.progress.total) * 100)} %)` : ""}.</b> Le site récupère tout seul la saison complète, les stats s'affinent au fil du chargement.</div></div>` : ""}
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
  <div class="notice"><div><b>Comment lire une value.</b> On compare nos chances (60 % modèle Elo de la saison, 40 % marché) à ce que paie la cote. Une value n'est pas une certitude : elle n'a de sens que répétée sur beaucoup de paris. Cotes relevées ${d.oddsAt ? "à " + new Date(d.oddsAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "toutes les 3 heures"}, à vérifier chez ton bookmaker.</div></div>`;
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
function tennisToday(list) {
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
  ${p.ai?.text ? `<section class="ai-auto"><div class="ai-auto-head">${I.spark}<b>Le portrait de l'IA</b><span class="dim">mis à jour le ${fmtDay(new Date(p.ai.t).toISOString())}</span></div>${aiBox(md(p.ai.text))}</section>` : `<div id="ai-player" class="ai-cta"><div><b>L'analyse de ce joueur par l'IA</b><span class="muted">Son style, ses forces et faiblesses, ses surfaces, sa forme et les adversaires qui le gênent.</span></div><button class="btn" data-aiplayer="${esc(p.id)}" type="button">${I.spark}Analyser ${esc(p.name.split(" ").slice(-1)[0])}</button></div>`}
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
function h2hHtml(h) {
  const a = h.a, b = h.b, sf = h.surface || "Hard";
  const wa = h.meetings.filter((m) => m.winner === a.id).length, wb = h.meetings.length - wa;
  const sp = (p, k) => p.surf?.[k]?.pct ?? null;
  const hasNew = a.idx && Object.keys(a.idx).length && b.idx && Object.keys(b.idx).length;
  const surfIdx = (p) => p.idx?.[sf] ?? null;
  return `<div class="duel-hero"><div class="dp">${avatar(a, "lg")}<a class="plink" href="#tennis-${S.tour}~${esc(a.id)}"><b>${esc(a.name)}</b></a><span class="muted mono">${a.rank ? "n° " + a.rank : "non classé top 150"}${a.elo ? " · Elo " + a.elo : ""}</span>${styTag(a.style?.label)}</div>
  <div class="dmid">${h.prob != null ? `<div class="big mono">${h.prob}<small>%</small> <span class="dim">–</span> ${100 - h.prob}<small>%</small></div><div class="muted" style="font-size:.78rem">chances de victoire sur ${(SURF_FR[sf] || sf).toLowerCase()} ${h.model ? "(Elo + modèle point par point)" : "(modèle Elo)"}</div><div class="pbar" style="margin-top:8px"><i style="width:${h.prob}%"></i></div>` : ""}<div class="muted" style="font-size:.8rem;margin-top:8px">Face-à-face ${h.career ? `en carrière : <b style="color:var(--ink)">${h.career.a} - ${h.career.b}</b> · saison` : "2026"} : <b style="color:var(--ink)">${wa} - ${wb}</b></div></div>
  <div class="dp">${avatar(b, "lg")}<a class="plink" href="#tennis-${S.tour}~${esc(b.id)}"><b>${esc(b.name)}</b></a><span class="muted mono">${b.rank ? "n° " + b.rank : "non classé top 150"}${b.elo ? " · Elo " + b.elo : ""}</span>${styTag(b.style?.label)}</div></div>
  ${h.ai?.text ? `<section class="ai-auto"><div class="ai-auto-head">${I.spark}<b>L'analyse de l'IA</b><span class="dim">rédigée à ${fmtTime(new Date(h.ai.t).toISOString())}, à partir de nos statistiques</span></div>${aiBox(md(h.ai.text))}</section>` : `<div id="ai-tennis" class="ai-cta"><div><b>L'analyse de ce match par l'IA</b><span class="muted">Les matchs du jour sont analysés automatiquement. Pour ce duel, l'analyse se fait à la demande.</span></div><button class="btn" data-aitennis="1" type="button">${I.spark}Analyser ce match</button></div>`}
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
const FAM = { foot: "Foot", buteur: "Buteur", tennis: "Tennis", aces: "Aces" };
const pct = (x) => String(x).replace(".", ",") + " %";
const oddTxt = (o, known) => known ? "@" + Number(o).toFixed(2) : "cote mini " + Number(o).toFixed(2);
function propRow(p) {
  if (!p.legs) return "";
  const mark = (st) => st === "won" ? ' <span class="st-won">✅</span>' : st === "lost" ? ' <span class="st-lost">✖️</span>' : st === "void" ? ' <span class="dim">(annulé)</span>' : "";
  const sport = [...new Set(p.legs.map((l) => l.sport))].map((x) => x === "Tennis" ? "#Tennis 🎾" : "#Foot ⚽").join(" ");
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
  <div class="ptip-foot"><span class="dim">${p.prob} % de chances${p.ladder ? " (1er palier)" : ""} · ${p.confiance === "chiffres" ? "publié sur les chiffres" : p.confiance === "prudence" ? "avis partagé, petite mise" : "vérifié par l'analyse complète"}${p.ev >= 1.02 ? ` · <span class="pill safe">Value +${Math.round((p.ev - 1) * 100)} %</span>` : ""}</span><button class="btn ghost copybet" type="button" data-copy="${esc(copy)}">Copier</button></div>
  <details class="pmore"><summary>Analyse complète</summary><div class="tip-an">${md(p.analysis || "")}</div></details></article>`;
}
function vProposes() {
  const d = S.prop, s = d?.summary;
  const today = d?.today?.list || [], yest = d?.yesterday?.list || [];
  return `<div class="head"><div><span class="eyebrow">Pronostics</span><h1>Nos paris proposés</h1><p class="lede"><b>Un pari par match</b> : pour chaque rencontre du jour, le meilleur pari parmi tous les marchés (vainqueur, sets, jeux, handicaps, tie-break, aces, buts, buteurs).</p></div></div>
  <details class="ai-details method"><summary><b>Comment on choisit nos paris</b></summary>
  <ul style="margin:.6rem 0 .2rem;padding-left:1.1rem;line-height:1.55">
    <li><b>Foot :</b> buts marqués et encaissés à domicile et à l'extérieur, qualité des occasions (xG), absents et compos officielles. Pour les buteurs : buts et tirs cadrés par match, temps de jeu, défense adverse.</li>
    <li><b>Tennis :</b> niveau de chaque joueur par surface, service et retour face à cet adversaire précis, fatigue dans le tournoi, style de jeu et bilan face à ce style, moyenne d'aces.</li>
    <li><b>Les cotes :</b> chaque pari a une vraie cote chez un bookmaker français agréé (la meilleure qu'on trouve). On la compare à nos chances et au <b>consensus de dizaines de bookmakers</b> (marge retirée, Pinnacle en référence) : on ne publie que si la cote est supérieure à notre estimation. <span class="pill safe">Value</span> = la cote dépasse notre estimation d'au moins 2 %.</li>
    <li><b>Un pari par match :</b> on passe en revue tous les marchés de la rencontre et on garde le mieux payé par rapport à nos chances (55 à 88 % de chances, cote de 1,30 à 2,80). Jamais deux paris sur le même match.</li>
    <li><b>« Cote mini » :</b> quand on n'a pas de cote française pour ce marché, on indique la cote minimale en dessous de laquelle le pari ne correspond plus à notre estimation.</li>
    <li><b>Trêve internationale :</b> pour les matchs de sélections (Ligue des nations…), sans stats de saison, on s'appuie sur le consensus du marché et la meilleure cote française.</li>
    <li><b>Vérification :</b> avant d'être publié, chaque pari est relu par une analyse complète de tous les chiffres. Au moindre doute, il est écarté.</li>
    <li><b>Nos limites :</b> une blessure annoncée le jour même, la motivation ou la météo ne sont pas prises en compte. Aucun pari n'est certain.</li>
  </ul></details>
  ${s?.paris ? `<div class="kpis">${kpi(s.paris, "paris réglés", true)}${kpi(s.reussite + " %", "réussite")}${kpi((s.roi > 0 ? "+" : "") + String(s.roi).replace(".", ",") + " %", "rendement sur les mises indicatives")}${kpi((s.bankroll > 0 ? "+" : "") + String(s.bankroll).replace(".", ",") + " %", "bilan cumulé (en % d'unité)")}${s.cote_moyenne ? kpi(String(s.cote_moyenne).replace(".", ","), "cote moyenne") : ""}${s.forme ? kpi(s.forme.split("").map((x) => (x === "V" ? "✅" : "✖️")).join(""), "10 derniers paris") : ""}</div>` : ""}${errBox("prop")}${pushBox()}
  ${!d ? skel(3) : `<section><h2>Aujourd'hui</h2>${today.length ? `<div class="tips">${today.map(propRow).join("")}</div>` : empty("Pas encore de pari proposé aujourd'hui.", "Un pari n'est publié que s'il passe la vérification complète.")}</section>
  ${yest.length ? `<section style="margin-top:1.5rem"><h2>Hier</h2><div class="tips">${yest.map(propRow).join("")}</div></section>` : ""}`}`;
}
const CAT_RANGE = { safe: [0, 1.7], medium: [1.7, 2.8], fun: [2.8, 1e9] };
const propOdd = (p) => (p.ladder ? Math.max(...p.legs.map((l) => l.odd || l.fair)) : p.odd || p.fair);
const propCat = (p) => Object.entries(CAT_RANGE).find(([, [a, b]]) => propOdd(p) >= a && propOdd(p) < b)?.[0];
function vParis() {
  if (!CAT_RANGE[S.cat]) S.cat = "safe";
  const props = (S.prop?.today?.list || []).filter((p) => p.legs);
  const mine = props.filter((p) => propCat(p) === S.cat);
  const manual = (S.bets || []).filter((b) => b.status === "pending" && b.cat === S.cat && b.author !== "Agent IA");
  const count = (k) => props.filter((p) => propCat(p) === k && p.status === "pending").length;
  const head = `<div class="head"><div><span class="eyebrow">Pronostics</span><h1>Safe · Fun · Ultra fun</h1><p class="lede">Uniquement des paris <b>sûrs sur le papier</b>, vérifiés par l'analyse complète avant publication, rangés selon leur cote. Pas de pari vérifié dans une catégorie = rien ce jour-là dans cette catégorie.</p></div></div>
  <div class="catgrid" role="group" aria-label="Type de pari">${Object.entries(CAT_INFO).map(([k, [l, odds, rule, u]]) => `<button type="button" class="catcard ${k}" data-cat="${k}" aria-pressed="${k === S.cat}"><span class="pill ${k}">${l}</span><b>${odds}</b><span class="muted">${rule}</span><span class="dim">${u}${S.prop ? ` · ${count(k)} en cours` : ""}</span></button>`).join("")}</div>${errBox("prop")}`;
  return head + `${!S.prop ? skel(3) : !mine.length && !manual.length ? empty(`Pas de pari ${LABEL[S.cat]} vérifié aujourd'hui.`, "Les paris arrivent dès qu'un pari passe la vérification complète. On ne publie rien à la légère.") : ""}
  <div class="tips">${mine.map(propRow).join("")}${manual.map(tipCard).join("")}</div>`;
}
function mpRow(p) {
  const st = p.status === "pending" ? "" : `<span class="${STATUS[p.status][1]}">${STATUS[p.status][0]}${p.result ? " · " + esc(p.result) : ""}</span>`;
  return `<div class="mprow"><div style="min-width:0"><div class="dim" style="font-size:.74rem">${esc(p.sport)} · ${esc(p.league || "")} · ${p.sport === "Tennis" ? esc(p.round || "") : p.kickoff ? fmtDay(p.kickoff) + " " + fmtTime(p.kickoff) : ""}</div><b>${esc(p.match)}</b><div>${esc(p.market)}</div></div>
  <div class="mpnums"><span class="odds">${Number(p.odd).toFixed(2)}</span><span class="dim" style="font-size:.76rem">${p.prob} % · cote ${Math.round(100 / p.odd)} %</span>${p.value ? `<span class="pill safe">Value +${String(p.ev).replace(".", ",")} %</span>` : `<span class="pill neutral">Lecture du modèle</span>`}${st}</div>
  <button class="btn ghost copybet" type="button" data-copy="${esc(`${p.match} : ${p.market} @ ${Number(p.odd).toFixed(2)}`)}">Copier</button></div>`;
}
function matchPicksHtml() {
  const d = S.mp;
  if (!d) return skel(3);
  const s = d.summary;
  const today = d.today?.picks || [], yest = d.yesterday?.picks || [];
  return `${s?.all?.paris ? `<div class="kpis">${kpi(s.all.paris, "paris du match réglés", true)}${kpi(s.all.reussite + " %", "réussite")}${kpi((s.all.roi > 0 ? "+" : "") + String(s.all.roi).replace(".", ",") + " %", "rendement (1 unité par pari)")}${s.value?.paris ? kpi((s.value.roi > 0 ? "+" : "") + String(s.value.roi).replace(".", ",") + " %", `rendement des values (${s.value.paris})`) : ""}</div>` : ""}
  <div class="notice"><div><b>Le pari de chaque match.</b> Pour chaque match avec des cotes, l'agent retient le pari où l'écart entre la cote et notre estimation est le plus grand. <span class="pill safe">Value</span> : la cote est plus haute que notre estimation. <span class="pill neutral">Lecture du modèle</span> : pas d'écart net, c'est le scénario le plus cohérent avec les chiffres. Aucun n'est une certitude.</div></div>
  <section class="card"><div class="card-head"><h2>Aujourd'hui</h2><span class="muted" style="font-size:.8rem">${today.length} paris</span></div>${today.length ? today.map(mpRow).join("") : `<p class="muted">Les paris arrivent dès que les cotes des matchs sont publiées.</p>`}</section>
  ${yest.length ? `<section class="card"><div class="card-head"><h2>Hier</h2></div>${yest.map(mpRow).join("")}</section>` : ""}`;
}
function alertRow(a) {
  const isVal = a.kind === "value";
  return `<div class="alert-row ${isVal ? "is-value" : ""}"><div class="dim" style="font-size:.74rem">${new Date(a.t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · ${esc(a.sport)} · ${esc(a.league || "")}${a.minute ? ` · ${a.minute}e min` : ""}${a.kickoff ? ` · coup d'envoi ${fmtTime(a.kickoff)}` : ""}</div><b>${esc(a.match)}</b> <span class="mono">${esc(a.score || "")}</span><div class="pill ${isVal ? "safe" : "live"}" style="margin:6px 0">${esc(a.event)}</div>
  <div class="tablewrap"><table><thead><tr><th>Pari</th><th class="num">Nos chances</th><th class="num">Cote juste</th><th class="num">Cote</th><th class="num">Écart</th></tr></thead><tbody>${a.markets.map((m) => `<tr><td>${esc(m.pari)}</td><td class="num">${m.proba} %</td><td class="num"><b>${m.cote_juste ?? "–"}</b></td><td class="num">${m.cote ?? "–"}</td><td class="num">${m.ev != null ? (m.ev > 0 ? "+" : "") + m.ev + " %" : "–"}</td></tr>`).join("")}</tbody></table></div>${a.bet ? `<p style="margin-top:6px">Pari publié : <b>${esc(a.bet)}</b></p>` : ""}</div>`;
}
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

function vAlertes() {
  markSeen();
  const all = S.alerts || [];
  const list = all.filter((a) => S.alFilter === "all" || (S.alFilter === "value" ? a.kind === "value" : a.kind !== "value"));
  const nV = all.filter((a) => a.kind === "value").length;
  if (!S.push) pushState().then(render);
  return `<div class="head"><div><span class="eyebrow">Aujourd'hui</span><h1>Alertes</h1><p class="lede">Une alerte à chaque value repérée (foot et tennis) et à chaque moment clé en direct : but de l'équipe non favorite, break du joueur non favori. La page se met à jour toute seule.</p></div>
</div>${pushBox()}
  <div class="chips" role="group" aria-label="Type d'alerte"><button class="chip" data-alf="all" aria-pressed="${S.alFilter === "all"}">Toutes <span class="dim">${all.length}</span></button><button class="chip" data-alf="value" aria-pressed="${S.alFilter === "value"}">Values <span class="dim">${nV}</span></button><button class="chip" data-alf="live" aria-pressed="${S.alFilter === "live"}">Direct <span class="dim">${all.length - nV}</span></button></div>
  ${errBox("alerts")}${!S.alerts ? skel(3) : list.length ? `<section class="card">${list.map(alertRow).join("")}</section>` : empty("Aucune alerte pour l'instant aujourd'hui.", "Pas de value nette = pas d'alerte : c'est voulu.")}
  <p class="dim" style="font-size:.76rem">Les notifications s'activent appareil par appareil : téléphone, tablette, ordinateur. Sur iPhone, il faut iOS 16.4 ou plus récent et le site ajouté à l'écran d'accueil.</p>`;
}
function liveHtml(list) {
  const al = (S.alerts || []).filter((a) => a.kind !== "value");
  return `<div class="notice"><div><b>Direct.</b> Quand l'équipe non favorite marque (foot) ou que le joueur non favori fait le break ou gagne le 1er set (tennis), l'agent recalcule les chances avec le score et le temps restant. Foot : si la cote en direct paie nettement plus, un pari est publié et suivi. Tennis : cotes justes en direct à comparer avec ton bookmaker. Les cotes en direct bougent très vite : prudence.</div></div>
  ${list.length ? `<div class="tips">${list.map(tipCard).join("")}</div>` : ""}
  <section class="card"><div class="card-head"><h2>Alertes du jour</h2><span class="muted" style="font-size:.8rem">${al.length} alerte${al.length > 1 ? "s" : ""}</span></div>
  ${al.length ? al.map(alertRow).join("") : `<p class="muted">Aucune alerte en direct pour l'instant aujourd'hui.</p>`}</section>`;
}
const proofUrl = (b) => `/api/proof?id=${b.id}&v=${b.proofAt}`;
function vResultats() {
  const b = S.bilan, last = b?.derniers || [], sim = b?.simulation, met = b?.methode;
  const pc = (x) => (x > 0 ? "+" : "") + String(x).replace(".", ",") + " %";
  const u = (x) => (x > 0 ? "+" : "") + String(x).replace(".", ",") + " u.";
  const row = (x, stake = true) => `<article class="ptip ${x.status}"><div class="ptip-top"><span class="dim">${fmtLong(x.date)}</span><span class="pill ${x.status === "won" ? "safe" : "fun"}">${x.status === "won" ? "Gagné" : "Perdu"}</span></div><div class="ptip-match">${esc(x.match)}</div><ul class="plines"><li>${esc(x.market)} · cote ${Number(x.odd).toFixed(2)}${x.book ? ` (${esc(x.book)})` : ""}${stake && x.stake != null ? ` <b>(${pct(x.stake)})</b>` : ""}</li></ul></article>`;
  const methode = !met ? "" : `<section class="card"><div class="card-head"><h2>Résultats réels de la méthode</h2><span class="muted" style="font-size:.8rem">depuis le ${fmtLong(met.depuis)}</span></div>
  ${met.paris ? `<div class="kpis">${kpi(met.paris, "paris réglés", true)}${kpi(String(met.reussite).replace(".", ",") + " %", "réussite")}${kpi(pc(met.rendement), "rendement (mise fixe)")}${kpi(u(met.unites), "bilan en unités")}</div><div class="tips">${met.derniers.map((x) => row(x, false)).join("")}</div>`
    : `<p class="muted">Les premiers résultats réels de la méthode s'afficheront ici dès qu'un pari sera réglé.</p>`}</section>`;
  // Chiffres principaux : la période de test (simulée) de la nouvelle méthode, toujours présentée comme une simulation.
  const simulation = !sim?.paris ? "" : `<section><p class="eyebrow">Période de test de notre nouvelle méthode</p>
  <p class="muted" style="margin:.2rem 0 .8rem">Simulation sur nos paris du ${fmtLong(sim.du)} au ${fmtLong(sim.au)} : méthode appliquée après coup aux paris que nous avions publiés, ce ne sont pas des paris joués avec cette méthode.</p>
  <div class="kpis">${kpi(sim.paris, "paris (simulation)", true)}${kpi(String(sim.reussite).replace(".", ",") + " %", "réussite")}${kpi(pc(sim.rendement), "rendement (mise fixe)")}${kpi(String(sim.cote_moyenne).replace(".", ","), "cote moyenne")}</div>
  <details><summary>Voir les ${sim.paris} paris de la période de test</summary><div class="tips">${sim.paris_liste.map((x) => row(x, false)).join("")}</div></details></section>`;
  const archives = !b?.paris ? "" : `<details class="card"><summary><b>Archives : tous nos paris réels</b> — ${b.paris} paris, ${b.reussite} % de réussite, ${pc(b.roi)} de rendement</summary>
  <p class="muted" style="font-size:.85rem">Tous les paris réellement proposés depuis le ${fmtLong(b.since)}, avec les méthodes successives et les mises indicatives de l'époque. Rien n'est retiré.</p><div class="kpis">${kpi(b.paris, "paris réglés", true)}${kpi(b.reussite + " %", "réussite")}${kpi(pc(b.roi), "rendement sur les mises indicatives")}${kpi(pc(b.bankroll), "bilan cumulé (en % d'unité)")}</div>
  <h3>Derniers paris réglés</h3><div class="tips">${last.map((x) => row(x)).join("")}</div></details>`;
  return `<div class="head"><div><span class="eyebrow">Transparence</span><h1>Nos résultats</h1><p class="lede">La période de test de notre nouvelle méthode, ses résultats réels depuis sa mise en service, et les archives de tous nos paris réels, gagnés comme perdus. Rien n'est retiré.</p></div></div>
  ${errBox("bilan")}
  ${!b ? skel(3) : !b.paris && !sim?.paris ? empty("Aucun pari réglé pour l'instant.", "Les paris proposés apparaissent ici dès que leur match est terminé.") : `${simulation}${methode}${archives}`}
  <p class="dim" style="font-size:.8rem">Les résultats de la période de test sont simulés : la méthode a été choisie le 30/11/2026 en testant des centaines de réglages sur ces mêmes paris, ce qui rend le calcul plus flatteur que la réalité. Avant le ${met ? fmtLong(met.depuis) : "changement de méthode"}, quand la cote d'un bookmaker n'était pas connue, le rendement était calculé avec la cote minimum indiquée sur le pari. Les résultats passés, réels ou simulés, ne préjugent pas des résultats futurs. Aucun pari ne garantit un gain. Jouer comporte des risques : endettement, isolement, dépendance. Pour être aidé, appelez le 09 74 75 13 13 (appel non surtaxé).</p>`;
}

function valuesTrackHtml(v) {
  const a = v.all, sgn = (x) => (x > 0 ? "+" : "") + String(x).replace(".", ",");
  const verdict = a.paris < 80 ? `Encore trop peu de values pour conclure (${a.paris} sur 80 minimum). Le garde-fou s'active à partir de 80.`
    : a.ecart_sigma <= -2 ? "Les values gagnent nettement moins que prévu : le site a réduit tout seul le poids du modèle face au marché."
    : a.ecart_sigma >= 2 ? "Les values gagnent nettement plus que prévu : le modèle garde son poids." : "Réussite réelle conforme à nos probabilités.";
  const rows = Object.entries(v.marches || {}).sort((x, y) => y[1].paris - x[1].paris);
  return `<section class="card"><div class="card-head"><h2>Bilan des values</h2><span class="muted" style="font-size:.8rem">Chaque value repérée, réglée automatiquement · 1 unité par value</span></div>
  <div class="kpis">${kpi(a.paris, "values réglées", true)}${kpi(a.gagnes + " / " + a.paris, "gagnées")}${kpi(a.reussite + " %", `réussite (attendue ${a.attendue} %)`)}${kpi(sgn(a.roi) + " %", `rendement (${sgn(a.unites)} u.)`)}</div>
  <p class="muted" style="font-size:.85rem">${verdict}</p>
  ${rows.length ? `<div class="tablewrap"><table><thead><tr><th>Type de pari</th><th class="num">Values</th><th class="num">Réussite</th><th class="num">Attendue</th><th class="num">Rendement</th></tr></thead><tbody>${rows.map(([k, g]) => `<tr><td>${esc(k)}</td><td class="num">${g.paris}</td><td class="num">${g.reussite} %</td><td class="num">${g.attendue} %</td><td class="num ${g.roi >= 0 ? "pos" : "neg"}">${sgn(g.roi)} %</td></tr>`).join("")}</tbody></table></div>` : ""}
  ${v.derniers?.length ? `<details class="ai-details"><summary>Dernières values réglées</summary><div class="tablewrap"><table><thead><tr><th>Match</th><th>Pari</th><th class="num">Cote</th><th class="num">Chances</th><th class="num">Score</th><th></th></tr></thead><tbody>${v.derniers.map((x) => `<tr><td>${esc(x.match)}</td><td>${esc(x.market)}</td><td class="num">${Number(x.odd).toFixed(2)}</td><td class="num">${x.prob} %</td><td class="num mono">${esc(x.result)}</td><td><span class="pill ${x.status === "won" ? "safe" : "fun"}">${x.status === "won" ? "Gagnée" : "Perdue"}</span></td></tr>`).join("")}</tbody></table></div></details>` : ""}</section>`;
}
function calibHtml(c) {
  if (!c.matches) return `<section class="card"><h2>Fiabilité du modèle</h2><p class="muted">Le suivi démarre : chaque prévision d'avant-match est enregistrée puis comparée au résultat. Les premiers chiffres apparaissent après quelques journées.</p></section>`;
  return `<section class="card"><div class="card-head"><h2>Fiabilité du modèle</h2><span class="muted" style="font-size:.8rem">${c.matches} matchs suivis · ${c.events} prévisions</span></div>
  <p class="muted" style="font-size:.85rem">Quand le modèle annonce une probabilité, est-ce que ça passe aussi souvent ? Plus les deux colonnes sont proches, plus le modèle est fiable.</p>
  <div class="tablewrap"><table><thead><tr><th>Probabilité annoncée</th><th class="num">Prévisions</th><th class="num">Annoncé</th><th class="num">Réalisé</th></tr></thead><tbody>${c.buckets.map((b) => `<tr><td>${esc(b.range)}</td><td class="num">${b.n}</td><td class="num">${b.predicted} %</td><td class="num"><b>${b.observed} %</b></td></tr>`).join("")}</tbody></table></div>
  ${c.brierMarket != null ? `<p class="dim" style="font-size:.8rem">Précision (score de Brier, plus bas = mieux) sur ${c.comparable} prévisions comparables : modèle ${c.brierModelVsMarket} · marché des cotes ${c.brierMarket}. Poids actuel du modèle dans les paris de l'agent : ${Math.round(c.weight * 100)} % (le reste vient du marché), ajusté automatiquement à partir de 300 prévisions.</p>` : ""}</section>`;
}

/* ---------- Captures : affichage et masquage des montants avant envoi ---------- */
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
  // Les champs entre crochets sont à compléter dès l'immatriculation de la micro-entreprise (ne rien inventer).
  return `<section class="prose"><span class="eyebrow">Obligatoire</span><h1>Mentions légales</h1>
  <h2>Éditeur</h2><p>[Prénom et nom], entrepreneur individuel (EI, micro-entreprise), nom commercial Jeu Décisif · adresse : [adresse], Caen · SIRET [numéro SIRET] · TVA non applicable, article 293 B du CGI · contact : <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a></p>
  <h2>Directeur de la publication</h2><p>[Prénom et nom], entrepreneur individuel</p>
  <h2>Hébergeur</h2><p>Netlify, Inc. · 101 2nd Street, San Francisco, CA 94105, États-Unis · www.netlify.com</p>
  <h2>Nature du service</h2><p>Ce site publie des statistiques et des analyses sportives. Il ne prend aucun pari, n'est pas un opérateur de jeux et n'est lié à aucun bookmaker (aucune affiliation, aucune rémunération sur les mises). Les analyses sont des opinions fondées sur des statistiques : elles n'augmentent pas les chances de gagner et ne garantissent aucun gain. Service réservé aux personnes majeures.</p>
  <h2>Sources des données</h2><p>Football : API-Football et football-data.org (Football data provided by the Football-Data.org API). Tennis : BALLDONTLIE et ESPN. Cotes : API-Football, The Odds API et OddsPapi. Analyses rédigées par une IA (Claude, Anthropic) à partir de ces données.</p>
  <h2>Données personnelles et cookies</h2>
  <p>Responsable du traitement : [Prénom et nom] EI, Jeu Décisif (contact ci-dessus).</p>
  <ul><li><b>Visiteurs :</b> aucun outil de mesure d'audience ni de publicité. Les polices sont hébergées sur le site (aucun appel à Google).</li>
  <li><b>Membres :</b> le code d'accès, la date et le nombre de connexions, et un identifiant d'appareil (un code ne fonctionne que sur un appareil à la fois). Un cookie de session strictement nécessaire est déposé à la connexion ; il s'efface à la fermeture du navigateur et au plus tard après 12 heures. Un second cookie, envoyé seulement à la connexion, reconnaît ton appareil pendant un an pour qu'un retour sur le même téléphone ne compte pas comme un partage.</li>
  <li><b>Sécurité :</b> l'adresse IP est conservée 15 minutes en cas d'erreurs de code répétées, pour bloquer les essais en rafale.</li>
  <li><b>Notifications :</b> si tu les actives, l'adresse technique de ton navigateur est gardée jusqu'à la désactivation ou la fin de ton accès.</li>
  <li><b>Paiement :</b> traité par Stripe (Stripe Payments Europe, Ltd., Irlande), qui ne transmet jamais tes coordonnées bancaires au site. Le site garde seulement l'adresse e-mail du paiement et les références Stripe de ton abonnement, pour activer, prolonger ou arrêter ton code.</li></ul>
  <p>Durée de conservation des données des membres : [durée, par exemple 3 ans après la fin de l'accès]. Tu peux demander l'accès, la rectification ou la suppression de tes données à l'adresse de contact, et saisir la CNIL (www.cnil.fr).</p>
  <h2 id="cgv">Conditions générales de vente de l'abonnement</h2>
  <p><b>[Texte définitif à faire valider par un avocat avant la première vente.]</b></p>
  <ul><li><b>Vendeur :</b> [Prénom et nom] EI, nom commercial Jeu Décisif (coordonnées ci-dessus).</li>
  <li><b>Service :</b> abonnement à un contenu numérique d'analyse sportive : accès personnel à l'espace membres (paris proposés, analyses, notifications). Un code = une personne et un appareil à la fois. Le service ne prend aucun pari et ne promet aucun gain.</li>
  ${subMode() ? `<li><b>Prix et durée :</b> ${S.me?.price ? esc(S.me.price) : "[prix] €"} TTC par mois, payé par carte via Stripe à la souscription puis chaque mois à la même date. L'abonnement est sans engagement et se renouvelle chaque mois jusqu'à sa résiliation. TVA non applicable, article 293 B du CGI.</li>
  <li><b>Résiliation :</b> à tout moment, en ligne, en quelques clics, depuis le lien « Gérer ou résilier mon abonnement » (sur la page Accès membres et dans l'e-mail de reçu Stripe), ou en écrivant à l'adresse de contact. L'accès reste ouvert jusqu'à la fin du mois déjà payé ; aucun nouveau prélèvement n'a lieu ensuite. Le mois commencé n'est pas remboursé.</li>`
  : `<li><b>Prix et durée :</b> ${S.me?.price ? esc(S.me.price) : "[prix] €"} TTC pour 30 jours d'accès, payé une fois par carte via Stripe. Aucun renouvellement automatique. TVA non applicable, article 293 B du CGI.</li>`}
  <li><b>Accès immédiat et rétractation :</b> le code d'accès est remis dès le paiement. Avant de payer, tu demandes expressément l'accès immédiat et tu reconnais perdre ton droit de rétractation de 14 jours (article L221-28 13° du Code de la consommation). Une confirmation t'est envoyée par e-mail avec le reçu.</li>
  <li><b>Aucune garantie de résultat :</b> les analyses sont des opinions ; elles n'augmentent pas les chances de gagner. Les pertes liées aux paris restent à la charge du parieur.</li>
  <li><b>Partage interdit :</b> le contenu est filigrané avec ton code. Un code partagé ou revendu est coupé sans remboursement.</li>
  <li><b>Remboursement :</b> si le service est indisponible plus de 3 jours d'affilée par notre faute, le mois en cours est remboursé sur simple demande. [Proposition à confirmer.]</li>
  <li><b>Réservé aux majeurs.</b></li>
  <li><b>Réclamation et médiation :</b> écris d'abord à l'adresse de contact. Si le désaccord persiste, tu peux saisir gratuitement le médiateur de la consommation : [nom du médiateur, adresse et site internet, après adhésion]. À défaut d'accord, les tribunaux compétents.</li></ul></section>`;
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
function vAdmin() {
  const codes = S.codes || [];
  const today = parisToday();
  return `<div class="head"><div><span class="eyebrow">${esc(S.me.code)}</span><h1>Administration</h1></div></div>
  ${comBox()}
  <section class="card"><h2>Publier un pari</h2>
  <form class="grid" id="f-bet">
    <label for="b-date">Date du match<input id="b-date" type="date" value="${today}" required></label>
    <label for="b-sport">Sport<select id="b-sport"><option>Foot</option><option>Tennis</option><option>Multi</option></select></label>
    <label for="b-cat">Niveau<select id="b-cat"><option value="safe">Safe</option><option value="medium">Fun</option><option value="fun">Ultra fun</option></select></label>
    <label for="b-match">Match<input id="b-match" required placeholder="Équipe A – Équipe B"></label>
    <label for="b-bet">Pari<input id="b-bet" required placeholder="Victoire A"></label>
    <label for="b-odds">Cote<input id="b-odds" type="number" step="0.01" min="1.01" required></label>
    <label for="b-units">Mise en unités (privée, sert au ROI)<input id="b-units" type="number" step="0.25" min="0.25" value="1" required></label>
    <label for="b-analysis" class="wide">Analyse<textarea id="b-analysis" placeholder="Forme, stats domicile/extérieur, surface, absences…"></textarea></label>
    <label for="b-proof" class="wide">Capture du ticket (facultatif, tu masqueras les montants à l'étape suivante)<input id="b-proof" type="file" accept="image/*"></label>
    <div><button class="btn" type="submit">Publier</button></div>
  </form><p class="muted" id="msg-bet" aria-live="polite">Le pari apparaît dans Paris du moment tant qu'il est en cours, puis reste dans Résultats.</p></section>
  <section class="card"><h2>Base de statistiques</h2>${S.status ? `<div class="kpis">${kpi(S.status.sync.pct + " %", "construction", true)}${kpi(S.status.sync.matches, "matchs enregistrés")}${kpi(S.status.sync.detailed, "matchs détaillés")}${kpi(`${S.status.quota.remaining}/${S.status.quota.limit}`, "requêtes API restantes aujourd'hui")}</div><p class="muted" style="font-size:.82rem">${S.status.sync.detailsBlocked ? "Le plan gratuit refuse le détail des matchs : les stats sont calculées à partir des scores. " : ""}Dernière synchro : ${S.status.lastSync ? fmtTime(S.status.lastSync.at) + " · " + esc((S.status.lastSync.log || []).join(" · ")) : "jamais"}</p>` : skel(1)}</section>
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
  <form class="grid" id="f-code"><label for="c-role">Type<select id="c-role"><option value="vip">Abonné VIP</option><option value="admin">Admin (associé)</option></select></label><label for="c-label">Abonné (pseudo Telegram) ou nom de l'admin<input id="c-label" placeholder="@pseudo"></label><label for="c-days">Durée (jours, abonnés)<input id="c-days" type="number" min="1" max="366" value="30"></label><div><button class="btn" type="submit">Générer un code</button></div></form>
  <p class="muted" style="font-size:.85rem">Un code admin donne le même accès que toi (paris, codes, agent communication), sans date d'expiration et sur plusieurs appareils. « Révoquer » le coupe immédiatement.</p>
  <p class="muted" id="msg-code" aria-live="polite"></p>
  ${codes.length ? `<div class="tablewrap"><table><thead><tr><th>Code</th><th>Abonné</th><th>Expire</th><th class="num">Connexions</th><th>État</th><th></th></tr></thead><tbody>${codes.map((c) => `<tr><td class="mono">${esc(c.code)}</td><td>${c.role === "admin" ? "<b>Admin</b> · " : ""}${esc(c.label)}${c.source === "stripe" ? ` <span class="pill">${c.sub ? "abonnement Stripe" : "Stripe"}</span>` : ""}</td><td class="mono">${c.expires ? fmtDay(c.expires) : "—"}</td><td class="num">${c.logins || 0}</td><td class="${c.active ? "st-won" : "st-lost"}">${c.revoked ? "Révoqué" : c.active ? "Actif" : "Expiré"}${c.active && c.shared ? ` <span class="pill fun" title="${c.switches} changements d'appareil en 7 jours">partage ?</span>` : ""}</td><td><div class="row-actions"><button class="btn ghost" data-copy="${esc(c.code)}">Copier</button>${c.revoked ? "" : `<button class="btn ghost" data-revoke="${esc(c.code)}">Révoquer</button>`}</div></td></tr>`).join("")}</tbody></table></div>` : ""}</section>`;
}

const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
/* Bouton d'abonnement : lien de paiement Stripe (variable STRIPE_PAYMENT_LINK). Sans lien, l'ancien parcours Telegram reste. */
const subMode = () => S.me?.abonnement !== false;
function payBtn(cls = "go", label = "S'abonner") {
  return S.me?.pay ? `<a class="${cls}" href="${esc(S.me.pay)}" rel="noopener">${label}</a>` : "";
}
function offerBox() {
  const tg = S.me?.telegram, pay = S.me?.pay, sub = subMode();
  return `<div class="lp-offer" id="offre">${S.me?.price ? `<div><span class="price">${esc(S.me.price)}</span> <span class="muted" style="font-weight:600">${pay && sub ? "par mois" : "pour 30 jours"}</span></div>` : ""}
  <ul><li>Les paris proposés du jour, en simple ou en combiné</li><li>L'analyse complète de chaque match ATP : chances, score projeté, styles de jeu</li><li>Une notification à chaque nouveau pari</li><li>${pay && sub ? "Sans engagement : tu résilies en ligne quand tu veux" : "Un seul paiement, aucun renouvellement automatique"}</li></ul>
  <p class="dim" style="font-size:.8rem">Un abonnement à des analyses sportives, pas une garantie : elles n'augmentent pas tes chances de gagner. <a href="#legal">Conditions de vente</a></p>
  ${pay ? `${payBtn()}<small>Paiement sécurisé par Stripe. Ton code d'accès personnel s'affiche juste après le paiement. Réservé aux plus de 18 ans.</small>`
    : tg ? `<a class="go" href="${esc(tg)}" target="_blank" rel="noopener">Obtenir mon code sur Telegram</a><small>Tu reçois un code d'accès personnel, valable 30 jours. Réservé aux plus de 18 ans.</small>` : ""}
  <button type="button" class="${pay || tg ? "linkish" : "btn"}" data-login>J'ai déjà un code : me connecter</button>
  ${S.me?.portal ? `<a class="linkish" href="${esc(S.me.portal)}" rel="noopener" style="text-align:center">Gérer ou résilier mon abonnement</a>` : ""}</div>`;
}
/* Page « Merci » : attend que Stripe confirme le paiement au site (webhook), puis affiche le code. */
async function pollPayment() {
  const p = S.pay;
  if (!p || p.state !== "pending" || p.busy) return;
  p.busy = true;
  try {
    const r = await fetch("/api/paiement?session=" + encodeURIComponent(p.session), { credentials: "same-origin" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { p.state = "error"; p.err = j.error || "Impossible de retrouver le paiement."; }
    else if (j.status === "ok") { p.state = "ok"; p.code = j.code; p.expires = j.expires; p.sub = j.abonnement; }
    else if (++p.tries >= 30) { p.state = "slow"; }
  } catch { if (++p.tries >= 30) p.state = "slow"; }
  p.busy = false;
  if (S.view === "merci") { render(); if (p.state === "pending") setTimeout(pollPayment, 2000); }
}
function vMerci() {
  const p = S.pay;
  if (!p) return `<div class="lp"><section class="lp-sec"><h1>Merci</h1><p>Si tu viens de payer, ouvre le lien de retour envoyé par Stripe, ou écris-nous à <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a> avec l'adresse e-mail du paiement.</p></section></div>`;
  const body = p.state === "ok" ? `<h1>Bienvenue chez les membres</h1>
    <p>Voici ton code d'accès personnel. <b>Garde-le précieusement</b> (capture d'écran ou note) : il te servira à te reconnecter.</p>
    <div class="lp-offer"><div class="mono" style="font-size:1.6rem;font-weight:800;text-align:center;letter-spacing:.04em">${esc(p.code)}</div>
    <button class="btn" type="button" data-paylogin="${esc(p.code)}">Me connecter maintenant</button>
    <button class="btn ghost" type="button" data-copy="${esc(p.code)}">Copier le code</button>
    <small>${p.sub ? "Ton accès se prolonge tout seul chaque mois tant que l'abonnement est actif." : `Accès valable jusqu'au ${fmtDay(p.expires)}.`} Un code = un appareil à la fois.</small>
    ${S.me?.portal ? `<a class="linkish" href="${esc(S.me.portal)}" rel="noopener" style="text-align:center">Gérer ou résilier mon abonnement</a>` : ""}</div>
    <p class="muted" id="paylogin-err" aria-live="polite"></p>`
    : p.state === "error" ? `<h1>Paiement introuvable</h1><p>${esc(p.err)}</p><p>Écris-nous à <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a> avec l'adresse e-mail utilisée pour le paiement : on t'envoie ton code.</p>`
    : p.state === "slow" ? `<h1>Paiement reçu, code en préparation</h1><p>La confirmation de Stripe prend plus de temps que prévu. <button class="linkish" type="button" data-payretry>Réessayer</button></p><p class="muted">Si rien ne change d'ici quelques minutes, écris-nous à <a href="mailto:jeudecisif.contact@gmail.com">jeudecisif.contact@gmail.com</a> avec l'adresse e-mail du paiement.</p>`
    : `<h1>Merci pour ton abonnement</h1><p>On prépare ton code d'accès personnel… (quelques secondes)</p>${skel(1)}`;
  return `<div class="lp"><section class="lp-sec"><span class="eyebrow">Paiement</span>${body}</section></div>`;
}
function vAccueil() {
  const d = S.tennis.atp, list = d?.today || [];
  const pick = [...list.filter((m) => m.live || m.st === "in_progress"), ...list.filter((m) => m.st === "scheduled" && m.day), ...list.filter((m) => m.st === "scheduled" && !m.day), ...list.filter((m) => m.st === "final")].slice(0, 3);
  const sm = S.bilan;
  const tg = S.me?.telegram;
  return `<div class="lp">
  <section class="lp-hero"><span class="eyebrow">Tennis ATP et football</span>
    <h1>Un pari n'est proposé que si la cote dépasse notre estimation.</h1>
    <p>Pour chaque match, on estime les chances de chaque joueur à partir des statistiques et on les compare à la cote. Si la cote est plus haute que notre estimation, on propose le pari. Sinon, rien. Ce sont des opinions : aucune analyse ne rend un pari gagnant à coup sûr.</p>
    <div class="lp-cta">${S.me?.pay ? payBtn("btn") : tg ? `<a class="btn" href="${esc(tg)}" target="_blank" rel="noopener">Recevoir mon code sur Telegram</a>` : `<a class="btn" href="#vip">Voir l'accès membres</a>`}<button type="button" class="linkish" data-login>J'ai déjà un code</button></div>
  </section>
  <div class="lp-sports"><a class="lp-sport t" href="#tennis"><b>Tennis</b><span>Matchs du jour, scores en direct, tournois</span></a><a class="lp-sport f" href="#direct"><b>Football</b><span>Scores en direct et classements</span></a></div>
  <section class="lp-sec"><h2>En ce moment sur le circuit</h2>
    <div class="lp-feed">${!d ? skel(2) : pick.length ? `<div class="tfeed">${tennisRows(pick)}</div>` : empty("Pas de match aujourd'hui dans les tournois suivis.")}
      <div class="lp-lock"><span class="lk">${LOCK} Pari proposé · membres</span><i style="width:86%"></i><i style="width:60%"></i><i style="width:74%"></i>
      <p>Les chances de chaque joueur, le pari proposé, la cote et la mise indicative sont réservés aux membres.</p><a href="#vip">Voir l'accès membres</a></div>
    </div>
    <a class="linkish" href="#tennis" style="color:var(--ink);font-weight:700">Tous les matchs du jour →</a>
  </section>
  <section class="lp-sec"><h2>Nos résultats sont publics. Les perdus aussi.</h2>
    <p>Chaque pari proposé est réglé automatiquement et reste affiché, gagné ou perdu. Tu peux tout vérifier avant de payer.</p>
    ${sm && sm.paris ? `<div class="kpis">${kpi(sm.paris, "paris réglés", true)}${kpi(sm.reussite + " %", "de réussite")}${kpi((sm.roi > 0 ? "+" : "") + String(sm.roi).replace(".", ",") + " %", "rendement sur les mises")}</div>` : `<p class="muted">${sm?.since ? `Nouveau départ des statistiques le ${fmtDay(sm.since)}. ` : ""}Les premiers résultats s'affichent ici dès qu'un pari est réglé.</p>`}
    <a class="linkish" href="#resultats" style="color:var(--ink);font-weight:700">Voir tous les résultats →</a>
  </section>
  <section class="lp-sec"><h2>${S.me?.pay && subMode() ? "Un abonnement mensuel. Sans engagement." : "Un mois d'accès. Un seul paiement."}</h2>${offerBox()}</section></div>`;
}
function vVip() {
  return `<div class="lp"><section class="lp-sec"><span class="eyebrow">Espace membres</span><h1>Réservé aux membres</h1>
  <p>Les paris proposés du jour, leur analyse complète et une notification à chaque nouveau pari sont réservés aux membres. Les scores, les classements et tous nos résultats restent en accès libre.</p>
  ${offerBox()}
  <p class="dim" style="font-size:.85rem">Aucune analyse ne garantit un gain. Réservé aux plus de 18 ans.</p></section></div>`;
}
const VIEWS = { accueil: vAccueil, proposes: vProposes, paris: vProposes, tournois: vTournois, vip: vVip, matchs: vMatchs, buteurs: vButeurs, direct: vDirect, hier: vHier, classements: vClassements, equipes: vEquipes, equipe: vEquipe, joueurs: vJoueurs, tennis: vTennis, resultats: vResultats, risques: vRisques, legal: vLegal, merci: vMerci, admin: vAdmin };

/* ---------- Modale ---------- */
function openModal(html) { $("#modal-body").innerHTML = html; $("#modal").hidden = false; document.body.style.overflow = "hidden"; }
function closeModal() { $("#modal").hidden = true; document.body.style.overflow = ""; S.sheet = null; }
$("#modal").addEventListener("click", (e) => { if (e.target.id === "modal" || e.target.closest("[data-close]")) closeModal(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

/* ---------- Actions ---------- */
const armed = new WeakSet();
const confirmClick = (b) => { if (armed.has(b)) return true; armed.add(b); b.textContent = "Confirmer"; return false; };
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-copy],button,[data-match],[data-team],[data-player],[data-tplayer],[data-proof]");
  if (!el || !S.me) return;
  const d = el.dataset;
  try {
    if (el.id === "login-btn" || el.id === "vip-login" || el.id === "foot-login" || el.dataset.login != null) return showGate("", true);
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
    if (d.aimatch) return aiRun({ mode: "match", id: d.aimatch }, d.aitarget ? "#" + d.aitarget : "#ai-match");
    if (d.aiteam) return aiRun({ mode: "team", id: d.aiteam }, "#ai-team");
    if (d.aiplayer) { const p = S.tPlayer[d.aiplayer]; if (!p) return; return aiRun({ mode: "tplayer", data: { nom: p.name, classement: p.rank, elo: p.elo, elo_par_surface: p.eloS, bilan_2026: `${p.w}-${p.l}`, victoires_pct: p.winPct, surfaces: p.surf, jeux_gagnes_pct: p.games, sets_gagnes_pct: p.sets, tie_breaks: p.tb, sets_decisifs: p.dec, apres_1er_set_perdu: p.comeback, selon_niveau_adverse: p.tiers, indices_0_100: p.idx, forme_10_derniers: p.form, service_retour: p.serve || undefined, style_de_jeu: p.style || undefined, bilan_face_aux_styles: p.vsStyle || undefined, derniers_matchs: (p.recent || []).slice(0, 10).map((m) => `${m.won ? "V" : "D"} ${m.sc} contre ${m.oppName} (${m.t}, ${m.s})`) } }, "#ai-player"); }
    if (d.aitennis) { const h = S.h2h.res; const pick = (p) => ({ nom: p.name, classement: p.rank, points: p.points, elo: p.elo, elo_surface: p.eloS?.[h.surface], bilan: `${p.w}-${p.l}`, victoires_pct: p.winPct, surfaces: p.surf, jeux_gagnes_pct: p.games, sets_gagnes_pct: p.sets, tie_breaks: p.tb, sets_decisifs: p.dec, apres_1er_set_perdu: p.comeback, selon_niveau_adverse: p.tiers, indices_0_100: p.idx, forme_10_derniers: p.form, service: p.serve || undefined, style_de_jeu: p.style || undefined, bilan_face_aux_styles: p.vsStyle || undefined }); return aiRun({ mode: "tennis", data: { surface_du_match: h.surface, meilleur_des_sets: h.bestOf || 3, modele: h.model || null, face_a_face_carriere: h.career || null, probabilite_pct: h.prob != null ? { [h.a.name]: h.prob, [h.b.name]: 100 - h.prob } : null, a: pick(h.a), b: pick(h.b), confrontations_2026: h.meetings.slice(0, 8) } }, "#ai-tennis"); }
    if (d.proof) return openProof(d.proof);
    if (d.addproof) return openProofEditor(d.addproof);
    if (d.player) { const [t, p] = d.player.split("~"); return openPlayer(t, p); }
    if (d.match) return openMatch(d.match);
    if (d.team) { closeModal(); location.hash = "equipe-" + d.team; return; }
    if (d.copy != null) { e.stopPropagation(); try { await navigator.clipboard.writeText(d.copy); el.textContent = "Copié ✓"; } catch { el.textContent = "Copie impossible"; } setTimeout(() => (el.textContent = "Copier le pari"), 2000); return; }
    if (d.ttab) { S.tTab = d.ttab; render(); window.scrollTo({ top: 0 }); return; }
    if (d.tduel) { const [a, b, sf, bo] = d.tduel.split(","); S.h2h.bo = bo || 3; S.tTab = "duel"; if (S.view !== "tennis" || String(S.param || "").includes("~")) { const tour = el.closest("[data-tour-of]")?.dataset.tourOf; if (tour) S.tour = tour; location.hash = "tennis-" + S.tour; } return runDuel(a, b, sf); }
    if (d.tplayer) { location.hash = `tennis-${S.tour}~${d.tplayer}`; return; }
    if (d.league) {
      S.league = Number(d.league); render();
      if (S.view === "classements" && !S.standings[S.league]) loadStandings(S.league);
      if (S.view === "matchs" && !S.year[S.league]) loadYear(S.league);
      if (S.view === "equipes" && !S.teams[S.league]) loadTeams(S.league);
      if ((S.view === "joueurs" || S.view === "buteurs") && !S.top[S.league]) loadTop(S.league);
      return;
    }
    if (d.fl) { S.fl = d.fl === "all" ? "all" : Number(d.fl); return render(); }
    if (d.alf) { S.alFilter = d.alf; return render(); }
    if (d.pushon) { el.disabled = true; el.textContent = "Activation…"; try { await enablePush(); } catch (err) { S.push = "off"; render(); return flash(err.message); } return render(); }
    if (d.pushoff) { await disablePush(); return render(); }
    if (d.stand) { S.standMode = d.stand; return render(); }
    if (d.ymonth) { S.yMonth = d.ymonth; return render(); }
    if (d.scwhen) { S.scWhen = d.scwhen; render(); if (!S.scorers[S.scWhen]) loadScorers(S.scWhen); return; }
    if (d.day) { S.dayDate = shiftDay(S.dayDate, Number(d.day)); render(); return loadDay(); }
    if (d.tour) { S.tour = d.tour; S.h2h.res = null; location.hash = "tennis-" + d.tour; return; }
    if (d.cat) { S.cat = d.cat; return render(); }
    if (d.settle) { await api(`/api/bets?id=${d.settle}`, { method: "PATCH", body: JSON.stringify({ status: d.st }) }); S.bets = null; return loadBets(); }
    if (d.delbet) { if (!confirmClick(el)) return; await api(`/api/bets?id=${d.delbet}`, { method: "DELETE" }); S.bets = null; return loadBets(); }
    if (d.com) { el.disabled = true; el.textContent = "Rédaction…"; try { await api("/api/com", { method: "POST", body: JSON.stringify({ action: "run", kind: d.com }) }); } catch (err) { el.textContent = err.message; return; } S.com = null; return loadCom(); }
    if (d.comcheck) { el.disabled = true; try { await api("/api/com", { method: "POST", body: JSON.stringify({ action: "check" }) }); } catch {} S.com = null; return loadCom(); }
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
      const r = await api("/api/codes", { method: "POST", body: JSON.stringify({ role: v("c-role"), label: v("c-label"), days: v("c-days") }) });
      S.codes = null; await loadCodes(); $("#msg-code").textContent = `Code créé : ${r.code.code}`;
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
