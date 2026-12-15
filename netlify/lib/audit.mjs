import { monitor } from "./monitor.mjs";
/* Agent d'analyse des « paris proposés » (lecture seule : ne modifie ni ne supprime aucun pari).
   Reprend chaque pari réglé depuis le départ des statistiques, le découpe par critère (sport, compétition, type de marché,
   tranche de cote, bookmaker, source de la cote, confiance, écart avec le marché, délai avant le match…) et compare :
   - la réussite réelle à la réussite annoncée par nos probabilités (calibration) ;
   - la réussite réelle au seuil de rentabilité imposé par la cote (1 / cote) ;
   - le rendement (mise conseillée et 1 unité par pari).
   Il en tire des constats écrits en français simple. */

const r1 = (x) => Math.round(x * 10) / 10;
const pc = (x) => r1(x * 100);

/** Transforme les journées stockées en une liste de paris réglés, un objet par pari (les paliers d'une échelle comptent à part). */
export function flatten(days, since = "") {
  const out = [];
  for (const day of days) {
    if (!day?.date || day.date < since) continue;
    for (const p of day.list || []) {
      if (!p.legs) continue;
      const items = p.ladder
        ? p.legs.map((l) => ({ p, legs: [l], st: l.status, odd: l.odd || l.fair, stake: l.stake || 0.5, prob: l.prob / 100 }))
        : [{ p, legs: p.legs, st: p.status, odd: p.odd || p.fair, stake: p.stake || 1, prob: (p.prob ?? 0) / 100 }];
      for (const it of items) {
        if (it.st !== "won" && it.st !== "lost") continue;
        const l0 = it.legs[0];
        const realOdd = it.legs.every((l) => l.odd);
        // consensus du marché connu et valable (certains anciens paris tennis ont un consensus enregistré à 0 ou 1 % par erreur)
        const mkt = it.legs.length === 1 && l0.market_pct > 1 && l0.market_pct < 100 ? l0.market_pct / 100 : null;
        const ko = l0.kickoff && /T\d{2}:/.test(String(l0.kickoff)) ? new Date(l0.kickoff).getTime() : null;
        out.push({
          version: p.modelVersion || null, beforeStart: Boolean(ko && p.at && p.at < ko), realPrice: Boolean(realOdd && (p.ladder ? l0.odd : p.odd)), date: day.date, won: it.st === "won", odd: it.odd, stake: it.stake, prob: it.prob,
          sport: it.legs.length > 1 ? "Combiné" : l0.sport || "?",
          league: it.legs.length > 1 ? "Combiné" : (l0.league || "?").split(" · ")[0],
          family: it.legs.length > 1 ? `Combiné de ${it.legs.length}` : family(l0),
          book: it.legs.length > 1 ? "Combiné" : l0.book || "aucun (cote mini)",
          source: realOdd ? (it.legs.some((l) => l.data === "marche") ? "consensus seul (sans stats)" : "vraie cote française") : "pas de cote : réglé à la cote juste",
          confiance: it.p.confiance || "?",
          ev: realOdd ? it.prob * it.odd : null,
          mkt, gap: mkt != null ? it.prob - mkt : null,
          mev: realOdd && mkt != null ? mkt * it.odd : null, // ce que la cote paie par rapport au consensus du marché
          single: !it.p.ladder && it.legs.length === 1, ladder: !!it.p.ladder,
          leadMin: ko && it.p.at ? Math.round((ko - it.p.at) / 60e3) : null,
          match: it.legs.map((l) => l.match).join(" + "), market: it.legs.map((l) => l.market).join(" + "),
        });
      }
    }
  }
  return out;
}

