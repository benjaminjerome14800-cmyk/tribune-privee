import { getStore } from "@netlify/blobs";
import { api, canSpend, isPaid, leagueIds, compact, meta, LIVE } from "./football.mjs";
import { liveOdds } from "./live.mjs";
import { newIdSafe } from "./picks-util.mjs";
import { trackValues } from "./valtrack.mjs";

/* Direct : quand l'équipe non favorite marque (foot) ou fait le break (tennis ATP),
   le site recalcule les chances à partir du score et du temps restant, puis :
   - foot : compare aux cotes en direct ; si la cote paie nettement plus que nos chances, un pari « Direct » est publié
     (au plus un par match), suivi et réglé comme les autres ;
   - tennis : alerte avec les cotes justes en direct (pas de flux de cotes en direct pour le tennis).
   Toutes les alertes du jour sont affichées aux membres, avec l'heure, la minute et le score. */

const fact = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const pois = (k, l) => (Math.exp(-l) * Math.pow(l, k)) / fact[k];
const alerts = () => getStore("alerts");

/** Probabilités en direct : score actuel + buts restants (Poisson sur le temps restant, ajusté des cartons rouges). */
export function footLiveModel(pre, gh, ga, minute, reds = { home: 0, away: 0 }) {
  const rem = Math.max(0.02, (Math.max(0, 93 - (minute || 0))) / 90);
  let lh = pre.xgHome * rem, la = pre.xgAway * rem;
  lh *= Math.pow(0.7, reds.home) * Math.pow(1.25, reds.away);
  la *= Math.pow(0.7, reds.away) * Math.pow(1.25, reds.home);
  let h = 0, d = 0, a = 0; const tot = {};
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const p = pois(i, lh) * pois(j, la);
    const H = gh + i, A = ga + j;
    if (H > A) h += p; else if (H === A) d += p; else a += p;
    tot[H + A] = (tot[H + A] || 0) + p;
  }
  const over = (line) => Object.entries(tot).filter(([g]) => Number(g) > line).reduce((s, [, p]) => s + p, 0);
  const next = (1 - Math.exp(-(lh + la)));
  return { home: h, draw: d, away: a, over, nextHome: lh + la ? (next * lh) / (lh + la) : 0, nextAway: lh + la ? (next * la) / (lh + la) : 0, lh, la };
}

async function todayAlerts(date) { return (await alerts().get(date, { type: "json" })) || { date, list: [], seen: {} }; }

