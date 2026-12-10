import { getStore } from "@netlify/blobs";
import { meta, FINISHED } from "./football.mjs";
import { loadIndex, getDetails } from "./sync.mjs";
import { loadAtp } from "./bdl-atp.mjs";
import { candidates, tennisCandidates, wins, MARKETS } from "./picks.mjs";
import { playOdd } from "./odds.mjs";
import { analyse, aiEnabled } from "./ai.mjs";
import { matchAi, pickPlayer } from "./tennis-ai.mjs";
import { statsStart } from "./core.mjs";
import { resultsPage } from "./audit.mjs";

/* « Nos paris proposés » : des paris qui passent sur le papier, en simple ou en combiné de 2 ou 3 sélections.
   - Sélections cherchées dans tous les marchés calculés : foot (résultat, double chance, buts, les deux marquent, clean sheet, victoire large,
     équipe qui marque 2 buts, buteurs) et tennis (vainqueur, 1er set, au moins un set, score en sets, jeux, handicap, tie-break, aces).
   - Simples : au moins 70 % de chances ; combinés : chaque sélection à 75 % au moins, un match différent par sélection, au moins 50 % au total.
   - Avant publication, l'IA reçoit TOUTES les données de chaque match et vérifie chaque sélection ; elle ne publie que si elle est très confiante.
   - Au plus 6 par jour ; réglés tout seuls, sélection par sélection. */

const store = () => getStore("proposes");
export async function getProposes(date) { return (await store().get(date, { type: "json" })) || { date, list: [] }; }

const SYS = `Tu es l'analyste de Jeu Décisif. Tu expliques pourquoi un pari est probable d'après les chiffres fournis (JSON), sans rien inventer.
Format : français, 70 à 120 mots, 3 puces "- " maximum avec les raisons chiffrées, puis une ligne "**Risque :** …" avec le principal point qui pourrait faire perdre le pari. Pas de promesse de gain, pas de montant.`;