/** Famille de marché lisible à partir de la clé interne. */
export function family(l) {
  const k = String(l.key || "");
  if (l.sport === "Tennis") {
    if (/^t[12]$/.test(k)) return "Tennis · vainqueur";
    if (k.startsWith("fs")) return "Tennis · 1er set";
    if (k.startsWith("set")) return "Tennis · au moins un set";
    if (k.startsWith("ss:")) return "Tennis · score en sets";
    if (k.startsWith("tb:")) return "Tennis · tie-break";
    if (k.startsWith("go:")) return "Tennis · plus de X jeux";
    if (k.startsWith("gu:")) return "Tennis · moins de X jeux";
    if (/^h[12]:-/.test(k)) return "Tennis · handicap −";
    if (/^h[12]:\+/.test(k)) return "Tennis · handicap +";
    if (k.startsWith("ace")) return "Tennis · aces";
    return "Tennis · autre";
  }
  if (l.sport !== "NBA") return "Archives";
  return "NBA · " + (k.startsWith("spreads") ? "handicap" : k.startsWith("totals") ? "total" : "victoire");
}

/** Statistiques d'un groupe de paris. */
export function stats(list) {
  const n = list.length;
  if (!n) return { n: 0 };
  const w = list.filter((b) => b.won).length;
  const staked = list.reduce((s, b) => s + b.stake, 0);
  const profit = list.reduce((s, b) => s + (b.won ? b.stake * (b.odd - 1) : -b.stake), 0);
  const profit1 = list.reduce((s, b) => s + (b.won ? b.odd - 1 : -1), 0);
  const annonce = list.reduce((s, b) => s + b.prob, 0) / n;
  const seuil = list.reduce((s, b) => s + 1 / b.odd, 0) / n;
  const withMkt = list.filter((b) => b.mkt != null);
  return {
    n, gagnes: w, reussite: pc(w / n),
    annoncee: pc(annonce), // ce que nos probabilités promettaient
    seuil: pc(seuil), // réussite nécessaire pour ne pas perdre d'argent à ces cotes
    marche: withMkt.length ? pc(withMkt.reduce((s, b) => s + b.mkt, 0) / withMkt.length) : null,
    cote_moyenne: Math.round((list.reduce((s, b) => s + b.odd, 0) / n) * 100) / 100,
    rendement: staked ? pc(profit / staked) : 0, rendement_1u: pc(profit1 / n),
    bilan_mises: Math.round(profit * 100) / 100, bilan_1u: Math.round(profit1 * 100) / 100,
    // écart en nombre d'écarts-types entre réussite réelle et annoncée (au-delà de 2 : écart probablement réel, pas de la malchance)
    z: r1((w - list.reduce((s, b) => s + b.prob, 0)) / Math.sqrt(Math.max(1e-9, list.reduce((s, b) => s + b.prob * (1 - b.prob), 0)))),
  };
}

const band = (x, edges, fmt) => { for (let i = 0; i < edges.length - 1; i++) if (x >= edges[i] && x < edges[i + 1]) return fmt(edges[i], edges[i + 1]); return "hors tranches"; };
const f2 = (x) => String(x).replace(".", ",");

export const CUTS = {
  sport: (b) => b.sport,
  competition: (b) => b.league,
  marche: (b) => b.family,
  cote: (b) => band(b.odd, [1, 1.4, 1.6, 1.8, 2.1, 2.8, 99], (a, z) => (z === 99 ? `${f2(a)} et plus` : `${f2(a)} à ${f2(z)}`)),
  chances_annoncees: (b) => band(b.prob, [0, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 1.01], (a, z) => (z > 1 ? `${Math.round(a * 100)} % et plus` : `${Math.round(a * 100)} à ${Math.round(z * 100)} %`)),
  value_annoncee: (b) => (b.ev == null ? "sans cote réelle" : band(b.ev, [0, 0.98, 1, 1.03, 1.08, 9], (a, z) => (a === 0 ? "moins de 0,98 (pari perdant d'après nous-mêmes)" : z === 9 ? "+8 % et plus" : `${f2(a)} à ${f2(z)}`))),
  ecart_avec_le_marche: (b) => (b.gap == null ? "consensus inconnu" : band(b.gap, [-1, 0, 0.03, 0.06, 0.1, 1], (a, z) => (a === -1 ? "nous sous le marché" : z === 1 ? "+10 points et plus" : `+${Math.round(a * 100)} à +${Math.round(z * 100)} points`))),
  source_de_la_cote: (b) => b.source,
  bookmaker: (b) => b.book,
  confiance: (b) => b.confiance,
  mise: (b) => `${f2(b.stake)} %`,
  delai_avant_match: (b) => (b.leadMin == null ? "inconnu" : band(b.leadMin, [-1e9, 90, 360, 1440, 1e9], (a, z) => (a < 0 ? "moins de 1 h 30" : z === 1e9 ? "plus de 24 h" : a === 90 ? "1 h 30 à 6 h" : "6 h à 24 h"))),
  jour_de_la_semaine: (b) => ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"][new Date(b.date + "T12:00:00Z").getUTCDay()],
};