/** Foot : surveille les matchs en cours (une requête pour tous), détecte les buts du non-favori. */
export async function footInPlay(date, cards, publishBet) {
  if (!(await isPaid()) || !(await canSpend("live"))) return;
  const byId = Object.fromEntries(cards.filter((c) => c.model).map((c) => [String(c.fixture.id), c]));
  if (!Object.keys(byId).length) return;
  const res = await api("/fixtures?live=all").catch(() => []);
  const ids = leagueIds();
  const live = res.filter((x) => ids.has(x.league?.id) && byId[String(x.fixture?.id)]);
  if (!live.length) return;
  const st = await todayAlerts(date);
  let changed = false, lo = null;
  for (const x of live) {
    const f = compact(x), c = byId[String(f.id)], pre = c.model;
    const prev = st.seen[f.id] || { gh: 0, ga: 0 };
    const underdog = pre.home < pre.away ? "home" : "away";
    const scored = underdog === "home" ? f.gh > prev.gh : f.ga > prev.ga;
    st.seen[f.id] = { gh: f.gh, ga: f.ga }; changed = true;
    if (!scored || (st.done || {})[f.id]) continue;
    const reds = { home: 0, away: 0 };
    for (const e of x.events || []) if (e.type === "Card" && /red/i.test(e.detail || "")) reds[e.team?.id === f.home.id ? "home" : "away"]++;
    const lm = footLiveModel(pre, f.gh, f.ga, f.elapsed, reds);
    lo ||= await liveOdds().catch(() => ({}));
    const o = lo[f.id] || {};
    const names = { home: `Victoire ${f.home.name}`, draw: "Match nul", away: `Victoire ${f.away.name}` };
    // Nos chances en direct : moitié modèle (score + temps restant), moitié marché en direct (marge retirée), comme avant-match
    const mk = (a, b, c) => { if (!a || !b) return null; const s3 = 1 / a + 1 / b + (c ? 1 / c : 0); return [1 / a / s3, 1 / b / s3, c ? 1 / c / s3 : null]; };
    const m1 = mk(o.home, o.draw, o.away), blend = (p, q) => (q == null ? p : 0.5 * p + 0.5 * q);
    const opts = [["home", blend(lm.home, m1?.[0]), o.home], ["draw", blend(lm.draw, m1?.[1]), o.draw], ["away", blend(lm.away, m1?.[2]), o.away]];
    if (o.ou?.line != null) { const L = Number(o.ou.line), m2 = mk(o.ou.over, o.ou.under); opts.push([`overL${L}`, blend(lm.over(L), m2?.[0]), o.ou.over], [`underL${L}`, blend(1 - lm.over(L), m2?.[1]), o.ou.under]); }
    const label = (k) => names[k] || (k.startsWith("over") ? `Plus de ${String(k.slice(5)).replace(".", ",")} buts` : `Moins de ${String(k.slice(6)).replace(".", ",")} buts`);
    const fair = opts.map(([k, p, odd]) => ({ pari: label(k), key: k, proba: Math.round(p * 100), cote_juste: p > 0 ? Math.round((1 / p) * 100) / 100 : null, cote: odd || null, ev: odd ? Math.round((p * odd - 1) * 1000) / 10 : null }));
    const best = fair.filter((z) => z.cote && z.ev >= 5 && z.ev <= 35 && z.proba >= 25).sort((a, b) => b.ev - a.ev)[0];
    const alert = { t: Date.now(), sport: "Foot", fid: f.id, match: `${f.home.name} – ${f.away.name}`, league: f.leagueName, minute: f.elapsed, score: `${f.gh}-${f.ga}`, event: `But de ${underdog === "home" ? f.home.name : f.away.name} (non favori)`, markets: fair, bet: best && process.env.FOOT_LIVE_BETS === "1" ? `${best.pari} à ${best.cote}` : null };
    st.list.unshift(alert); (st.done ||= {})[f.id] = true;
    // Foot : alerte seulement, plus de pari publié en direct (le tennis est prioritaire et le foot en direct n'a pas fait ses preuves)
    if (best && process.env.FOOT_LIVE_BETS === "1") await publishBet({ date, sport: "Foot", fid: f.id, match: alert.match, kickoff: f.date, key: best.key, market: best.pari, odd: best.cote, prob: best.proba, note: `Pari en direct (${f.elapsed}e minute, score ${f.gh}-${f.ga}) après le but du non-favori` });
  }
  if (changed) { st.list = st.list.slice(0, 80); await alerts().setJSON(date, st); }
}