const fmt = (x) => String(x).replace(".", ",");
const words = (n) => String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().split(/[\s.\-']+/).filter((w) => w.length > 1);
const sameName = (a, b) => { const A = words(a), B = words(b); return !!A.length && !!B.length && A[A.length - 1] === B[B.length - 1] && (A[0][0] === B[0][0] || A.length === 1 || B.length === 1); };

/* ---------- Foot ---------- */
function footCands(cards, w) {
  const out = [];
  for (const c of cards || []) {
    const f = c.fixture;
    if (f.status !== "NS") continue;
    const H = f.home.name, A = f.away.name, base = { fid: String(f.id), sport: "Foot", match: `${H} – ${A}`, league: f.leagueName, kickoff: f.date };
    // Sans statistiques de saison (sélections nationales, trêve) : uniquement le consensus du marché (plusieurs bookmakers, marge retirée)
    if (!c.model || c.model.sample < 5) {
      const cs = c.odds?.cons;
      if (!cs || cs.n < 5) continue;
      for (const [k, label] of MARKETS) {
        const po = playOdd(c.odds, k), p = cs.p?.[k];
        if (!po || p == null) continue;
        out.push({ ...base, fam: "marche", key: k, market: label(c), odd: po.odd, book: po.book, prob: Math.round(p), pexact: p, market_pct: Math.round(p), nbooks: cs.n, data: "marche" });
      }
      continue;
    }
    // Marchés avec cote bookmaker (modèle et consensus du marché réunis, meilleure cote française)
    for (const x of candidates([c], w)) out.push({ ...base, fam: "foot", key: x.key, market: x.market, odd: x.odd, prob: x.prob, market_pct: x.market_pct, book: x.book || c.odds?.bookmaker || null, data: "modele+cote" });
    // Marchés calculés par le modèle (cote juste affichée)
    const e = c.model.extra || {};
    const extra = [["h2p", `${H} gagne par 2 buts ou plus`, e.victoire_domicile_par_2_buts_ou_plus], ["a2p", `${A} gagne par 2 buts ou plus`, e.victoire_exterieur_par_2_buts_ou_plus],
      ["csH", `${H} ne prend pas de but`, e.domicile_ne_prend_pas_de_but], ["csA", `${A} ne prend pas de but`, e.exterieur_ne_prend_pas_de_but],
      ["ho15", `${H} marque 2 buts ou plus`, e.domicile_marque_2_buts_ou_plus], ["ao15", `${A} marque 2 buts ou plus`, e.exterieur_marque_2_buts_ou_plus]];
    for (const [key, market, p] of extra) if (p != null) out.push({ ...base, fam: "foot", key, market, odd: null, prob: p, data: "modele" });
    // Buteurs
    for (const s of c.picks || []) {
      if (s.level === "faible") continue;
      out.push({ ...base, fam: "buteur", key: "sc:" + s.name, market: `${s.name} buteur (${s.team?.name || ""})`, odd: s.odd || null, prob: s.prob, player: s.name, reasons: s.reasons, data: s.odd ? "modele+cote" : "modele" });
    }
  }
  return out;
}

/* ---------- Tennis ---------- */
const nbTail = (lam, k, r = 6) => { // P(X ≥ k), loi binomiale négative (les aces varient plus qu'une loi de Poisson)
  const p = r / (r + lam); let cdf = 0, pk = Math.pow(p, r);
  for (let i = 0; i < k; i++) { cdf += pk; pk = pk * ((i + r) / (i + 1)) * (1 - p); }
  return 1 - cdf;
};
function tennisCands(rows, players, w) {
  const out = [], byId = Object.fromEntries((players || []).map((p) => [p.id, p]));
  const withOdds = Object.fromEntries(tennisCandidates(rows, w).map((x) => [`${x.fixtureId}:${x.key}`, x]));
  for (const m of rows || []) {
    const proj = m.model?.proj;
    if (m.st !== "scheduled" || !proj) continue;
    // Uniquement les matchs programmés aujourd'hui (heure de Paris) ; sans horaire connu, on garde le match
    if (m.day && m.day !== new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date())) continue;
    const a = m.n1, b = m.n2, base = { fid: "t" + m.id, sport: "Tennis", match: `${a} – ${b}`, league: `${m.t} · ${m.r}`, kickoff: m.d || null, p1: m.p1, p2: m.p2 };
    const add = (key, market, p, fam = "tennis", extra = {}) => { if (p > 0 && p < 1) out.push({ ...base, fam, key, market, prob: Math.round(p * 100), odd: null, data: "modele", ...extra }); };
    // Vainqueur : modèle + cote si connue
    for (const s of [1, 2]) {
      const x = withOdds[`t${m.id}:t${s}`];
      if (x) out.push({ ...base, fam: "tennis", key: "t" + s, market: x.market, odd: x.odd, prob: x.prob, book: (s === 1 ? m.odds?.best1?.book : m.odds?.best2?.book) || m.odds?.book || null, data: "modele+cote" });
      else if (m.prob != null) add("t" + s, `Victoire ${s === 1 ? a : b}`, (s === 1 ? m.prob : 100 - m.prob) / 100);
    }
    add("fs1", `${a} gagne le 1er set`, proj.firstSet); add("fs2", `${b} gagne le 1er set`, 1 - proj.firstSet);
    const se = Object.entries(proj.setsExact || {}).map(([k, p]) => [k.split("-").map(Number), p]);
    add("set1", `${a} gagne au moins un set`, se.filter(([[x]]) => x >= 1).reduce((s, [, p]) => s + p, 0));
    add("set2", `${b} gagne au moins un set`, se.filter(([[, y]]) => y >= 1).reduce((s, [, p]) => s + p, 0));
    for (const [[x, y], p] of se) add(`ss:${x}-${y}`, `Score en sets : ${x > y ? a : b} ${Math.max(x, y)}-${Math.min(x, y)}`, p);
    add("tb:1", "Au moins un tie-break dans le match", proj.tiebreakExact); add("tb:0", "Aucun tie-break dans le match", 1 - proj.tiebreakExact);
    const gd = Object.entries(proj.gamesDist || {}).map(([g, p]) => [Number(g), p]);
    const lines = m.bestOf === 5 ? [33.5, 35.5, 37.5, 39.5, 41.5] : [19.5, 20.5, 21.5, 22.5, 23.5, 24.5];
    for (const l of lines) { const o = gd.filter(([g]) => g > l).reduce((s, [, p]) => s + p, 0); add(`go:${l}`, `Plus de ${fmt(l)} jeux`, o); add(`gu:${l}`, `Moins de ${fmt(l)} jeux`, 1 - o); }
    const dd = Object.entries(proj.diffDist || {}).map(([d, p]) => [Number(d), p]);
    for (const h of [2.5, 3.5, 4.5, 5.5]) {
      add(`h1:-${h}`, `Handicap jeux ${a} −${fmt(h)}`, dd.filter(([d]) => d > h).reduce((s, [, p]) => s + p, 0));
      add(`h2:-${h}`, `Handicap jeux ${b} −${fmt(h)}`, dd.filter(([d]) => -d > h).reduce((s, [, p]) => s + p, 0));
      add(`h1:+${h}`, `Handicap jeux ${a} +${fmt(h)}`, dd.filter(([d]) => d > -h).reduce((s, [, p]) => s + p, 0));
      add(`h2:+${h}`, `Handicap jeux ${b} +${fmt(h)}`, dd.filter(([d]) => -d > -h).reduce((s, [, p]) => s + p, 0));
    }
    // Cotes françaises des jeux et handicaps (si disponibles) : on remplace la cote juste par la vraie cote
    const tot = m.odds?.totals?.list || [], spr = m.odds?.spreads?.list || [];
    for (const x of out) {
      if (x.fid !== base.fid || x.odd) continue;
      const k = x.key, n = Number(k.split(":")[1]);
      let o = null;
      if (k.startsWith("go:")) o = tot.find((t) => /over/i.test(t.side) && t.line === n);
      else if (k.startsWith("gu:")) o = tot.find((t) => /under/i.test(t.side) && t.line === n);
      else if (k.startsWith("h1:")) o = spr.find((t) => t.who === 1 && t.line === n);
      else if (k.startsWith("h2:")) o = spr.find((t) => t.who === 2 && t.line === n);
      if (o?.odd) { x.odd = o.odd; x.book = m.odds.totals?.book || m.odds.spreads?.book || m.odds.book; x.data = "modele+cote"; }
    }
    // OddsPapi : toutes les cotes du match chez 300+ bookmakers → meilleure cote française + consensus du marché (marge retirée, Pinnacle ×3)
    const pm = m.papi?.markets;
    if (pm) for (const x of out) {
      if (x.fid !== base.fid) continue;
      const q = pm[x.key];
      if (!q) continue;
      const model = x.key === "t1" ? m.prob : x.key === "t2" ? (m.prob != null ? 100 - m.prob : null) : x.prob;
      if (q.odd) { x.odd = q.odd; x.book = q.book; x.data = "modele+cote"; }
      if (q.cons != null && q.n >= 3 && model != null) {
        x.market_pct = Math.round(q.cons); x.nbooks = q.n; x.papi = true;
        if (Math.abs(model - q.cons) > 25) { x.bad = true; continue; } // nos chiffres et le marché trop éloignés : donnée suspecte, écartée
        x.pexact = 0.5 * model + 0.5 * q.cons; x.prob = Math.round(x.pexact);
      }
    }
    // Jeux et handicaps : nos chances = moitié modèle, moitié cote du marché (marge retirée avec le pari opposé)
    const pairOf = (k) => { const [t, l] = k.split(":"); return t === "go" ? `gu:${l}` : t === "gu" ? `go:${l}` : t === "h1" ? `h2:${l.startsWith("-") ? "+" + l.slice(1) : "-" + l.slice(1)}` : t === "h2" ? `h1:${l.startsWith("-") ? "+" + l.slice(1) : "-" + l.slice(1)}` : null; };
    const mine = out.filter((x) => x.fid === base.fid && x.odd && !x.papi && /^(go|gu|h1|h2):/.test(x.key));
    const oddOf = Object.fromEntries(mine.map((x) => [x.key, x.odd]));
    for (const x of mine) {
      const po = oddOf[pairOf(x.key)];
      if (!po) continue;
      const fair = ((1 / x.odd) / (1 / x.odd + 1 / po)) * 100; // en % (avant : une fraction 0-1, qui divisait nos chances par deux)
      x.market_pct = Math.round(fair); x.pexact = 0.5 * x.prob + 0.5 * fair; x.prob = Math.round(x.pexact);
    }
    // Aces : moyenne par match (12 mois) × durée attendue du match (environ 23 jeux en 2 sets gagnants)
    const ref = m.bestOf === 5 ? 36 : 23;
    for (const [s, pid, name] of [[1, m.p1, a], [2, m.p2, b]]) {
      const sv = byId[pid]?.serve;
      if (!sv?.acesPerMatch || sv.matches < 8) continue;
      const lam = sv.acesPerMatch * (proj.expectedGames || ref) / ref * (m.bestOf === 5 ? 1 : 1);
      for (const k of [3, 4, 5, 6, 7, 8, 9, 10, 12, 14]) add(`ace${s}:${k}`, `${name} : ${k} aces ou plus`, Math.min(0.85, nbTail(lam, k)), "aces", { info: `${fmt(sv.acesPerMatch)} aces par match en moyenne (${sv.matches} matchs)` });
    }
  }
  return out.filter((x) => !x.bad);
}

const VERIFY = `Tu es l'analyste en chef de Jeu Décisif. On te soumet un pari (simple ou combiné de 2 ou 3 sélections) et toutes les données statistiques de chaque match.
Vérifie chaque sélection une par une : les chiffres la soutiennent-ils nettement ? Cherche activement ce qui pourrait la faire perdre : forme récente, échantillon trop petit, absences, styles de jeu, fatigue, confrontations, données manquantes ou contradictoires.
Refuse si les données CONTREDISENT une sélection (forme, niveau, échantillon trop petit, données manquantes sur le point clé) : un seul point faible net suffit à refuser. En revanche, le simple aléa normal du sport n'est pas une raison de refuser : tous les paris en ont. Juge si, sur le papier, la sélection a nettement plus de chances de passer que d'échouer. N'invente aucune donnée.
Réponds UNIQUEMENT avec un objet JSON : {"verdict":"publier" ou "refuser","confiance":"élevée" ou "moyenne" ou "faible","analyse":"en français, 100 à 180 mots : une puce '- ' par sélection avec les chiffres décisifs, puis une ligne '**Risque :** …'","pourquoi":"2 ou 3 phrases simples, sans jargon, qui disent pourquoi ce pari est cohérent avec les chiffres, sans jamais promettre qu'il passera ni parler de gain","raison_refus":"une phrase si refus"}
Match de sélections nationales sans statistiques de saison : le consensus de nombreux bookmakers (marge retirée) est une donnée fiable ; ne refuse pas pour « données manquantes » si ce consensus soutient nettement la sélection.
Pour une ÉCHELLE (plusieurs paliers sur le même joueur ou le même match, chacun étant un pari séparé avec une mise décroissante) : juge UNIQUEMENT le premier palier ; les paliers suivants sont volontairement risqués (mise faible) et ne sont pas une raison de refuser.`;

/* Licences françaises (ANJ) : on n'affiche que ces bookmakers */
const FR_BOOKS = /betclic|winamax|unibet|pmu|parions|zebet|bwin|pokerstars|genybet|netbet|feelingbet|vbet|olybet|barri/i;
export const frBook = (b) => (b && FR_BOOKS.test(b) ? b : null);
/* Mise conseillée (% de la bankroll) selon nos chances */
// Stratégie du 30/11/2026 : mise plate de 1 % (avant : mise croissante avec la probabilité, donc les plus grosses mises sur les plus petites cotes)
const stakeFor = () => 1;
const pct = (x) => Math.round(x);
/** Explication chiffrée, quand l'IA n'est pas disponible. */
function autoVerdict(p, conf = "chiffres") {
  const real = p.legs.every((l) => l.odd);
  const lines = p.legs.map((l) => (l.odd
    ? `- ${l.match} — ${l.market} @ ${fmt(l.odd)}${l.book ? " (" + l.book + ")" : ""} : nos chances ${l.prob} %, la cote paie comme ${pct(100 / l.odd)} %${l.market_pct != null ? `, consensus des bookmakers ${l.market_pct} %` : ""}${l.nbooks ? ` (${l.nbooks} bookmakers)` : ""}.`
    : `- ${l.match} — ${l.market} : nos chances ${l.prob} % d'après nos statistiques${l.info ? " (" + l.info + ")" : ""}. À jouer seulement si ta cote est d'au moins ${fmt(l.fair)}.`));
  const risk = conf === "prudence" ? "la vérification complète a émis des réserves sur ce match : avis partagé, petite mise." : "publié sur les seuls chiffres, sans la vérification complète.";
  return { confiance: conf, analyse: `${lines.join("\n")}\n**Risque :** ${risk}`,
    pourquoi: real ? (p.ev >= 1 ? "La cote proposée paie au moins nos chances réelles : c'est le pari le mieux payé de ce match." : "C'est le pari le mieux payé de ce match par rapport à nos chances.") : "C'est le scénario le plus probable de ce match d'après nos statistiques. Ne le joue que si ta cote atteint la cote mini indiquée." };
}
const LADDER_STAKES = [1, 0.4, 0.2];

/* Règles de sélection (révisées le 11/11/2026, comme les meilleurs pronostiqueurs suivis) :
   - une cote RÉELLE chez un bookmaker français pour chaque sélection (plus de « cote juste » impossible à jouer) ;
   - la cote doit payer nos chances : value ≥ +2 %, sélection sûre ≥ 98 % de sa valeur, combiné ≥ 95 % (les combinés mal payés perdent à long terme) ;
   - un seul pari par match (jamais 2 ou 3 paris sur la même rencontre) ;
   - simples « value » (≥ 50 %, cote 1,30 à 3,20) ou « sûrs » (≥ 70 %), combinés de 2-3 sélections à 72 % ou plus. */
export const MAX_PUB = Number(process.env.PROPOSES_MAX || 10);
/* Méthode retenue le 30/11/2026 (banc d'essai de 2 700 méthodes sur les 268 premiers paris, classées sur la période
   10-21/11 puis vérifiées sur la période 22-29/11) : « cote ≥ consensus −6 % · confiance moyenne seule », cote de 1,30 à 2,80.
   Apprentissage : 32 paris, +18,5 % ; test : 69 paris, 71 % de réussite, +14,5 % ; ensemble : 101 paris, +15,8 % (mise plate).
   - une vraie cote française ET un consensus des bookmakers (marge retirée) connus, sinon pas de pari ;
   - la cote française au plus 6 % sous la cote juste du consensus (VALUE_MKT = 0,94) ;
   - la vérification IA doit publier avec une confiance « moyenne » (CONF_ONLY) : sur l'historique, « élevée » perdait -10,5 %
     et les paris publiés sans vérification ou en « avis partagé » perdaient aussi ; sans IA disponible, pas de pari ;
   - nos propres chances ne filtrent plus (EV_MIN = 0) : sur l'historique, l'espérance annoncée ne prédisait rien.
   Tous les seuils se règlent par variables d'environnement. Résultat à confirmer sur les paris à venir. */
export const VALUE_MKT = Number(process.env.VALUE_MKT || 0.94);
const ODD_MIN = Number(process.env.ODD_MIN || 1.3), ODD_MAX = Number(process.env.ODD_MAX || 2.8);
const EV_MIN = Number(process.env.EV_MIN || 0);
const CONF_ONLY = process.env.CONF_ONLY ?? "moyenne"; // vide = toute confiance sauf « faible »
const confOk = (v) => (CONF_ONLY ? v?.confiance === CONF_ONLY : v?.confiance !== "faible");
export const mktEv = (x) => (x.odd && x.market_pct > 1 && x.market_pct < 100 ? (x.market_pct / 100) * x.odd : null);
const mktOk = (x) => (mktEv(x) ?? 0) >= VALUE_MKT;
const LEG_MIN = 72, SINGLE_MIN = 70, VALUE_MIN = 50;
// Espérance mini : les bookmakers français prennent 4 à 7 % de marge ; une sélection sûre payée à 98 % de sa valeur reste acceptable,
// une « value » doit battre nos chances d'au moins 2 %, un combiné garder au moins 95 %.
const LEG_EV = 0.98, VALUE_EV = 1.02, COMBO_EV = 0.95;
const NEED_ODDS = process.env.ALLOW_FAIR !== "1";
const sig = (legs) => legs.map((l) => `${l.fid}:${l.key}`).sort().join("+");
// Même rencontre même si deux sources lui donnent un identifiant différent : noms de famille triés
const lastName = (n) => words(n).pop() || "";
const matchKey = (l) => l.match.split(" – ").map(lastName).sort().join("|") + "|" + l.sport;
const r2 = (x) => Math.round(x * 100) / 100;

/** Construit les propositions (simples et combinés), les fait vérifier par l'IA avec toutes les données, et ne publie que celles validées. */
export async function generateProposes(date, cards, atpRows, w = 0.5, slimCard = null, budgetMs = 8000, players = []) {
  const t0 = Date.now(), left = () => budgetMs - (Date.now() - t0);
  const day = await getProposes(date);
  let dirty = false;
  const before = day.list.length;
  day.list = day.list.filter((p) => p.legs || p.status !== "pending"); // anciens formats encore en attente : retirés
  if (day.list.length !== before) dirty = true;
  day.rejected ||= [];
  const published = day.list.filter((p) => p.legs);
  if (published.length >= MAX_PUB) { if (dirty) await store().setJSON(date, day); return day.list.length; }
  const okTime = (k) => !k || !/T\d{2}:/.test(String(k)) || new Date(k).getTime() - Date.now() > 20 * 60e3;
  const all = [...footCands(cards, w), ...tennisCands(atpRows, players, w)]
    .map((x) => ({ ...x, fair: r2(100 / x.prob), ev: x.odd ? Math.round(((x.pexact ?? x.prob) / 100) * x.odd * 1000) / 1000 : null, mev: mktEv(x), mk: matchKey(x) }))
    .filter((x) => okTime(x.kickoff) && x.prob < 97);
  const raw = all.filter((x) => x.odd || !NEED_ODDS);
  const evOf = (x) => x.ev ?? 1; // sans cote réelle (ALLOW_FAIR=1) : cote juste, espérance neutre
  // Sélections de combiné : sûres ET bien payées ; la meilleure par match
  const legs = raw.filter((x) => x.prob >= LEG_MIN && evOf(x) >= LEG_EV && (x.odd || x.fair) >= 1.12).sort((a, b) => evOf(b) * b.prob - evOf(a) * a.prob);
  const pool = [], seenM = new Set();
  for (const l of legs) if (!seenM.has(l.mk)) { seenM.add(l.mk); pool.push(l); }
  pool.splice(16);
  const make = (ls) => { const odd = ls.every((l) => l.odd) ? ls.reduce((s, l) => s * l.odd, 1) : null, prob = ls.reduce((s, l) => s * ((l.pexact ?? l.prob) / 100), 1), fair = ls.reduce((s, l) => s * (l.odd || l.fair), 1); return { legs: ls, prob, odd, fair, ev: prob * fair }; };
  const props = [];
  // Simples : « sûr » (≥ 70 %, bien payé) ou « value » (≥ 55 %, la cote paie au moins 3 % de plus que nos chances)
  for (const l of raw) {
    const o = l.odd || l.fair;
    if (!mktOk(l) || evOf(l) < EV_MIN) continue; // cote proche du consensus du marché
    if (l.odd && frBook(l.book) && o >= ODD_MIN && o <= ODD_MAX && l.prob >= VALUE_MIN && evOf(l) <= 1.3) props.push(make([l]));
  }
  // Combinés : la marge du bookmaker se multiplie à chaque sélection ; désactivés sauf COMBOS=1 (et alors chaque sélection doit battre le marché)
  if (process.env.COMBOS === "1") for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) {
    if (!mktOk(pool[i]) || !mktOk(pool[j])) continue;
    props.push(make([pool[i], pool[j]]));
    for (let k = j + 1; k < pool.length; k++) if (mktOk(pool[k])) props.push(make([pool[i], pool[j], pool[k]]));
  }
  // Échelles : aces d'un joueur, ou total de jeux d'un match — 1er palier sûr, puis paliers plus risqués à petite mise
  const groups = {};
  for (const x of raw) {
    const g = x.key.startsWith("ace") ? `${x.fid}:${x.key.slice(0, 4)}` : x.key.startsWith("go:") ? `${x.fid}:go` : null;
    if (g) (groups[g] ||= []).push(x);
  }
  // Échelles désactivées : leurs paliers 2 et 3 sont risqués par construction, ce qui contredit « sûr sur le papier » (LADDERS=1 pour les réactiver)
  if (process.env.LADDERS === "1") for (const list of Object.values(groups)) {
    const by = list.sort((a, b) => Number(a.key.split(":")[1]) - Number(b.key.split(":")[1]));
    const r1 = [...by].reverse().find((x) => x.prob >= 72);
    if (!r1) continue;
    const n1 = Number(r1.key.split(":")[1]);
    const r2_ = [...by].reverse().find((x) => x.prob >= 42 && Number(x.key.split(":")[1]) > n1);
    if (!r2_) continue;
    const r3 = [...by].reverse().find((x) => x.prob >= 20 && Number(x.key.split(":")[1]) > Number(r2_.key.split(":")[1]));
    const rungs = [r1, r2_, r3].filter(Boolean);
    props.push({ ladder: true, legs: rungs, prob: r1.prob / 100, odd: null, fair: r1.fair, ev: 1 });
  }
  // Un seul pari par rencontre : un match déjà utilisé (même dans un combiné) n'est plus proposé
  const usedM = new Set(published.flatMap((p) => p.legs.map((l) => l.mk || matchKey(l))));
  const queue = props
    .filter((p) => p.ladder || (p.legs.length === 1 ? p.fair >= 1.3 : p.prob >= 0.45 && p.ev >= COMBO_EV && p.fair >= 1.5 && p.fair <= 3.5))
    .filter((p) => !p.ladder || day.list.filter((x) => x.ladder).length < 2)
    .filter((p) => !day.rejected.includes(sig(p.legs)) && !p.legs.some((l) => usedM.has(l.mk)))
    // Les meilleures espérances d'abord ; à espérance proche, les simples puis les plus probables
    .sort((a, b) => Math.round(b.ev * 50) - Math.round(a.ev * 50) || a.legs.length - b.legs.length || b.prob - a.prob);
  const byId = Object.fromEntries((players || []).map((p) => [p.id, p]));
  let tries = 0, aiDown = !aiEnabled();
  const publish = (p, v) => {
    day.list.push({ id: sig(p.legs), ladder: !!p.ladder, legs: p.legs.map(({ reasons, ...l }, i) => ({ ...l, book: frBook(l.book), stake: p.ladder ? LADDER_STAKES[i] : undefined, status: "pending" })), prob: Math.round(p.prob * 100), odd: p.odd ? r2(p.odd) : null, fair: r2(p.fair), ev: r2(p.ev), stake: p.ladder ? null : v.confiance === "prudence" ? 0.5 : stakeFor(Math.round(p.prob * 100), p.ev), confiance: v.confiance, pourquoi: v.pourquoi || null, analysis: v.analyse, status: "pending", at: Date.now() });
    for (const l of p.legs) usedM.add(l.mk);
    dirty = true;
  };
  const verify = async (p) => {
    const data = [];
    for (const l of p.legs) data.push(await legData(l, cards, atpRows, byId, slimCard));
    const { text } = await analyse(null, 0, `Pari proposé (${p.ladder ? "ÉCHELLE : chaque palier est un pari séparé, mises " + LADDER_STAKES.slice(0, p.legs.length).join(" % / ") + " %" : p.legs.length > 1 ? "combiné" : "simple"}) — chances estimées par nos modèles : ${Math.round(p.prob * 100)} %, cote ${r2(p.odd || p.fair)}${p.odd ? "" : " (cote juste)"}.\nSélections :\n${p.legs.map((l, i) => `${i + 1}. ${l.match} — ${l.market} (nos chances ${l.prob} %)`).join("\n")}\n\nDonnées complètes (JSON) :\n${JSON.stringify(data).slice(0, 15000)}`, "standard", VERIFY);
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  };
  const refuse = (p, v) => { day.rejected.push(sig(p.legs)); (day.why ||= []).unshift({ pari: p.legs.map((l) => `${l.match} : ${l.market} (${l.prob} %)`).join(" + "), verdict: v?.verdict, confiance: v?.confiance, raison: v?.raison_refus || null }); day.why = day.why.slice(0, 15); dirty = true; };

  /* ----- UN PARI PAR MATCH : pour chaque rencontre du jour, le meilleur pari de tout le panel de marchés -----
     (vainqueur, 1er set, sets, jeux, handicaps, tie-break, aces ; foot : résultat, double chance, buts, buteurs…)
     - d'abord les marchés qui ont une vraie cote française, classés par ce que la cote paie par rapport à nos chances ;
     - sinon le marché le plus probable d'après nos statistiques, affiché avec sa « cote mini » à exiger ;
     - 55 à 88 % de chances, cote de 1,30 à 2,80 ;
     - vérifié par l'IA ; refusé → on essaie le marché suivant du même match ; après 2 refus, publié en « avis partagé » à petite mise ;
     - match dans moins de 90 minutes ou IA indisponible : publié sur les chiffres.
     Depuis le 30/11/2026 : plus de pari « obligatoire » par match. Seuls les marchés avec vraie cote française proche du consensus
     (VALUE_MKT) sont candidats ; un refus de la vérification n'est plus publié ensuite. */
  if (process.env.PER_MATCH !== "0") {
    const byMatch = {};
    for (const x of raw) {
      const o = x.odd;
      // Seulement une vraie cote française proche du consensus du marché (marge retirée) et qui paie nos propres chances
      if (!o || !frBook(x.book) || x.prob < 55 || x.prob > 88 || o < ODD_MIN || o > ODD_MAX || !mktOk(x) || x.ev < EV_MIN) continue; // bookmaker français agréé obligatoire
      (byMatch[x.mk] ||= []).push(x);
    }
    const rank = (x) => x.mev;
    const soon = (k) => !!k && /T\d{2}:/.test(String(k)) && new Date(k).getTime() - Date.now() < 90 * 60e3;
    const order = Object.entries(byMatch).sort((a, b) => String(a[1][0].kickoff || "9").localeCompare(String(b[1][0].kickoff || "9")));
    day.refM ||= {};
    for (const [mk, list] of order) {
      if (left() < 3000 || day.list.filter((x) => x.legs).length >= MAX_PUB) break;
      if (usedM.has(mk)) continue;
      list.sort((a, b) => rank(b) - rank(a));
      const one = (l) => ({ legs: [l], prob: (l.pexact ?? l.prob) / 100, odd: l.odd || null, fair: l.odd || l.fair, ev: l.ev ?? 1 });
      const fresh = list.filter((l) => !day.rejected.includes(sig([l])));
      if ((day.refM[mk] || 0) >= 2 || !fresh.length) continue; // refusé deux fois par la vérification : on ne publie pas (avant : publié en « avis partagé »)
      const p = one(fresh[0]);
      if (aiDown || soon(fresh[0].kickoff)) { if (!CONF_ONLY) publish(p, autoVerdict(p)); continue; } // sans vérification : pas de pari avec la méthode retenue
      if (tries >= 5 || left() < 6000) continue; // vérification au prochain passage (20 min)
      tries++;
      let v = null;
      try { v = await verify(p); } catch { aiDown = true; if (!CONF_ONLY) publish(p, autoVerdict(p)); continue; }
      if (v?.verdict === "publier" && confOk(v) && v.analyse) publish(p, v);
      else { refuse(p, v); day.refM[mk] = (day.refM[mk] || 0) + 1; }
    }
  }
  for (const p of queue) {
    if (left() < 6000 || tries >= 5 || day.list.filter((x) => x.legs).length >= MAX_PUB) break;
    if (p.legs.some((l) => usedM.has(l.mk))) continue;
    const pub = (v) => publish(p, v);
    // IA indisponible (budget du mois atteint, panne) : seuls les paris aux chiffres les plus nets sont publiés, avec l'explication chiffrée
    if (aiDown) { if (!CONF_ONLY && p.ev >= 1 && p.legs.every((l) => l.odd)) pub(autoVerdict(p)); continue; }
    tries++;
    let v = null;
    try { v = await verify(p); } catch { aiDown = true; if (!CONF_ONLY && p.ev >= 1 && p.legs.every((l) => l.odd)) pub(autoVerdict(p)); continue; } // budget IA atteint ou réponse illisible
    if (v?.verdict === "publier" && confOk(v) && v.analyse) pub(v);
    else refuse(p, v);
  }
  day.rejected = day.rejected.slice(-300);
  if (dirty) await store().setJSON(date, day);
  return day.list.filter((x) => x.legs).length;
}

