# Jeu Décisif

Site d'analyses statistiques du tennis ATP et du football, avec un espace membres payant (« Nos paris proposés »).
Hébergé sur Netlify : une page unique (`public/`), des fonctions serverless (`netlify/functions/`) et le stockage Netlify Blobs. Pas de base de données.

## Ce que voit qui

| Qui | Accès |
|---|---|
| Visiteur | Accueil, matchs de tennis du jour, tournois, scores foot en direct, classements, **tous les résultats passés** (gagnés et perdus), jeu responsable, mentions légales et CGV |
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
| `API_FOOTBALL_KEY` | API-Football : scores, matchs, stats |
| `FOOTBALL_DATA_KEY` | football-data.org : classements et fiches équipes sur toute la saison |
| `BALLDONTLIE_KEY` | tennis ATP : matchs, stats, cotes |
| `ANTHROPIC_API_KEY` ou `GROQ_API_KEY` | IA qui rédige les analyses et vérifie les paris |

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
| `ODDS_API_KEY`, `ODDSPAPI_KEY` | cotes foot et tennis supplémentaires |
| `AI_BUDGET_USD` | budget IA mensuel, 5,5 $ par défaut |
| `AGENT_DAILY` | analyses IA nouvelles par membre et par jour, 10 par défaut |
| `STATS_START` | date de départ des statistiques publiques (AAAA-MM-JJ) |
| `LEAGUES` | championnats suivis, par défaut `61,39,140,135,78,2` |

Les autres variables du code (`LIVE_ALERTS`, `AUTO_PICKS`, `MATCH_PICKS`, `REPORT_AI`, `LADDERS`…) réactivent d'anciennes fonctions retirées : les laisser vides.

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
| `ai-cron` (cotes, règlement des paris) | toutes les 10 min de 7 h à minuit, toutes les 30 min hors match |
| `proposes-cron` (paris proposés) | toutes les 30 min de 8 h à 23 h |
| `tennis-cron` (matchs et cotes tennis) | toutes les 15 min |
| `tennis-ai-cron` (analyses tennis) | une fois par heure |
| `sync-cron` (base de stats foot) | une fois par heure |
| `com-cron` (Telegram et X) | une fois par heure de 8 h à 23 h |

Environ 260 lancements par jour (contre 475 avant le 30/11/2026), à surveiller dans **Netlify → Usage**.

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
- `netlify/lib/` : le code partagé (modèles tennis et foot, cotes, IA, communication, notifications).
- `tests/` : tests de sécurité.