/** Analyse complète : bilan global (recalculé), tableau par critère, calibration et constats. */
export function audit(days, since = "") {
  const bets = flatten(days, since);
  const global = stats(bets);
  const tables = {};
  for (const [name, fn] of Object.entries(CUTS)) {
    const g = {};
    for (const b of bets) (g[fn(b)] ||= []).push(b);
    tables[name] = Object.entries(g).map(([k, l]) => ({ segment: k, ...stats(l) })).sort((a, b) => b.n - a.n);
  }
  const constats = findings(bets, global, tables);
  const test_retroactif = backtest(bets);
  const methodes = methodSearch(bets);
  return { t: Date.now(), since, suivi: monitor(bets), global, constats, test_retroactif, methodes, tables, paris: bets.map(({ match, market, date, odd, prob, mkt, ev, won, stake, source, book }) => ({ date, match, market, odd, chances: pc(prob), marche: mkt != null ? pc(mkt) : null, ev: ev != null ? Math.round(ev * 1000) / 1000 : null, mise: stake, source, book, gagne: won })) };
}

/** Constats en français simple, triés du plus important au moins important. */
export function findings(bets, g, tables) {
  const out = [];
  if (!g.n) return ["Aucun pari réglé pour l'instant."];
  out.push(`Bilan recalculé : ${g.n} paris, ${g.reussite} % de réussite pour un seuil de rentabilité de ${g.seuil} % à ces cotes (cote moyenne ${f2(g.cote_moyenne)}). Rendement ${g.rendement} % sur les mises conseillées, ${g.rendement_1u} % à 1 unité par pari.`);
  if (g.annoncee - g.reussite >= 3) out.push(`Nos probabilités sont trop optimistes : elles annonçaient ${g.annoncee} % de réussite en moyenne, on fait ${g.reussite} % (écart de ${r1(g.annoncee - g.reussite)} points${Math.abs(g.z) >= 2 ? ", trop grand pour être de la malchance" : ", à confirmer avec plus de paris"}).`);
  if (g.marche != null) out.push(`Le consensus des bookmakers (marge retirée) donnait ${g.marche} % en moyenne sur les paris où on le connaît. ${g.marche < g.annoncee ? "Nous étions plus optimistes que le marché" : "Nous étions en dessous du marché"} ; la réussite réelle (${g.reussite} %) est ${Math.abs(g.reussite - g.marche) < Math.abs(g.reussite - g.annoncee) ? "plus proche du marché que de nos chiffres : le marché avait raison" : "plus proche de nos chiffres"}.`);
  const min = Math.max(15, Math.round(g.n * 0.05));
  const big = Object.entries(tables).flatMap(([cut, rows]) => rows.filter((r) => r.n >= min).map((r) => ({ cut, ...r })));
  const losers = big.filter((r) => r.bilan_mises < 0).sort((a, b) => a.bilan_mises - b.bilan_mises).slice(0, 5);
  const winners = big.filter((r) => r.bilan_mises > 0 && r.cut !== "jour_de_la_semaine").sort((a, b) => b.bilan_mises - a.bilan_mises).slice(0, 5);
  for (const r of losers) out.push(`Perd : ${label(r.cut)} « ${r.segment} » — ${r.n} paris, ${r.reussite} % de réussite pour ${r.seuil} % nécessaires, rendement ${r.rendement} % (${f2(r.bilan_mises)} % de bankroll).`);
  for (const r of winners) out.push(`Gagne : ${label(r.cut)} « ${r.segment} » — ${r.n} paris, ${r.reussite} % de réussite pour ${r.seuil} % nécessaires, rendement +${r.rendement} %${r.n < 60 ? " (échantillon encore petit)" : ""}.`);
  const neg = tables.value_annoncee.find((r) => r.segment.startsWith("moins de 0,98"));
  if (neg?.n) out.push(`${neg.n} paris publiés avec une cote qui paie MOINS que nos propres chances (espérance sous 0,98) : par construction ils perdent de l'argent à long terme.`);
  const fair = tables.source_de_la_cote.find((r) => r.segment.startsWith("pas de cote"));
  if (fair?.n) out.push(`${fair.n} paris sans vraie cote, réglés à notre « cote juste » : ils ne peuvent au mieux que faire 0 % et perdent dès que nos chances sont surestimées (rendement constaté ${fair.rendement} %).`);
  return out;
}
const label = (cut) => ({ sport: "sport", competition: "compétition", marche: "marché", cote: "cote", chances_annoncees: "chances annoncées", value_annoncee: "espérance annoncée", ecart_avec_le_marche: "écart avec le marché", source_de_la_cote: "source de la cote", bookmaker: "bookmaker", confiance: "confiance", mise: "mise", delai_avant_match: "publication", jour_de_la_semaine: "jour" }[cut] || cut);