async function legData(l, cards, atpRows, byId, slimCard) {
  if (l.sport === "Tennis") {
    const m = (atpRows || []).find((r) => "t" + r.id === l.fid);
    const a = l.p1 ? await matchAi(l.p1, l.p2).catch(() => null) : null;
    const pa = byId[l.p1], pb = byId[l.p2];
    return {
      selection: l.market, nos_chances_pct: l.prob, tournoi: m ? `${m.t} · ${m.r} · ${m.s}` : null,
      projection: m?.model ? { victoire_pct: { [m.n1]: m.prob, [m.n2]: m.prob != null ? 100 - m.prob : null }, elo_pct: m.model.elo, point_par_point_pct: m.model.point, jeux_attendus: m.model.proj?.expectedGames, tie_break_pct: m.model.proj?.tiebreak, points_au_service_pct: { [m.n1]: m.model.proj?.pointA, [m.n2]: m.model.proj?.pointB } } : null,
      fatigue: m?.fatigue || null, cotes: m?.odds ? { [m.n1]: m.odds.o1, [m.n2]: m.odds.o2 } : null, aces: l.info || undefined,
      cote_de_la_selection: l.odd ? { cote: l.odd, bookmaker: l.book || null, consensus_marche_pct: l.market_pct ?? null, nb_bookmakers: l.nbooks ?? null } : null,
      joueurs: [pa, pb].filter(Boolean).map((p) => pickPlayer(p, m?.s)),
      analyse_du_match: a?.text?.slice(0, 2000) || null,
    };
  }
  const card = (cards || []).find((c) => String(c.fixture.id) === l.fid);
  const cs = card?.odds?.cons;
  return { selection: l.market, nos_chances_pct: l.prob, cote: l.odd || null, bookmaker: l.book || null,
    consensus_marche: cs?.n ? { proba_pct_marge_retiree: cs.p?.[l.key] ?? null, nb_bookmakers: cs.n, avec_pinnacle: cs.sharp } : null,
    note: l.data === "marche" ? "Match sans statistiques de saison (sélections nationales) : la référence est le consensus de nombreux bookmakers, marge retirée, comparé à la meilleure cote française." : undefined,
    match: card && slimCard ? slimCard(card) : null, buteur: l.reasons ? { joueur: l.player, raisons: l.reasons } : undefined };
}

