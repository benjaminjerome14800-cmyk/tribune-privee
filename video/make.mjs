/* Vidéo de présentation animée de Jeu Décisif (1080 × 1920, 30 images/s, MP4).
   Un curseur clique dans le VRAI site, affiché dans un téléphone, avec zooms et titres animés.
   Rien n'est inventé : les écrans sont ceux du site au moment du tournage.

   Lancer :  node video/make.mjs            (sortie : video/jeu-decisif-presentation.mp4)
   Options : SITE_URL=https://…  OUT=chemin.mp4  PREVIEW=1 (une image sur 3, pour un essai rapide)
   Besoin de : playwright (Chromium) et ffmpeg. */
import { createRequire } from "node:module";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const DIR = path.dirname(fileURLToPath(import.meta.url));
const SITE = (process.env.SITE_URL || "https://exquisite-granita-1a818d.netlify.app").replace(/\/$/, "");
const OUT = process.env.OUT || path.join(DIR, "jeu-decisif-presentation.mp4");
const STEP = process.env.PREVIEW ? 3 : 1;
const FPS = 30, DT = 1 / FPS;

const inOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
const outCubic = (p) => 1 - Math.pow(1 - p, 3);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1, serviceWorkers: "block", locale: "fr-FR", timezoneId: "Europe/Paris" });
// La scène est servie sur la même origine que le site, et le site accepte d'être affiché dans le téléphone (pour ce tournage seulement).
await ctx.route(SITE + "/__scene.html", (r) => r.fulfill({ contentType: "text/html; charset=utf-8", body: readFileSync(path.join(DIR, "stage.html")) }));
await ctx.route((u) => u.origin === SITE && (u.pathname === "/" || u.pathname === "/index.html"), (r) =>
  r.fulfill({ contentType: "text/html; charset=utf-8", body: execFileSync("curl", ["-sS", "--fail", "--max-time", "30", SITE + "/"]) }));
const page = await ctx.newPage();
await page.goto(SITE + "/__scene.html", { waitUntil: "load" });
await page.evaluate((u) => new Promise((ok) => { const f = document.querySelector("#site"); f.onload = ok; f.src = u; }), SITE + "/#accueil");
await page.waitForTimeout(4000);
await page.evaluate(() => { window.prepSite(); return document.fonts.ready; });

const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS / STEP), "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS), "-movflags", "+faststart", OUT], { stdio: ["pipe", "inherit", "inherit"] });
const done = new Promise((ok, ko) => ff.on("close", (c) => (c ? ko(new Error("ffmpeg " + c)) : ok())));

/* ---- État de la scène et petits outils d'animation ---- */
const s = { t: 0, bg: 0, z: 1, fx: 540, fy: 1000, phoneY: 1750, press: 0, flash: 0, cx: 330, cy: 900, cur: 0, ripples: [], capOn: 0, capLabel: "", capText: "", capAge: 0, intro: 0, outro: -1, scrollY: 0 };
const tweens = {}; let ripples = [], capT0 = 0, introOn = true, outroT0 = -1, n = 0;
const tween = (key, to, d, ease = inOut) => { tweens[key] = { from: s[key], to, t0: s.t, d, ease }; };
async function frame() {
  for (const k in tweens) { const a = tweens[k], p = Math.min(1, (s.t - a.t0) / a.d); s[k] = a.from + (a.to - a.from) * a.ease(p); if (p >= 1) delete tweens[k]; }
  s.ripples = ripples.map((r) => ({ x: r.x, y: r.y, age: s.t - r.t0 })).filter((r) => r.age < 0.6);
  s.capAge = s.t - capT0; s.intro = introOn ? s.t : -1; s.outro = outroT0 < 0 ? -1 : s.t - outroT0;
  if (n++ % STEP === 0) {
    await page.evaluate((st) => window.R(st), s);
    const buf = await page.screenshot({ type: "jpeg", quality: 96 });
    if (!ff.stdin.write(buf)) await new Promise((ok) => ff.stdin.once("drain", ok));
  }
  s.t += DT;
}
const hold = async (d) => { for (let i = 0, k = Math.round(d * FPS); i < k; i++) await frame(); };
const caption = (label, text) => { s.capLabel = label; s.capText = text; capT0 = s.t; };
const scrollTo = async (y, d) => { tween("scrollY", y, d); await hold(d); };