/* ---------- Test rétroactif de la stratégie « value contre le marché » (30/11/2026) ----------
   On garde, parmi les paris DÉJÀ publiés, ceux que la nouvelle règle aurait aussi publiés, et on les compte à mise plate (1 %).
   Limites : on ne voit pas les paris que la nouvelle règle aurait choisis à la place (ils n'ont pas été enregistrés),
   et choisir le seuil en regardant ces mêmes paris risque de flatter le résultat (sur-ajustement). Ce n'est PAS un résultat réel. */
// Règle appliquée dans proposes.mjs (méthode retenue le 30/11/2026) : simple avec vraie cote + consensus,
// cote ≥ consensus −6 %, cote 1,30-2,80, chances 55-88 %, vérification IA en confiance « moyenne ».
export const newRule = (b, seuil = 0.94, oMin = 1.3, oMax = 2.8) => b.single && !b.ladder && b.mev != null && b.mev >= seuil && b.odd >= oMin && b.odd <= oMax && b.prob >= 0.55 && b.prob <= 0.88 && b.confiance === "moyenne";
// Filtres de principe seulement (sans seuil de value) : vraie cote + consensus, simple, pas d'avis partagé, cote 1,40-2,20.
const basics = (b) => b.single && !b.ladder && b.mev != null && b.confiance !== "prudence" && b.odd >= 1.4 && b.odd <= 2.2;

export function backtest(bets) {
  const flat = (l) => l.map((b) => ({ ...b, stake: 1 }));
  const days = new Set(bets.map((b) => b.date)).size || 1;
  const row = (nom, l) => ({ regle: nom, ...stats(flat(l)), paris_par_jour: r1(l.length / days) });
  const known = bets.filter((b) => b.mev != null);
  const lignes = [
    row("Tous les paris publiés (mise plate 1 %)", bets),
    row("Méthode retenue : cote ≥ consensus −6 %, confiance moyenne, cote 1,30-2,80", bets.filter((b) => newRule(b))),
    row("Filtres de principe seuls (vraie cote + consensus, pas d'avis partagé, cote 1,40-2,20)", bets.filter(basics)),
    row("Variante : cote ≥ consensus −4 %", bets.filter((b) => newRule(b, 0.96))),
    row("Variante : cote ≥ consensus −2 %", bets.filter((b) => newRule(b, 0.98))),
    row("Variante : cote ≥ consensus", bets.filter((b) => newRule(b, 1.0))),
    
    row("Paris écartés par la méthode retenue", bets.filter((b) => !newRule(b))),
  ];
  const note = `Sur ${bets.length} paris, ${known.length} ont un consensus du marché enregistré : seuls ceux-là peuvent passer la règle. `
    + "Test sur des paris déjà publiés, pas un résultat réel : il ne voit pas les paris que la règle aurait choisis à la place, et un seuil choisi après coup flatte le résultat. "
    + "Avec moins de 300 paris à cote 1,6, un rendement entre -5 % et +5 % ne se distingue pas du hasard.";
  return { note, lignes };
}

