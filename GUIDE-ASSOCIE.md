# Guide pour Adrien : modifier le site avec ChatGPT

Benjamin travaille avec Claude, toi avec ChatGPT (Codex). Vous modifiez le même code, ici sur GitHub. Règle d'or : **personne ne modifie le site en ligne seul**. Chaque changement est proposé (une « PR »), l'autre le relit et le valide, puis il part en ligne.

Les règles complètes sont dans [AGENTS.md](AGENTS.md). ChatGPT les lit tout seul.

## 1. Une seule fois : rejoindre le dépôt

1. Crée un compte sur https://github.com si tu n'en as pas, et envoie ton identifiant GitHub à Benjamin.
2. Benjamin t'invite. Tu reçois un e-mail de GitHub : clique **View invitation**, puis **Accept invitation**.
3. Tu vois maintenant le dépôt `benjaminjerome14800-cmyk/tribune-privee`.

## 2. Une seule fois : brancher GitHub dans ChatGPT

1. Va sur https://chatgpt.com/codex (inclus dans ChatGPT Plus).
2. Clique **Connect to GitHub** et connecte ton compte GitHub.
3. GitHub propose d'installer l'application **ChatGPT Codex Connector**. Comme le dépôt appartient à Benjamin, ta demande lui est envoyée : **Benjamin doit l'accepter** (voir plus bas).
4. Dans Codex, crée un environnement pour le dépôt `tribune-privee` (les réglages par défaut suffisent).

## 3. Faire une modification

1. Dans Codex, choisis le dépôt `tribune-privee`, branche `main`.
2. Décris ce que tu veux en français, comme à un développeur. Exemple : « Sur la page Nos résultats, ajoute le nombre de paris gagnés de la semaine. Respecte AGENTS.md. »
3. Codex travaille puis montre ses changements. Relis le résumé, demande des corrections si besoin.
4. Clique **Create PR** (ou « Créer une PR »). La PR apparaît sur GitHub, onglet **Pull requests**.
5. Préviens Benjamin. Netlify publie un **aperçu** de la PR (lien « Deploy Preview » dans la PR) : c'est le site avec ta modif, sans toucher au vrai site.

Ne fusionne pas ta propre PR : c'est Benjamin qui la valide.

## 4. Valider une PR de Benjamin

Les PR de Benjamin (faites avec Claude) apparaissent à son nom.

1. Sur GitHub, onglet **Pull requests**, ouvre la PR.
2. Lis la description, et ouvre le lien **Deploy Preview** pour voir le résultat.
3. Vérifie que la coche verte « Tests » est bien là.
4. Onglet **Files changed**, bouton **Review changes** (ou « Submit review ») :
   - **Approve** si c'est bon ;
   - **Request changes** avec un commentaire sinon.
5. Si c'est validé, clique **Squash and merge** puis **Confirm**. Netlify met le site à jour en une ou deux minutes.

Astuce : dans Codex, tu peux demander « Relis la PR n° X du dépôt tribune-privee et dis-moi si elle respecte AGENTS.md ».

## 5. Ce que tu ne peux pas faire (et c'est normal)

- Les **variables Netlify** (clés d'API, codes admin) : c'est Benjamin qui les gère. Demande-lui si une modif en a besoin.
- Ne jamais coller une clé ou un code secret dans ChatGPT, dans le code ou dans une PR.

## En cas de problème

- Le site est cassé après une fusion : préviens Benjamin. Dans Netlify, il peut remettre en ligne la version d'avant en un clic (Deploys, puis **Publish deploy** sur l'ancienne version).
- Deux PR touchent les mêmes fichiers : on fusionne la première, puis on demande à l'IA de mettre la seconde à jour depuis `main`.