/* Le curseur va sur un élément du site (en faisant défiler si besoin), la caméra zoome dessus. */
async function moveTo(sel, text, d = 0.8) {
  let r = await page.evaluate(([a, b]) => window.rectOf(a, b), [sel, text]);
  if (!r) throw new Error("Élément introuvable : " + sel + " " + (text || ""));
  if (!r.fixed && (r.y < 170 || r.y > 700)) {
    const y = Math.max(0, Math.min(r.max, r.scroll + r.y - 430));
    await scrollTo(y, 0.6);
    r = await page.evaluate(([a, b]) => window.rectOf(a, b), [sel, text]);
  }
  tween("cx", r.x, d); tween("cy", r.y, d); tween("cur", 1, 0.25);
  tween("z", 1.22, d); tween("fx", 189 + r.x * 1.8, d); tween("fy", 316 + r.y * 1.8, d);
  await hold(d + 0.1);
}
/* Clic : le curseur s'enfonce, une onde part, le site reçoit un vrai clic, puis on laisse la page se charger (hors caméra). */
async function click(sel, text, after) {
  tween("press", 1, 0.12, outCubic); await hold(0.12);
  ripples.push({ x: s.cx, y: s.cy, t0: s.t });
  const ok = await page.evaluate(([a, b]) => window.clickEl(a, b), [sel, text]);
  if (!ok) throw new Error("Clic impossible : " + sel);
  await page.waitForTimeout(2600);
  s.scrollY = 0; delete tweens.scrollY;
  await page.evaluate(() => document.querySelector("#site").contentWindow.scrollTo(0, 0));
  if (after) after();
  s.flash = 0.22; tween("flash", 0, 0.3, outCubic);
  tween("press", 0, 0.2, outCubic); tween("z", 1, 0.7); tween("fx", 540, 0.7); tween("fy", 1000, 0.7);
  await hold(0.45);
}

/* ---- Le scénario ---- */
// 1. Ouverture : logo et nom
await hold(2.15);
tween("phoneY", 0, 0.95, outCubic); await hold(0.5); introOn = false;
tween("capOn", 1, 0.2); caption("Jeu Décisif", "Tennis ATP et *football*");
await hold(1.25);

// 2. Tennis : les matchs du jour, les scores en direct
await moveTo("a.lp-sport.t");
await click("a.lp-sport.t", "", () => caption("Tennis", "Les *matchs du jour*"));
await hold(0.5);
await scrollTo(400, 1.3);
caption("Tennis", "Les scores *en direct*");
tween("z", 1.12, 0.8); tween("fy", 1250, 0.8); await hold(1.3);
tween("z", 1, 0.5); tween("fy", 1000, 0.5);

// 3. Le classement ATP
await moveTo(".subtabs button, .subtabs a", "Classement");
await click(".subtabs button, .subtabs a", "Classement", () => caption("Tennis", "Le classement ATP, *surface par surface*"));
await scrollTo(430, 0.9); await hold(0.3); await scrollTo(1050, 1.5);

// 4. Les tournois et leur tableau
await moveTo("a.nav-item", "Tournois");
await click("a.nav-item", "Tournois", () => caption("Tennis", "Tous les *tournois*"));
await hold(0.4);
await moveTo("a.trow-t", "");
await click("a.trow-t", "", () => caption("Tennis", "Le tableau, *tour par tour*"));
await scrollTo(560, 1.9);

// 5. Football : le direct et les classements
await moveTo("a.g-foot", "");
await click("a.g-foot", "", () => { caption("Football", "Le foot *en direct*"); tween("bg", 1, 0.6); });
await scrollTo(260, 1.2); await hold(0.2);
await moveTo("a.nav-item", "Classements");
await click("a.nav-item", "Classements", () => caption("Football", "*12 championnats* suivis"));
await scrollTo(330, 1.6);

// 6. Retour à l'accueil
await moveTo("a.g-values", "Jeu");
await click("a.g-values", "Jeu", () => { caption("Jeu Décisif", "Scores et classements *en accès libre*"); tween("bg", 0, 0.6); });
await hold(1.5);

// 7. Fin : logo, lien en bio, message de prévention
tween("cur", 0, 0.2); tween("capOn", 0, 0.25); tween("phoneY", 1900, 0.7, inOut); outroT0 = s.t;
await hold(3.6);

ff.stdin.end(); await done; await browser.close();
console.log(`Vidéo : ${OUT} · ${(s.t).toFixed(1)} s`);