/** Rapport en texte simple, pour le lire ou le copier sans outil. */
export function asText(r) {
  const L = [`Analyse des paris proposés depuis le ${r.since || "début"} (calculée le ${new Date(r.t).toLocaleString("fr-FR", { timeZone: "Europe/Paris" })})`, ""];
  for (const c of r.constats) L.push("- " + c);
  L.push("", "TEST RÉTROACTIF (pas un résultat réel)", r.test_retroactif.note);
  for (const x of r.test_retroactif.lignes) L.push(`- ${x.regle} : ${x.n || 0} paris (${x.paris_par_jour}/jour)${x.n ? `, réussite ${x.reussite} % pour ${x.seuil} % nécessaires, cote moyenne ${f2(x.cote_moyenne)}, rendement ${x.rendement} %, bilan ${f2(x.bilan_1u)} unités` : ""}`);
  if (r.methodes) L.push(searchText(r.methodes));
  for (const [cut, rows] of Object.entries(r.tables)) {
    L.push("", cut.toUpperCase().replace(/_/g, " "));
    for (const x of rows) L.push(`- ${x.segment} : ${x.n} paris, réussite ${x.reussite} % (annoncée ${x.annoncee} %, nécessaire ${x.seuil} %), rendement ${x.rendement} %`);
  }
  return L.join("\n");
}

/* ---------- Banc d'essai de méthodes (30/11/2026) ----------
   Des centaines de règles de sélection, construites en croisant des filtres simples et explicables
   (tranche de cote, value contre le marché, value selon nos chances, chances annoncées, confiance, source de la cote, marchés).
   Aucun filtre par championnat ou par jour : trop peu de paris, ce serait du hasard déguisé en méthode.
   Pour ne pas se tromper soi-même :
   - les paris sont coupés en deux périodes : APPRENTISSAGE (les plus anciens, ~60 %) et TEST (les plus récents) ;
   - les méthodes sont classées sur l'apprentissage seulement, puis on regarde ce qu'elles donnent sur le test, qu'elles n'ont jamais vu ;
   - classement par « rendement prudent » = rendement moins un écart-type (une méthode à 30 paris et +20 % pèse moins qu'une à 120 paris et +6 %) ;
   - au moins MIN_TRAIN paris sur l'apprentissage. */
const MIN_TRAIN = 30;
const FILTERS = {
  cote: [[1.3, 2.8, "cote 1,30-2,80"], [1.4, 2.2, "cote 1,40-2,20"], [1.5, 2.1, "cote 1,50-2,10"], [1.4, 1.8, "cote 1,40-1,80"], [1.3, 1.6, "cote 1,30-1,60"]],
  marche: [[null, "value marché : tout"], [0.94, "cote ≥ consensus −6 %"], [0.96, "cote ≥ consensus −4 %"], [0.98, "cote ≥ consensus −2 %"], [1.0, "cote ≥ consensus"]],
  nous: [[null, "nos chances : tout"], [0.98, "espérance ≥ 0,98"], [1.0, "espérance ≥ 1"], [1.03, "espérance ≥ 1,03"]],
  chances: [[0, 1, "chances : tout"], [0.55, 0.7, "chances 55-70 %"], [0.6, 0.8, "chances 60-80 %"]],
  confiance: [["tout", "confiance : tout"], ["sans_prudence", "sans avis partagé"], ["moyenne", "confiance moyenne seule"]],
  marches: [["tout", "tous marchés"], ["avec_reference", "sans aces"], ["NBA", "NBA seul"]],
};
const famOk = (b, m) => (m === "tout" ? true : m === "NBA" ? b.sport === "NBA" : !/aces/.test(b.family));
const confOk = (b, c) => (c === "tout" ? true : c === "sans_prudence" ? b.confiance !== "prudence" : b.confiance === "moyenne");

