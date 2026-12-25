# Jeu Décisif

Site d'analyses statistiques du tennis ATP et de la NBA, avec un espace membres payant (« Nos paris proposés »).
Hébergé sur Netlify : une page unique (`public/`), des fonctions serverless (`netlify/functions/`) et le stockage Netlify Blobs. Pas de base de données.

## Ce que voit qui

| Qui | Accès |
|---|---|
| Visiteur | Accueil avec **le pari gratuit du jour** (au plus un match et un joueur NBA à environ 75 % de chances avec une vraie cote à 1,50 ou plus ; à défaut, le premier pari publié), matchs de tennis du jour, tournois, scores NBA, classements, jeu responsable, mentions légales et CGV. **Aucune statistique de résultats** : le bilan est partagé sur les réseaux |
| Membre (code personnel) | En plus : les paris proposés du jour, leurs analyses, les notifications. Un code = un appareil à la fois, filigrane avec le code sur l'écran |
| Admin | En plus : page « Bilan des paris » (statistiques, `/api/nba?r=bilan` et `/api/bets` réservés aux admins), page Admin (codes, paris, captures, agent communication) et diagnostic `/api/health` |

## Mise en ligne

Le site se déploie depuis GitHub : chaque fusion dans `main` est publiée par Netlify. Une pull request donne un aperçu Netlify à vérifier avant de fusionner.

Avant la première mise en ligne publique, régler les variables ci-dessous dans **Netlify → Site configuration → Environment variables**.

### Variables obligatoires

| Variable | Rôle |
|---|---|
| `SESSION_SECRET` | 32 caractères au hasard minimum. Sans elle, personne ne peut se connecter (la partie publique marche quand même). La changer déconnecte tout le monde |
| `ADMIN_CODES` | codes admin séparés par une virgule, **12 caractères minimum chacun** (les plus courts sont ignorés). Retirer un code coupe aussitôt les sessions ouvertes avec lui |

### Variables utiles