/* ---------- Règlement ---------- */
function settleTennis(p, m, stats) {
  if (m.st === "R") return { status: "void" };
  const sets = m.sets || [], A = sets.reduce((s, x) => s + x[0], 0), B = sets.reduce((s, x) => s + x[1], 0);
  const sa = sets.filter((x) => x[0] > x[1]).length, sb = sets.filter((x) => x[1] > x[0]).length;
  const k = p.key, num = (s) => Number(s.split(":")[1]);
  let won = null;
  if (k === "t1" || k === "t2") won = (k === "t1") === (m.w === "a");
  else if (k === "fs1" || k === "fs2") won = sets[0] ? (k === "fs1") === (sets[0][0] > sets[0][1]) : null;
  else if (k === "set1") won = sa >= 1; else if (k === "set2") won = sb >= 1;
  else if (k.startsWith("ss:")) { const [x, y] = k.slice(3).split("-").map(Number); won = sa === x && sb === y; }
  else if (k === "tb:1" || k === "tb:0") { const tb = sets.some((x) => (x[0] === 7 && x[1] === 6) || (x[0] === 6 && x[1] === 7)); won = k === "tb:1" ? tb : !tb; }
  else if (k.startsWith("go:")) won = A + B > num(k); else if (k.startsWith("gu:")) won = A + B < num(k);
  else if (k.startsWith("h1:")) won = A - B + num(k) > 0; else if (k.startsWith("h2:")) won = B - A + num(k) > 0;
  else if (k.startsWith("ace")) {
    const side = k[3], need = num(k), pid = side === "1" ? m.a : m.b;
    const ace = stats?.[pid]?.ace;
    if (ace == null) return null; // statistiques du match pas encore reçues
    won = ace >= need;
  }
  return won == null ? null : { status: won ? "won" : "lost", result: m.score || sets.map((s) => s.join("-")).join(" ") };
}
async function settleFoot(p, f) {
  const gh = f.gh, ga = f.ga;
  const extra = { h2p: gh - ga >= 2, a2p: ga - gh >= 2, csH: ga === 0, csA: gh === 0, ho15: gh >= 2, ao15: ga >= 2 };
  if (p.key in extra) return extra[p.key];
  if (p.key.startsWith("sc:")) {
    const d = await getDetails(f.id).catch(() => null);
    if (!d) return null;
    const goals = (d.events || []).filter((e) => e.type === "Goal" && !/own/i.test(e.detail || "") && !/missed/i.test(e.detail || "")).map((e) => e.player);
    const names = goals.length ? goals : (d.scorers || []).map((s) => s.player);
    if (!d.events?.length && !d.scorers) return null;
    return names.some((n) => sameName(n, p.player));
  }
  return wins(p.key, gh, ga);
}

