# Tribune Privée

Site d'analyse foot et tennis, 100 % gratuit à faire tourner.

## Pages

- **Rapport IA du jour** (page d'accueil) : publié automatiquement par l'agent IA toutes les 10 minutes en journée — cotes d'avant-match, probabilités du modèle, écarts de cote, buteurs avec des chances ce soir, tennis.

- **Direct** : matchs du jour, scores et minute de jeu, logos.
- **Analyse du jour** : bilan d'une journée (hier par défaut) : buts par match, +2,5 buts, les deux équipes marquent, domicile/nul/extérieur, remontées, joueurs du jour, stats de chaque match.
- **Classements** : général, domicile et extérieur, avec forme et tendances de buts.
- **Équipes** : fiche complète (domicile vs extérieur, profil de jeu tirs/possession/xG, mi-temps, derniers et prochains matchs, effectif avec notes).
- **Joueurs** : buteurs, passeurs, meilleures notes ; fiche joueur avec domicile vs extérieur et forme récente.
- **Tennis** : classement ATP/WTA, % de victoires par surface, service, derniers matchs, comparateur face-à-face.
- **Paris du moment** (Safe / Medium / Fun), **Résultats**, **Jeu responsable**, **Admin**.

## Comment les stats restent gratuites

Le plan gratuit d'API-Football refuse la saison en cours, mais accepte les matchs par date. Le site récupère donc la saison jour par jour, puis le détail de chaque match, et calcule lui-même toutes les statistiques.

- Le plan gratuit ne donne accès qu'aux matchs de la veille au lendemain. La base démarre donc à la date de mise en ligne et s'enrichit chaque jour (matchs de la veille + stats détaillées).
- Les classements et fiches équipes couvrent toute la saison grâce à football-data.org (gratuit, 12 grands championnats).
- Les stats individuelles des joueurs (notes, tirs, passes) s'accumulent jour après jour via API-Football.
- Le Direct se rafraîchit toutes les 30 minutes pendant les matchs, toutes les 3 heures sinon.

Tennis : le site essaie les fichiers publics de Jeff Sackmann (Tennis Abstract, CC BY-NC-SA 4.0, non commercial). Si la source ne répond pas, les fiches joueurs se saisissent dans l'onglet Admin.

## Mise à jour du site

Dans Netlify, sur la page du projet, glisse ce dossier `tribune` dans le cadre « Drop a folder ».

## Réglages (Netlify → Environment variables)

| Variable | Rôle |
|---|---|
| `API_FOOTBALL_KEY` | clé API-Football (obligatoire) : Direct, analyse du jour, stats de match, joueurs |
| `FOOTBALL_DATA_KEY` | clé gratuite football-data.org : classements et fiches équipes sur toute la saison |
| `GROQ_API_KEY` | clé gratuite console.groq.com : agent IA qui analyse les statistiques du site |
| `BALLDONTLIE_KEY` | clé gratuite balldontlie.io : classement officiel ATP/WTA et calendrier des tournois |
| `SESSION_SECRET` | longue suite de caractères au hasard, 32 minimum (pour la connexion admin) |
| `ADMIN_CODES` | codes admin séparés par une virgule |
| `LEAGUES` | championnats suivis, par défaut `61,39,140,135,78,2` (Ligue 1, Premier League, LaLiga, Serie A, Bundesliga, Ligue des champions). Moins de championnats = base construite plus vite |
| `LIVE_REFRESH_SECONDS` | rafraîchissement du Direct pendant les matchs, `1800` par défaut |
| `SHOW_MEDIA` | `false` pour masquer logos et photos |
| `SITE_CODE` | code d'accès du site (par défaut celui choisi : bistoufadams24). Le changer ici déconnecte tout le monde |
| `ACCESS_MODE` | `open` pour rouvrir le site sans code |