| Variable | Rôle |
|---|---|
| `SITE_CODE` | code commun facultatif qui donne l'accès membre sans limite d'appareil. **Vide par défaut, à laisser vide en production** (12 caractères minimum s'il est utilisé). Ne donne jamais l'accès admin |
| `SITE_URL` | adresse publique du site, `https://jeudecisif.com`, utilisée dans les publications Telegram et X |
| `TELEGRAM_URL` | lien affiché sur « Obtenir mon code » |
| `VIP_PRICE` | prix affiché sur l'offre, par exemple `14,90 €` |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | publication automatique sur un canal Telegram |
| `TELEGRAM_VIP` | `1` seulement si le canal Telegram est **réservé aux abonnés** : les paris y sont alors publiés en entier. Sinon (par défaut) le canal ne reçoit qu'une accroche sans sélection ni cote, puis le résultat |
| `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`, `X_ACCESS_SECRET` | publication sur X (programme du matin et bilan du soir) |
| `X_POST_BETS` | `1` pour publier aussi chaque pari et chaque résultat sur X (désactivé par défaut : X facture chaque post avec lien) |
| `AI_BUDGET_USD` | budget IA mensuel, 5,5 $ par défaut |
| `AGENT_DAILY` | analyses IA nouvelles par membre et par jour, 10 par défaut |
| `STATS_START` | date de départ des statistiques publiques (AAAA-MM-JJ) |

## Sources et configuration économique

Pour démarrer, laisser ESPN actif et renseigner `ODDS_API_KEY`. Ajouter `BALLDONTLIE_KEY` pour la forme NBA et les blessures et `GROQ_API_KEY` pour les analyses rédigées. Les clés restent côté serveur. Vérifier les droits d’exploitation et de redistribution avant usage commercial, en particulier pour les flux publics ESPN sans garantie de disponibilité.

| Service | Configuration et couverture |
|---|---|
| ESPN | Sans clé. [Tennis](https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard) ATP/WTA, résultats, classement, Elo par surface et tableaux de tournois. `TENNIS_ESPN=off` désactive cette collecte. [NBA](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) pour les matchs, le direct et les scores, [classement](https://site.api.espn.com/apis/v2/sports/basketball/nba/standings) pour les conférences et moyennes de points. |
| [BALLDONTLIE NBA](https://nba.balldontlie.io/) | `BALLDONTLIE_KEY` facultative. ALL-STAR (9,99 $/mois) fournit Games, Game Player Stats et Player Injuries. ESPN fournit le classement et reste utilisable sans clé. |
| [BALLDONTLIE ATP](https://atp.balldontlie.io/) | Avec `ATP_BDL=1` et la même `BALLDONTLIE_KEY`, GOAT (39,99 $/mois) fournit matchs, statistiques, face-à-face et cotes ATP. Le site ignore alors le cache ATP de The Odds API et ne lui demande aucune cote ATP. |
| [The Odds API](https://the-odds-api.com/) | `ODDS_API_KEY`, offre Starter gratuite de 500 crédits mensuels. Cotes françaises NBA et WTA, ainsi que ATP si le connecteur ATP BALLDONTLIE est désactivé. Les visiteurs lisent uniquement le cache Blobs. |
| [OddsPapi](https://oddspapi.io/en/pricing) | `ODDSPAPI_KEY` facultative pour les cotes ATP complémentaires. Offre gratuite de 250 requêtes par mois, plafonds internes `ODDSPAPI_DAILY=7` et `ODDSPAPI_MONTHLY=240`. |
| Tennis Abstract | Secours historique facultatif via les fichiers de Jeff Sackmann. Désactivé par défaut. `TENNIS_ARCHIVES=1` uniquement pour un usage compatible avec la licence CC BY-NC-SA 4.0. |
| IA | `GROQ_API_KEY` facultative avec quota gratuit. `ANTHROPIC_API_KEY` facultative et facturée à l’usage, prioritaire si configurée. Sans clé IA, les analyses à la demande sont indisponibles et le générateur publie des justifications chiffrées. Retirer une ancienne valeur de `CONF_ONLY` pour ce mode. Avec IA, la confiance attendue par défaut est « moyenne ». |

Le calendrier NBA utilise le jour de Paris, y compris après minuit. Le cache dure 90 secondes pour aujourd’hui, 30 minutes pour hier et demain et 3 heures pour le classement. Une panne est signalée et le dernier relevé disponible reste consultable.

### Projection NBA

- Après cinq matchs par équipe, la base ESPN de chaque équipe est la moyenne de ses points marqués et des points encaissés par son adversaire.
- Sur les dix derniers matchs terminés dans les 45 jours précédents, `/v1/stats` donne les points et minutes par apparition des trois meilleurs marqueurs. Pour chaque équipe, les possessions estimées valent `FGA + 0,44 × FTA − rebonds offensifs + pertes de balle`. Le rythme est ramené à 48 minutes, prolongations comprises dans la durée. Les ratings offensif et défensif valent respectivement les points marqués et encaissés pour 100 possessions estimées.
- Avec cinq matchs évaluables de chaque côté, la forme en points vaut `(rating offensif + rating défensif adverse) × rythme moyen / 200`. À défaut de ratings suffisants, le calcul reprend la formule ESPN sur les scores récents si chaque équipe a joué au moins cinq matchs. La projection ajoute à la base 40 % de la différence entre forme et base, différence bornée à ±15 points. Si une seule estimation existe, elle est utilisée seule.
- Un match la veille coûte 1,5 point. Pour un joueur absent (`Out`), la réduction vaut `min(5, max(0, points par match − 10) × 0,22)`. Elle est divisée par deux pour `Doubtful`, annulée pour un titulaire confirmé et plafonnée à 8 points au total par équipe. L’IA reçoit la forme, le repos, les blessures et le score corrigé.
- Le vainqueur et le handicap utilisent la différence de scores corrigée de la ligne, le total utilise la somme moins la ligne. Pour l’avantage signé de chaque sélection, la probabilité indicative vaut `1 / (1 + exp(−avantage / échelle))`, avec une échelle de 8 points pour les écarts et 11 pour les totaux. Elle est moyennée à parts égales avec la probabilité du marché hors marge.

Les requêtes NBA sont limitées à 58 par minute glissante **par instance**. En cas de saturation, le calcul utilise les données disponibles. Blobs conserve les statistiques des matchs terminés 24 h, les blessures 10 min et les refus 401/403 des routes GOAT facultatives 24 h par clé et par route, tous paramètres confondus.

Les propositions ATP et NBA exigent une cote française et une référence de marché hors marge. Les cotes américaines de BALLDONTLIE seules ne permettent donc pas de publier une proposition ATP. Sans données suffisantes ou sans cote récente, il peut ne rien publier. Le règlement inclut les prolongations et rembourse les égalités sur la ligne et les rencontres annulées ou reportées. Le bilan public est recalculé sur le tennis et la NBA, sans effacer les anciens Blobs. Seuls les membres ont accès aux propositions en attente.

## Paiement (Stripe)

Aucun coût fixe : Stripe prend une commission par paiement, rien d'autre. Pas de clé secrète Stripe sur le site.

- Le bouton « S'abonner » ouvre le lien de paiement Stripe (`STRIPE_PAYMENT_LINK`, https://buy.stripe.com/...).
- Après paiement, Stripe renvoie l'acheteur sur `/?paiement={CHECKOUT_SESSION_ID}` : la page « Merci » affiche son code d'accès personnel et le connecte.
- Le webhook `/api/stripe-webhook` (clé `STRIPE_WEBHOOK_SECRET`, whsec_...) reçoit `checkout.session.completed` (code créé), `invoice.paid` (code prolongé jusqu'à la fin du mois payé + 2 jours) et `customer.subscription.deleted` (code arrêté).
- `STRIPE_PORTAL_URL` (https://billing.stripe.com/p/login/...) : lien « Gérer ou résilier mon abonnement ».
- `STRIPE_PAIEMENT_UNIQUE=1` si le lien Stripe est un achat unique de 30 jours au lieu d'un abonnement (textes et CGV s'adaptent).
- Sans `STRIPE_PAYMENT_LINK`, le site garde l'ancien parcours (code envoyé à la main, Telegram).

## Tâches planifiées

| Tâche | Rythme |
|---|---|
| `odds-cron` | NBA à 0 h 48, 2 h 48, 16 h 48 et 22 h 48 UTC, plus 19 h 48 UTC sauf lundi et jeudi avec ATP BALLDONTLIE actif. Tennis à 6 h 48 UTC |
| `proposes-cron` | Toutes les 30 minutes, y compris la nuit |
| `results-cron` | Règlement toutes les 30 minutes, reprise des cinq jours précédents |
| `tennis-cron` | Toutes les 15 minutes de 6 h à 23 h UTC |
| `tennis-ai-cron` | Une fois par heure de 6 h à 22 h UTC |
| `com-cron` | Telegram et X une fois par heure de 7 h à 22 h UTC |
| `audit-cron` | Lundi à 7 h UTC |

Les horaires sont déclarés dans les exports `config.schedule` des fonctions. Pour limiter les crédits Netlify, la NBA est actualisée à la demande et pendant les traitements, sans tâche dédiée au direct.

The Odds API utilise uniquement la région `fr`. Les créneaux NBA couvrent la fin d’après-midi, la soirée et la nuit à Paris (UTC+1 en hiver, UTC+2 en été). Un relevé est sauté si le calendrier disponible ne prévoit aucun coup d’envoi dans les 12 h. Chaque relevé NBA coûte 3 crédits (`basketball_nba`, marchés `h2h,spreads,totals`). La WTA coûte au plus 1 crédit par jour pour un seul tournoi actif (`h2h`).

Avec ATP BALLDONTLIE, 31 jours contiennent au moins quatre lundis et quatre jeudis. Au maximum, **147 relevés NBA** (5 × 31 − 8) coûtent 441 crédits. Avec 31 relevés WTA, cela donne **472 crédits sur 500**, hors appels externes. Sans ATP BALLDONTLIE, quatre relevés NBA par jour et deux tournois ATP actifs au maximum en plus de la WTA donnent `31 × (4 × 3 + 2 + 1) = 465` crédits. Les cotes expirent après 12 heures. Le diagnostic admin `/api/health` indique le dernier quota connu.

## Sécurité en place

- Sessions signées (HMAC), cookies `HttpOnly`, `Secure`, `SameSite=Strict`, gardées 90 jours (400 pour les admins) et prolongées à chaque visite.
- 10 codes faux par IP sur 15 minutes, puis blocage.
- Un code membre = un appareil ; plus de 3 changements d'appareil en 7 jours le signalent « partage ? » dans Admin.
- Notifications coupées dès qu'un code expire ou est révoqué.
- Les paris en attente ne sont jamais publiés en clair sur un canal public, sauf le pari gratuit du jour (`offert`, à défaut le premier publié de la journée, `/api/nba?r=gratuit`).
- En-têtes de sécurité (CSP, HSTS) dans `netlify.toml`. Polices hébergées sur le site.

## Tests

```
npm install
npm test
```

## Structure

- `public/` : la page (`index.html`, `app.js`, `style.css`), les polices, le service worker des notifications.
- `netlify/functions/` : l'API (`/api/...`) et les tâches planifiées (`*-cron.mjs`).
- `netlify/lib/` : le code partagé (modèles tennis et NBA, cotes, IA, communication, notifications).
- `tests/` : tests de sécurité, Stripe, audit, NBA et tennis.

## Accès admin et mot de passe oublié

- **Connexion unique** : tout le monde (abonnés et admins) se connecte avec son e-mail et son mot de passe.
- **Admins** : les e-mails de `ADMIN_EMAILS` (Netlify) sont admins d’office. Les autres sont ajoutés depuis la page Admin → « Admins » : si la personne a déjà un compte, elle devient admin ; sinon elle reçoit un e-mail l’invitant à créer son compte avec cette adresse. Session admin de 400 jours renouvelée à chaque visite, accès retirable.
- **Paris réservés aux abonnés** : un compte gratuit ne voit pas les paris (`guard(req, "vip")` exige un abonnement ou le rôle admin).
- **Mot de passe oublié** : lien envoyé par Resend depuis `FROM_EMAIL` (domaine jeudecisif.com vérifié). Un admin peut aussi créer un lien de réinitialisation depuis la page Admin.
