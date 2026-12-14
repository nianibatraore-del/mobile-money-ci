# Mobile Money CI : MVP particuliers

Application multi-opérateurs (Orange Money, MTN MoMo, Moov Money, Wave) pour la Côte d'Ivoire, portée par un établissement de paiement agréé BCEAO.

La V1 vise les **particuliers** :

- envoyer de l'argent d'un portefeuille vers n'importe quel réseau, frais affichés avant validation ;
- retirer des espèces chez un agent du réseau avec un code à usage unique (15 minutes) ;
- déposer des espèces chez un agent, versées sur le portefeuille du client ;
- historique unifié de tous les portefeuilles.

Les agents existants utilisent la même app (onglet **Agent**) pour servir les retraits, enregistrer les dépôts et suivre leur float et leurs commissions.

Le nom et l'identité visuelle définitifs viendront plus tard : « Mobile Money CI » est un nom provisoire.

## Organisation

| Dossier | Contenu |
| --- | --- |
| `api/` | API NestJS (TypeScript) + PostgreSQL |
| `app/` | App Flutter (Android, iOS, web), client et mode agent |
| `docker-compose.yml` | PostgreSQL local |

## Démarrer

Guide pas à pas pour Windows : [docs/tests-en-local-windows.md](docs/tests-en-local-windows.md).

```bash
# 1. Base de données
docker compose up -d

# 2. API (http://localhost:3000)
cd api
cp .env.example .env
npm install
npm run start:dev

# 3. App
cd ../app
flutter pub get
flutter run --dart-define=API_URL=http://localhost:3000   # émulateur Android : http://10.0.2.2:3000
```

En développement (`OTP_DEV_ECHO=true`), le code SMS est pré-rempli dans l'app, et le code de retrait est aussi écrit dans les logs de l'API.

Pour faire d'un compte un agent :

```sql
update users set role = 'agent', "agentShopName" = 'Boutique Bamba' where phone = '0505050505';
```

L'agent se reconnecte pour voir l'onglet Agent. Son float se recharge par `POST /agent/float/topup` (collecte depuis son propre portefeuille).

### Simuler l'agrégateur

Avec `PAYMENT_PROVIDERS=sandbox`, rien ne part chez un vrai opérateur : chaque collecte et chaque envoi restent « en attente ». Pour les terminer (avec `ALLOW_SANDBOX_SETTLE=true`) :

```bash
curl -X POST localhost:3000/sandbox/settle -H 'Content-Type: application/json' \
  -d '{"reference":"<id>:collect","status":"success"}'
curl -X POST localhost:3000/sandbox/settle -H 'Content-Type: application/json' \
  -d '{"reference":"<id>:payout","status":"success"}'
```

`status` peut valoir `failed` pour tester les remboursements. Plus simple : `POST /sandbox/advance` fait avancer d'une étape l'opération en attente la plus récente. Ces routes ne marchent que si `ALLOW_SANDBOX_SETTLE=true`.

## Fonctionnement de l'argent

L'établissement de paiement n'émet pas de monnaie électronique : l'app ne tient pas de solde client. L'argent circule entre les portefeuilles existants des clients, via un agrégateur au départ.

| Opération | Étapes |
| --- | --- |
| Envoi | Collecte sur le portefeuille du client (il valide chez son opérateur) → envoi vers le bénéficiaire. Si l'envoi échoue, remboursement automatique du montant et des frais. |
| Retrait | Collecte → code à 6 chiffres affiché dans l'app → l'agent saisit le code et remet les espèces. Son float est crédité, il touche une commission. Code expiré : remboursement automatique. |
| Dépôt | L'agent reçoit les espèces → son float est débité → envoi vers le portefeuille du client. |

Chaque mouvement est écrit dans un **grand livre en double écriture** (`ledger_entries`), dont la somme est toujours nulle. Chaque opération porte une **clé d'idempotence** envoyée par l'app, et les webhooks rejoués sont sans effet : un envoi ne part jamais deux fois.

## Plusieurs agrégateurs

L'API passe par un **routeur multi-agrégateurs** (`api/src/payments/payment-router.ts`) :

- `PAYMENT_PROVIDERS=cinetpay,moneroo` donne l'ordre de préférence ;
- `PAYMENT_ROUTES` permet de choisir par réseau, par exemple Moneroo d'abord pour Wave ;
- si un agrégateur refuse ou est injoignable, le routeur passe au suivant ;
- un agrégateur qui échoue 3 fois de suite est mis de côté 1 minute ;
- si l'issue d'un envoi est inconnue (délai dépassé), le routeur **ne bascule pas**, pour ne jamais payer deux fois : l'opération passe en revue manuelle ;
- les webhooks arrivent sur `/payments/webhook/<agrégateur>`. Leur contenu n'est jamais cru tel quel : l'API relit le statut chez l'agrégateur. Chaque minute, elle revérifie aussi les opérations restées en attente.

| Agrégateur | État | Notes |
| --- | --- | --- |
| Simulateur (`sandbox`) | Prêt | Développement et environnement de test |
| CinetPay | Écrit d'après la doc publique, à tester en bac à sable | Collecte par page de paiement CinetPay. Les transferts demandent une confirmation par e-mail sauf si l'IP du serveur est autorisée par CinetPay. |
| Moneroo | Écrit d'après la doc publique, à tester en bac à sable | Collecte par page de paiement Moneroo, envois `orange_ci`, `mtn_ci`, `moov_ci`, `wave_ci` |
| Hub2, PayDunya | À faire | Leur documentation API n'est pas publique : elle est fournie à l'ouverture du compte marchand |

Ajouter un agrégateur : écrire une classe qui implémente `PaymentProvider` (`api/src/payments/payment-provider.ts`) et la déclarer dans `api/src/payments/providers.factory.ts`.

Tous les montants sont des multiples de 5 FCFA (exigence CinetPay) : les frais sont arrondis en conséquence.

## Environnement de test en ligne

Voir [docs/deploiement-test.md](docs/deploiement-test.md) : Render, offre gratuite, en quelques clics depuis `render.yaml`.

## Tests

```bash
cd api && npm test        # 38 tests : parcours complets, routeur, adaptateurs CinetPay et Moneroo
cd app && flutter test
```

## Avant la production

- remplacer `synchronize` de TypeORM par des migrations ;
- brancher le fournisseur SMS (OTP et codes de retrait) et le KYC (CNI + selfie) ;
- tester les adaptateurs CinetPay et Moneroo en bac à sable chez eux, écrire ceux de Hub2 et PayDunya ;
- plafonds par client et par jour, détection de fraude simple, journal d'audit consultable ;
- rapprochement quotidien entre le grand livre et les relevés de l'agrégateur ;
- revue juridique des parcours avec le périmètre exact de l'agrément.