/** Toutes les méthodes : chacune est une liste de filtres et une fonction qui dit si un pari passe. */
export function methods() {
  const out = [];
  for (const [oMin, oMax, lc] of FILTERS.cote) for (const [mk, lm] of FILTERS.marche) for (const [ev, ln] of FILTERS.nous)
    for (const [pMin, pMax, lp] of FILTERS.chances) for (const [cf, lcf] of FILTERS.confiance) for (const [fam, lf] of FILTERS.marches) {
      out.push({
        nom: [lc, lm, ln, lp, lcf, lf].filter((x) => !/: tout|tous marchés/.test(x)).join(" · ") || "tous les paris",
        ok: (b) => b.single !== false && !b.ladder && b.odd >= oMin && b.odd <= oMax && (mk == null || (b.mev != null && b.mev >= mk)) && (ev == null || (b.ev != null && b.ev >= ev)) && b.prob >= pMin && b.prob <= pMax && confOk(b, cf) && famOk(b, fam),
      });
    }
  return out;
}

const flatStats = (l) => {
  const n = l.length;
  if (!n) return { n: 0, reussite: 0, rendement: 0, prudent: -100 };
     const suivi = monitor(bets);
  if (suivi.flags.length) out.push(`${suivi.flags.length} répétition${suivi.flags.length > 1 ? "s" : ""} exacte${suivi.flags.length > 1 ? "s" : ""} du même marché dans les 24 heures : elles doivent être vérifiées avant de servir de référence au modèle.`);
  if (suivi.matchFlags.length) out.push(`${suivi.matchFlags.length} rencontre${suivi.matchFlags.length > 1 ? "s" : ""} comporte${suivi.matchFlags.length > 1 ? "nt" : ""} plusieurs marchés rapprochés. Une seule sélection par rencontre est maintenant imposée à la publication.`);
  if (g.n < 200) out.push(`Échantillon encore court (${g.n} paris) : le rendement observé ne permet pas de conclure à une rentabilité durable. La règle doit être testée sur une période définie à l'avance.`);
  const r = l.map((b) => (b.won ? b.odd - 1 : -1)), m = r.reduce((s, x) => s + x, 0) / n;
  const sd = Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, n - 1));
  return { n, reussite: pc(l.filter((b) => b.won).length / n), cote: Math.round((l.reduce((s, b) => s + b.odd, 0) / n) * 100) / 100, rendement: pc(m), unites: Math.round(r.reduce((s, x) => s + x, 0) * 100) / 100, prudent: pc(m - sd / Math.sqrt(n)) };
};

/** Teste toutes les méthodes : classement sur l'apprentissage, vérification sur le test. */
export function methodSearch(bets, share = 0.6) {
  const days = [...new Set(bets.map((b) => b.date))].sort();
  const cut = days[Math.max(0, Math.floor(days.length * share) - 1)] || "";
  const train = bets.filter((b) => b.date <= cut), test = bets.filter((b) => b.date > cut);
  const all = methods().map((m) => ({ nom: m.nom, app: flatStats(train.filter(m.ok)), test: flatStats(test.filter(m.ok)), tout: flatStats(bets.filter(m.ok)) }));
  // Doublons (filtres différents, mêmes paris) : on garde le nom le plus court
  const seen = new Map();
  for (const m of all) { const k = `${m.tout.n}|${m.tout.unites}|${m.app.n}`; if (!seen.has(k) || seen.get(k).nom.length > m.nom.length) seen.set(k, m); }
  const uniq = [...seen.values()];
  const eligible = uniq.filter((m) => m.app.n >= MIN_TRAIN);
  const byPrudent = [...eligible].sort((a, b) => b.app.prudent - a.app.prudent);
  const byRaw = [...uniq].filter((m) => m.tout.n >= 10).sort((a, b) => b.tout.rendement - a.tout.rendement);
  const top = byPrudent.slice(0, 10);
  const positifs = eligible.filter((m) => m.app.rendement > 0);
  const confirmes = top.filter((m) => m.test.n >= 15 && m.test.rendement > 0);
  return {
    periode: { apprentissage: `${days[0] || "?"} → ${cut}`, test: `${days.find((d) => d > cut) || "?"} → ${days[days.length - 1] || "?"}`, paris_apprentissage: train.length, paris_test: test.length },
    nb_methodes_testees: all.length, nb_methodes_distinctes: uniq.length, nb_eligibles: eligible.length,
    reference: { nom: "tous les paris publiés (mise plate)", app: flatStats(train), test: flatStats(test), tout: flatStats(bets) },
    top10: top,
    meilleur_chiffre_brut: byRaw[0] || null,
    verdict: !top.length ? "Pas assez de paris pour classer les méthodes."
      : confirmes.length ? `${confirmes.length} des 10 meilleures méthodes sur l'apprentissage restent positives sur la période de test (au moins 15 paris). La première d'entre elles est la candidate à suivre, à confirmer sur les paris à venir.`
      : `Aucune des 10 meilleures méthodes sur l'apprentissage ne reste positive sur la période de test avec au moins 15 paris : les bons chiffres venaient surtout du hasard. ${positifs.length} méthodes sur ${eligible.length} étaient positives à l'apprentissage.`,
  };
}