async function settleLeg(l, date, idx, getAtp, old) {
  if (l.fid.startsWith("t")) {
    const atp = await getAtp();
    const id = l.fid.slice(1), m = atp.matches?.[id];
    if (m?.st === "W") return { status: "void" };
    if (!m || !(m.st === "F" || m.st === "R") || !m.w) return null;
    return settleTennis(l, m, atp.stats?.[id]) || (old ? { status: "void" } : null);
  }
  let f = idx.fixtures[l.fid];
  if (!f || !FINISHED.has(f.status)) f = ((await meta().get(`day:${date}`, { type: "json" }))?.fixtures || []).find((x) => String(x.id) === l.fid) || f;
  if (f && ["PST", "CANC", "ABD"].includes(f.status)) return { status: "void" };
  if (!f || !FINISHED.has(f.status) || f.gh == null) return null;
  const w = await settleFoot(l, f);
  if (w == null) return old ? { status: "void" } : null;
  return { status: w ? "won" : "lost", result: `${f.gh}-${f.ga}` };
}

export async function settleProposes(dates) {
  const idx = await loadIndex();
  let atp = null, changed = false;
  const getAtp = async () => (atp ||= await loadAtp());
  for (const date of dates) {
    const day = await getProposes(date);
    let dirty = false;
    const old = date < new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10);
    for (const p of day.list) {
      if (p.status !== "pending" || !p.legs) continue;
      for (const l of p.legs) {
        if (l.status !== "pending") continue;
        const r = await settleLeg(l, date, idx, getAtp, old);
        if (r) { Object.assign(l, r); dirty = true; }
      }
      const st = p.legs.map((l) => l.status);
      if (p.ladder) { if (!st.includes("pending")) p.status = st.includes("won") ? "won" : st.every((x) => x === "void") ? "void" : "lost"; }
      else if (st.includes("lost")) p.status = "lost";
      else if (st.every((x) => x === "void")) p.status = "void";
      else if (st.every((x) => x === "won" || x === "void")) {
        p.status = "won";
        const live = p.legs.filter((l) => l.status === "won");
        if (p.odd) p.odd = r2(live.reduce((s, l) => s * (l.odd || l.fair), 1));
        p.fair = r2(live.reduce((s, l) => s * (l.odd || l.fair), 1));
      }
      if (p.status !== "pending") dirty = true;
    }
    if (dirty) { await store().setJSON(date, day); changed = true; }
  }
  if (changed) await refreshProposesSummary();
}

