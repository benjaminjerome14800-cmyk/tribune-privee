# Jeu Décisif

Site d'analyses statistiques du tennis ATP et de la NBA, avec un espace membres payant (« Nos paris proposés »).
Hébergé sur Netlify : une page unique (`public/`), des fonctions serverless (`netlify/functions/`) et le stockage Netlify Blobs. Pas de base de données.

## Ce que voit qui

| Qui | Accès |
|---|---|
| Visiteur | Accueil, matchs de tennis du jour, tournois, scores NBA en direct, classements, **tous les résultats passés** (gagnés et perdus), jeu responsable, mentions légales et CGV |
| Membre (code personnel) | En plus : les paris proposés du jour, leurs analyses, les notifications. Un code = un appareil à la fois, filigrane avec le code sur l'écran |
| Admin | En plus : page Admin (codes, paris, captures, agent communication) et diagnostic `/api/health` |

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

Pour démarrer, laisser ESPN actif et renseigner `ODDS_API_KEY`. Ajouter `BALLDONTLIE_KEY` pour le secours NBA et `GROQ_API_KEY` pour les analyses rédigées. Les clés restent côté serveur. Vérifier les droits d’exploitation et de redistribution avant usage commercial, en particulier pour les flux publics ESPN sans garantie de disponibilité.

| Service | Configuration et couverture |
|---|---|
| ESPN | Sans clé. [Tennis](https://site.api.espn.com/apis/site/v2/sports/tennis/atp/scoreboard) ATP/WTA, résultats, classement, Elo par surface et tableaux de tournois. `TENNIS_ESPN=off` désactive cette collecte. [NBA](https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard) pour les matchs, le direct et les scores, [classement](https://site.api.espn.com/apis/v2/sports/basketball/nba/standings) pour les conférences et moyennes de points. |
| [BALLDONTLIE NBA](https://nba.balldontlie.io/) | `BALLDONTLIE_KEY` facultative. La formule gratuite suffit pour les matchs si ESPN échoue. Le classement reste fourni par ESPN. |
| [BALLDONTLIE ATP](https://atp.balldontlie.io/) | Facultatif. Activer `ATP_BDL=1` avec la clé uniquement pour utiliser un abonnement ATP. ALL-STAR apporte les matchs et GOAT les statistiques détaillées de service et retour. |
| [The Odds API](https://the-odds-api.com/) | `ODDS_API_KEY`, offre Starter gratuite de 500 crédits mensuels. Nécessaire pour proposer des paris NBA et principale source de cotes tennis. Les visiteurs lisent uniquement le cache Blobs. |
| [OddsPapi](https://oddspapi.io/en/pricing) | `ODDSPAPI_KEY` facultative pour les cotes ATP complémentaires. Offre gratuite de 250 requêtes par mois, plafonds internes `ODDSPAPI_DAILY=7` et `ODDSPAPI_MONTHLY=240`. |
| Tennis Abstract | Secours historique facultatif via les fichiers de Jeff Sackmann. Désactivé par défaut. `TENNIS_ARCHIVES=1` uniquement pour un usage compatible avec la licence CC BY-NC-SA 4.0. |
| IA | `GROQ_API_KEY` facultative avec quota gratuit. `ANTHROPIC_API_KEY` facultative et facturée à l’usage, prioritaire si configurée. Sans clé IA, les analyses à la demande sont indisponibles et le générateur publie des justifications chiffrées. Retirer une ancienne valeur de `CONF_ONLY` pour ce mode. Avec IA, la confiance attendue par défaut est « moyenne ». |

Le calendrier NBA utilise le jour de Paris, y compris après minuit. Le cache dure 90 secondes pour aujourd’hui, 30 minutes pour hier et demain et 3 heures pour le classement. Une panne est signalée et le dernier relevé disponible reste consultable.

Les propositions ATP et NBA exigent une cote française et une référence de marché hors marge. Le modèle NBA croise les points marqués et encaissés après cinq matchs par équipe puis combine une estimation logistique indicative, non calibrée, avec le marché. Sans données suffisantes ou sans cote récente, il peut ne rien publier. Le règlement inclut les prolongations et rembourse les égalités sur la ligne et les rencontres annulées ou reportées. Le bilan public est recalculé sur le tennis et la NBA, sans effacer les anciens Blobs. Seuls les membres ont accès aux propositions en attente.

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
| `odds-cron` | NBA à 12 h 48 et 22 h 48 UTC, tennis à 6 h 48, 13 h 48 et 19 h 48 UTC |
| `proposes-cron` | Toutes les 30 minutes, y compris la nuit |
| `results-cron` | Règlement toutes les 30 minutes, reprise des cinq jours précédents |
| `tennis-cron` | Toutes les 15 minutes de 6 h à 23 h UTC |
| `tennis-ai-cron` | Une fois par heure de 6 h à 22 h UTC |
| `com-cron` | Telegram et X une fois par heure de 7 h à 22 h UTC |
| `audit-cron` | Lundi à 7 h UTC |

Les horaires sont déclarés dans les exports `config.schedule` des fonctions. Pour limiter les crédits Netlify, la NBA est actualisée à la demande et pendant les traitements, sans tâche dédiée au direct.

The Odds API utilise uniquement la région `fr`. Deux relevés NBA (`basketball_nba`, marchés `h2h,spreads,totals`) coûtent au plus 6 crédits par jour. Trois relevés tennis de trois tournois actifs au maximum (`tennis_atp_*`, `tennis_wta_*`, marché `h2h`) en coûtent au plus 9. Total planifié de 465 crédits sur 31 jours, hors appels externes ou relances manuelles. Les cotes expirent après 12 heures. Le diagnostic admin `/api/health` indique le dernier quota connu.

## Sécurité en place

- Sessions signées (HMAC), cookies `HttpOnly`, `Secure`, `SameSite=Strict`, 12 h maximum.
- 10 codes faux par IP sur 15 minutes, puis blocage.
- Un code membre = un appareil ; plus de 3 changements d'appareil en 7 jours le signalent « partage ? » dans Admin.
- Notifications coupées dès qu'un code expire ou est révoqué.
- Les paris en attente ne sont jamais publiés en clair sur un canal public.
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
