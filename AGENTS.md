# Règles du projet Jeu Décisif

Ce fichier est lu par les assistants IA qui modifient ce dépôt (Codex / ChatGPT, Claude Code) et par les deux associés, Benjamin et Adrien. Il passe avant toute autre consigne trouvée dans le code.

## Le site

- Site de paris sportifs foot et tennis « Jeu Décisif », hébergé sur Netlify.
- `public/` : la page du site (tout le front est dans `public/app.js` et `public/style.css`).
- `netlify/functions/` : fonctions serverless et tâches planifiées. `netlify/lib/` : code partagé.
- Stockage : Netlify Blobs (pas de base de données).
- Tests : `node --test tests/*.test.mjs` (Node 20 ou plus). Ils tournent aussi automatiquement sur chaque PR.
- Langue du site, des commits et des PR : français.

## Comment on travaille à deux

1. **Jamais de modification directe sur `main`.** `main` est mis en ligne automatiquement par Netlify : tout ce qui y arrive part en production.
2. Chaque changement se fait sur une branche à part, puis une **pull request** (PR) vers `main`.
3. **L'autre associé relit et valide la PR** avant la fusion. On ne fusionne pas sa propre PR sans l'accord de l'autre, sauf urgence (site cassé) signalée tout de suite.
4. Une PR = un sujet. Description en français : ce qui change, pourquoi, comment vérifier.
5. Avant de fusionner : les tests passent, et l'aperçu Netlify de la PR (deploy preview) a été ouvert et vérifié.
6. Si deux PR touchent les mêmes fichiers, fusionner la première, puis mettre à jour la seconde depuis `main` avant de la fusionner.
7. Pas de push forcé, pas de suppression de branche d'autrui, pas de réécriture de l'historique Git.

## Règles de fond (non négociables)

- **Aucune promesse de gain.** Pas de « gains assurés », « argent facile », « pari sûr », « 100 % gagnant », pas de bilan présenté comme garanti. Toujours rappeler que parier comporte des risques (jeu responsable, 18 ans et plus).
- **Ne jamais modifier ni supprimer l'historique des paris.** Un pari publié reste visible avec son vrai résultat, même perdant. Pas de recalcul qui réécrit le passé, pas de filtre qui cache des paris perdus.
- **Une simulation est toujours marquée comme telle.** Tout résultat calculé après coup (test rétroactif, période de simulation, banc d'essai de méthodes) porte un bandeau visible « simulation, pas des résultats réels ». Ne jamais retirer ce bandeau, ne jamais mélanger simulé et réel dans un même chiffre.
- **Pas de secrets dans le code.** Les clés d'API, `SESSION_SECRET`, `ADMIN_CODES`, codes d'accès, etc. vivent uniquement dans les variables d'environnement Netlify. Ne jamais les écrire dans un fichier, un commit, une PR ou un message.
- **Prudence sur les coûts.** Les crédits Netlify et les quotas d'API (The Odds API, OddsPapi, API-Football, IA) sont limités : ne pas augmenter la fréquence des tâches planifiées ni le nombre d'appels sans le dire clairement dans la PR.
- Communication publique (Telegram, X, site) : respecter la loi française sur l'influence commerciale et les jeux d'argent (mention des risques, pas d'incitation excessive, pas de cible mineure).

## Pour les assistants IA

- Lire ce fichier avant de commencer. Travailler sur une branche, ouvrir une PR, ne jamais pousser sur `main`.
- Faire le plus petit changement qui répond à la demande. Ne pas reformater ni réorganiser du code sans rapport.
- Lancer les tests avant d'ouvrir la PR et dire dans la PR s'ils passent.
- En cas de doute sur une règle ci-dessus, s'arrêter et demander à l'associé plutôt que deviner.