export async function refreshProposesSummary() {
  const { blobs } = await store().list();
  // Chaque pari compte avec sa mise conseillée (% de bankroll) ; les paliers d'une échelle comptent comme des paris séparés.
  let n = 0, w = 0, staked = 0, profit = 0, oddSum = 0;
  const hist = [], days = [];
  for (const { key } of blobs) {
    if (key === "summary" || key < statsStart()) continue;
    const day = await store().get(key, { type: "json" });
    if (day) days.push({ ...day, date: day.date || key });
    for (const p of day?.list || []) {
      if (!p.legs) continue;
      const bets = p.ladder ? p.legs.map((l) => ({ st: l.status, odd: l.odd || l.fair, stake: l.stake || 0.5, label: l.market, match: l.match })) : [{ st: p.status, odd: p.odd || p.fair, stake: p.stake || 1, label: p.legs.map((l) => l.market).join(" + "), match: p.legs.map((l) => l.match).join(" + ") }];
      for (const b of bets) {
        if (b.st !== "won" && b.st !== "lost") continue;
        n++; staked += b.stake; oddSum += b.odd || 0;
        if (b.st === "won") { w++; profit += b.stake * (b.odd - 1); } else profit -= b.stake;
        hist.push({ date: key, match: b.match, market: b.label, odd: b.odd, stake: b.stake, status: b.st });
      }
    }
  }
  hist.sort((a, b) => b.date.localeCompare(a.date));
  await store().setJSON("summary", { t: Date.now(), since: statsStart(), paris: n, gagnes: w, reussite: n ? Math.round((w / n) * 100) : 0, roi: staked ? Math.round((profit / staked) * 1000) / 10 : 0, cote_moyenne: n ? Math.round((oddSum / n) * 100) / 100 : 0, forme: hist.slice(0, 10).map((x) => (x.status === "won" ? "V" : "P")).join(""), bankroll: Math.round(profit * 100) / 100, derniers: hist.slice(0, 30), ...resultsPage(days, statsStart()) });
}
export async function proposesSummary() { return (await store().get("summary", { type: "json" })) || null; }
