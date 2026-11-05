/* Paris gagnants joués avant le lancement du site, avec leur capture (montants masqués).
   Ils sont affichés à part et ne comptent pas dans les statistiques, qui ne portent que sur les paris publiés à l'avance sur le site. */
export const HISTORY = [
  { id: "h1", date: "2026-11-04", sport: "Tennis", cat: "safe", book: "Betclic", match: "Buse – Medvedev", bet: "Victoire Ignacio Buse", odds: 1.75, proofs: ["/api/proof?h=bc-buse"] },
  { id: "h2", date: "2026-11-03", sport: "Foot", cat: "medium", book: "Betclic", match: "Atlético Madrid – Bayern · Villarreal – PSG", bet: "Combiné : Bayern gagne + PSG gagne", odds: 2.95, proofs: ["/api/proof?h=bc-bayern-psg", "/api/proof?h=bc-bayern-psg-encours"] },
  { id: "h3", date: "2026-11-03", sport: "Tennis", cat: "fun", book: "Betclic", match: "Djokovic – Vacherot", bet: "Victoire Novak Djokovic", odds: 7.0, proofs: ["/api/proof?h=bc-djokovic"] },
  { id: "h4", date: "2026-10-29", sport: "Multi", cat: "fun", book: "PMU", match: "Parks – Birrell · Timofeeva – Sun · New York City – Atlanta", bet: "Combiné : Parks gagne + Sun gagne + Atlanta marque", odds: 7.65, proofs: ["/api/proof?h=pmu-2026-10-29"] },
  { id: "h5", date: "2026-10-28", sport: "Tennis", cat: "fun", book: "PMU", match: "Bucsa – Joint · Rakhimova – Alexandrova · Sasnovich – Shnaider", bet: "Combiné : plus de 2,5 sets dans les trois matchs", odds: 12.38, proofs: ["/api/proof?h=pmu-2026-10-28"] },
  { id: "h6", date: "2026-10-25", sport: "Foot", cat: "fun", book: "Betclic", match: "Barcelone – Real Madrid", bet: "Real Madrid gagne + Mbappé buteur", odds: 4.4, proofs: ["/api/proof?h=bc-mycombi-barca"] },
  { id: "h7", date: "2026-10-14", sport: "Foot", cat: "medium", book: "Betclic", match: "Roma – Real Madrid", bet: "Victoire Real Madrid", odds: 2.9, proofs: ["/api/proof?h=bc-roma-real-290"] },
  { id: "h8", date: "2026-10-14", sport: "Foot", cat: "fun", book: "Betclic", match: "Roma – Real Madrid", bet: "Victoire Real Madrid", odds: 4.7, proofs: ["/api/proof?h=bc-roma-real-470"] },
  { id: "h9", date: "2026-10-14", sport: "Foot", cat: "fun", book: "Betclic", match: "Manchester City – PSG · Roma – Real Madrid", bet: "Combiné : PSG gagne + Real Madrid gagne", odds: 5.95, proofs: ["/api/proof?h=bc-psg-real-combi"] },
];