/** Tennis : quand le non-favori mène d'un break dans le set (ou gagne le 1er set), alerte avec les chances en direct. */
export async function tennisInPlay(date, atpRows) {
  const live = (atpRows || []).filter((m) => m.live && m.liveProb != null && m.prob != null);
  if (!live.length) return;
  const st = await todayAlerts(date);
  let changed = false;
  for (const m of live) {
    const underA = m.prob < 45, underB = m.prob > 55;
    if (!underA && !underB) continue;
    const sets = String(m.sc || "").split(" ").filter(Boolean).map((x) => x.split("-").map((y) => parseInt(y, 10)));
    const cur = sets[sets.length - 1] || [0, 0];
    const lead = underA ? cur[0] - cur[1] : cur[1] - cur[0];
    const firstSet = sets.length >= 2 ? (underA ? sets[0][0] > sets[0][1] : sets[0][1] > sets[0][0]) : false;
    const key = `${m.id}:${sets.length}`;
    if ((st.seenT || {})[key] || !(lead >= 2 || firstSet)) continue;
    (st.seenT ||= {})[key] = true; changed = true;
    const pu = underA ? m.liveProb : 100 - m.liveProb, under = underA ? m.n1 : m.n2, fav = underA ? m.n2 : m.n1;
    st.list.unshift({ t: Date.now(), sport: "Tennis", fid: "t" + m.id, match: `${m.n1} – ${m.n2}`, league: m.t, score: m.sc, event: lead >= 2 ? `Break de ${under} (non favori)` : `${under} (non favori) gagne le 1er set`, markets: [{ pari: `Victoire ${under}`, proba: pu, cote_juste: Math.round((100 / Math.max(1, pu)) * 100) / 100 }, { pari: `Victoire ${fav}`, proba: 100 - pu, cote_juste: Math.round((100 / Math.max(1, 100 - pu)) * 100) / 100 }], avant_match: { [under]: underA ? m.prob : 100 - m.prob } });
  }
  if (changed) { st.list = st.list.slice(0, 60); await alerts().setJSON(date, st); }
}

/** Une alerte pour chaque nouvelle value repérée (foot et tennis ATP), une seule fois par pari. */
export async function valueAlerts(date, cards, atpRows) {
  const st = await todayAlerts(date);
  const seen = (st.seenV ||= {});
  let changed = false;
  const track = [];
  for (const c of cards || []) {
    if (c.fixture.status !== "NS") continue;
    for (const v of c.values || []) {
      const k = `${c.fixture.id}:${v.key || v.market}`;
      if (seen[k]) continue;
      seen[k] = true; changed = true;
      track.push({ fid: String(c.fixture.id), sport: "Foot", match: `${c.fixture.home.name} – ${c.fixture.away.name}`, league: c.fixture.leagueName, kickoff: c.fixture.date, key: v.key, market: v.market, odd: v.odd, prob: v.prob, model: v.model, edge: v.edge });
      st.list.unshift({ t: Date.now(), kind: "value", sport: "Foot", fid: c.fixture.id, match: `${c.fixture.home.name} – ${c.fixture.away.name}`, league: c.fixture.leagueName, kickoff: c.fixture.date, event: `Value : ${v.market} à ${v.odd.toFixed(2)}`, markets: [{ pari: v.market, proba: v.prob, cote_juste: Math.round((100 / v.prob) * 100) / 100, cote: v.odd, ev: v.edge }] });
    }
  }
  for (const m of atpRows || []) {
    const v = m.value; if (!v || m.st !== "scheduled") continue;
    const k = `t${m.id}:${v.side}`;
    if (seen[k]) continue;
    seen[k] = true; changed = true;
    track.push({ fid: "t" + m.id, sport: "Tennis", match: `${m.n1} – ${m.n2}`, league: `${m.t} · ${m.r}`, key: "t" + v.side, market: `Victoire ${v.player}`, odd: v.odd, prob: v.prob, edge: v.ev });
    st.list.unshift({ t: Date.now(), kind: "value", sport: "Tennis", fid: "t" + m.id, match: `${m.n1} – ${m.n2}`, league: `${m.t} · ${m.r}`, event: `Value : victoire ${v.player} à ${v.odd.toFixed(2)}`, markets: [{ pari: `Victoire ${v.player}`, proba: v.prob, cote_juste: Math.round((100 / v.prob) * 100) / 100, cote: v.odd, ev: v.ev }] });
  }
  if (changed) { st.list = st.list.slice(0, 80); await alerts().setJSON(date, st); }
  if (track.length) await trackValues(date, track).catch(() => {});
}

export async function getAlerts(date) { const a = await todayAlerts(date); return a.list; }
