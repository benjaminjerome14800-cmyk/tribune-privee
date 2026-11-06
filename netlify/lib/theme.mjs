import zlib from "node:zlib";
import { meta, FINISHED } from "./football.mjs";
import { loadIndex } from "./sync.mjs";

/* Couleurs du site = couleurs du club favori de la Ligue des champions, mises à jour toutes seules chaque jour.
   - Favori : meilleur bilan dans la Ligue des champions de la saison (phase principale, sans les tours préliminaires) (points par match, puis différence de buts par match,
     puis buts marqués), calculé sur les matchs de notre base. Au moins 2 matchs joués.
   - Couleurs : extraites automatiquement du logo du club (couleurs dominantes). Le logo lui-même n'est pas affiché. */

const UCL = 2;
const CV = 2; // version du calcul des couleurs : un changement force le recalcul
const DEFAULT = { primary: "#f4b740", secondary: "#5aa9ff", ink: "#1a1305", team: null };

/** Décodeur PNG minimal (8 bits : RGB, RGBA, palette, gris), suffisant pour les logos. */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("pas un PNG");
  let p = 8, w = 0, h = 0, depth = 0, type = 0, inter = 0, pal = null, trns = null;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), kind = buf.toString("ascii", p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (kind === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; inter = d[12]; }
    else if (kind === "PLTE") pal = d;
    else if (kind === "tRNS") trns = d;
    else if (kind === "IDAT") idat.push(d);
    else if (kind === "IEND") break;
    p += 12 + len;
  }
  if (depth !== 8 || inter) throw new Error("format PNG non pris en charge");
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch, out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride), off = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[off++], line = Buffer.from(raw.subarray(off, off + stride)); off += stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? line[x - ch] : 0, b = prev[x], c = x >= ch ? prev[x - ch] : 0;
      const pr = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? ((pa, pb, pc) => (pa <= pb && pa <= pc ? a : pb <= pc ? b : c))(Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)) : 0;
      line[x] = (line[x] + pr) & 255;
    }
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, s = x * ch;
      if (type === 6) { out[i] = line[s]; out[i + 1] = line[s + 1]; out[i + 2] = line[s + 2]; out[i + 3] = line[s + 3]; }
      else if (type === 2) { out[i] = line[s]; out[i + 1] = line[s + 1]; out[i + 2] = line[s + 2]; out[i + 3] = 255; }
      else if (type === 3) { const k = line[s]; out[i] = pal[k * 3]; out[i + 1] = pal[k * 3 + 1]; out[i + 2] = pal[k * 3 + 2]; out[i + 3] = trns && k < trns.length ? trns[k] : 255; }
      else if (type === 0) { out[i] = out[i + 1] = out[i + 2] = line[s]; out[i + 3] = 255; }
      else { out[i] = out[i + 1] = out[i + 2] = line[s]; out[i + 3] = line[s + 1]; }
    }
    prev = line;
  }
  return { w, h, px: out };
}

const hsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hh * 60, s, l];
};
const toHex = (h, s, l) => {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return "#" + [f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("");
};
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };

/** Couleurs dominantes d'un logo, ajustées pour rester lisibles sur le fond sombre du site. */
export function logoColors(png) {
  const { px } = decodePng(png);
  const bins = new Map();
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 200) continue;
    const [h, s, l] = hsl(px[i], px[i + 1], px[i + 2]);
    if (s < 0.25 || l < 0.12 || l > 0.92) continue; // blanc, noir et gris ignorés
    const k = Math.round(h / 15) % 24;
    const b = bins.get(k) || { n: 0, h: 0, s: 0, l: 0 };
    b.n++; b.h += k === 0 && h > 180 ? h - 360 : h; b.s += s; b.l += l; bins.set(k, b);
  }
  // Les rouges sont à cheval sur 0° et 360°, et les bords lissés créent des teintes intermédiaires (ex. violet entre rouge et bleu) :
  // on classe chaque teinte avec ses voisines, et on écarte les teintes rares.
  const nb = (k) => (bins.get((k + 23) % 24)?.n || 0) + (bins.get((k + 1) % 24)?.n || 0);
  const ranked = [...bins.entries()].map(([k, b]) => ({ k, n: b.n + 0.6 * nb(k), h: (b.h / b.n + 360) % 360, s: b.s / b.n, l: b.l / b.n })).sort((a, b) => b.n - a.n);
  if (!ranked.length) return null;
  const main = ranked[0];
  const far = (x) => Math.min(Math.abs(x.k - main.k), 24 - Math.abs(x.k - main.k)) >= 3;
  const second = ranked.find((x) => far(x) && x.n >= ranked[0].n * 0.15) || null;
  // Accent lisible sur fond sombre : saturation et luminosité minimales
  const vivid = (c) => toHex(c.h, Math.max(0.55, Math.min(0.78, c.s)), Math.max(0.5, Math.min(0.66, c.l)));
  const primary = vivid(main), secondary = second ? vivid(second) : toHex((main.h + 200) % 360, 0.6, 0.62);
  return { primary, secondary, ink: lum(primary) > 0.35 ? "#14110a" : "#ffffff" };
}

/** Favori de la Ligue des champions : meilleur bilan de la saison dans la compétition. */
export function uclFavorite(idx) {
  const T = {};
  for (const f of Object.values(idx.fixtures || {})) {
    if (f.league !== UCL || !FINISHED.has(f.status) || f.gh == null) continue;
    if (/qualif|preliminary|play-?off/i.test(f.round || "") && !/knockout/i.test(f.round || "")) continue; // tours préliminaires exclus
    for (const [me, gf, ga] of [[f.home, f.gh, f.ga], [f.away, f.ga, f.gh]]) {
      const t = (T[me.id] ||= { team: me, p: 0, pts: 0, gf: 0, ga: 0 });
      t.p++; t.gf += gf; t.ga += ga; t.pts += gf > ga ? 3 : gf === ga ? 1 : 0; t.team = me;
    }
  }
  const list = Object.values(T).filter((t) => t.p >= 2)
    .sort((a, b) => b.pts / b.p - a.pts / a.p || (b.gf - b.ga) / b.p - (a.gf - a.ga) / a.p || b.gf - a.gf);
  return list[0] || null;
}

/** Recalcule le thème une fois par jour (ou si le favori change). */
export async function ensureTheme(force = false) {
  const m = meta();
  const cur = await m.get("theme", { type: "json" });
  if (!force && cur && cur.cv === CV && cur.t + 24 * 3600e3 > Date.now()) return cur;
  const fav = uclFavorite(await loadIndex());
  if (!fav) { const v = { ...DEFAULT, t: Date.now() }; await m.setJSON("theme", v); return v; }
  if (cur?.team?.id === fav.team.id && cur.primary && cur.cv === CV && !force) { const v = { ...cur, t: Date.now(), record: rec(fav) }; await m.setJSON("theme", v); return v; }
  let colors = null;
  try {
    const url = fav.team.logo || `https://media.api-sports.io/football/teams/${fav.team.id}.png`;
    const r = await fetch(url);
    if (r.ok) colors = logoColors(Buffer.from(await r.arrayBuffer()));
  } catch {}
  const v = { ...(colors || DEFAULT), team: { id: fav.team.id, name: fav.team.name }, record: rec(fav), t: Date.now(), auto: !!colors, cv: CV };
  await m.setJSON("theme", v);
  return v;
}
const rec = (f) => ({ matchs: f.p, points: f.pts, buts: `${f.gf}-${f.ga}` });
export async function currentTheme() { return (await meta().get("theme", { type: "json" })) || DEFAULT; }