export function searchText(s) {
  const f = (x) => (x.n ? `${x.n} paris, ${x.reussite} %, cote ${f2(x.cote)}, rendement ${x.rendement > 0 ? "+" : ""}${x.rendement} %` : "0 pari");
  const L = ["", "BANC D'ESSAI DES MÉTHODES (mise plate 1 unité, pas des résultats réels)",
    `${s.nb_methodes_testees} méthodes testées (${s.nb_methodes_distinctes} distinctes, ${s.nb_eligibles} avec au moins ${MIN_TRAIN} paris en apprentissage).`,
    `Apprentissage : ${s.periode.apprentissage} (${s.periode.paris_apprentissage} paris). Test : ${s.periode.test} (${s.periode.paris_test} paris).`,
    `Référence (tous les paris) — apprentissage : ${f(s.reference.app)} | test : ${f(s.reference.test)}`, "",
    "TOP 10 (classées sur l'apprentissage par rendement prudent, puis vérifiées sur le test) :"];
  s.top10.forEach((m, i) => L.push(`${i + 1}. ${m.nom}\n   apprentissage : ${f(m.app)} (prudent ${m.app.prudent} %)\n   TEST : ${f(m.test)}\n   ensemble : ${f(m.tout)}`));
  if (s.meilleur_chiffre_brut) L.push("", `Meilleur chiffre brut sur les ${s.reference.tout.n} paris (au moins 10 paris) : ${s.meilleur_chiffre_brut.nom} — ${f(s.meilleur_chiffre_brut.tout)} ; sur le test : ${f(s.meilleur_chiffre_brut.test)}`);
  L.push("", "VERDICT : " + s.verdict);
  return L.join("\n");
}

/* ---------- Page « Nos résultats » : période de simulation et compteur réel de la méthode ----------
   SIMULATION : parmi les paris réellement publiés avant la mise en service de la méthode (METHOD_START), ceux que la méthode
   aurait gardés, comptés à mise plate de 1 %. Choisie après coup sur ces mêmes paris : présentée comme telle, jamais mêlée au réel.
   RÉEL : tous les paris publiés depuis la mise en service (ils suivent la méthode), à mise plate. */
export const methodStart = () => (/^\d{4}-\d{2}-\d{2}$/.test(process.env.METHOD_START || "") ? process.env.METHOD_START : "2026-12-01");
const pub = (l) => { const s = stats(l.map((b) => ({ ...b, stake: 1 }))); return { paris: s.n || 0, gagnes: s.gagnes || 0, reussite: s.reussite || 0, rendement: s.rendement || 0, unites: s.bilan_1u || 0, cote_moyenne: s.cote_moyenne || 0 }; };
const line = (b) => ({ date: b.date, match: b.match, market: b.market, odd: b.odd, book: b.book && !/aucun|combiné/i.test(b.book) ? b.book : null, status: b.won ? "won" : "lost" });
export function resultsPage(days, since = "") {
  const start = methodStart(), bets = flatten(days, since);
  const before = bets.filter((b) => b.date < start), after = bets.filter((b) => b.date >= start);
  const sim = before.filter((b) => newRule(b));
  const dates = before.map((b) => b.date).sort();
  return {
    simulation: { du: dates[0] || null, au: dates[dates.length - 1] || null, publies: before.length, ...pub(sim), paris_liste: sim.sort((a, b) => b.date.localeCompare(a.date)).map(line) },
    methode: { depuis: start, ...pub(after), derniers: after.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30).map(line) },
  };
}
