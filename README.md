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

Avec `PAYMENT_PROVIDER=sandbox`, rien ne part chez un vrai opérateur : chaque collecte et chaque envoi restent « en attente ». Pour les terminer :

```bash
curl -X POST localhost:3000/sandbox/settle -H 'Content-Type: application/json' \
  -d '{"reference":"<id>:collect","kind":"collection","status":"success"}'
curl -X POST localhost:3000/sandbox/settle -H 'Content-Type: application/json' \
  -d '{"reference":"<id>:payout","kind":"payout","status":"success"}'
```

`status` peut valoir `failed` pour tester les remboursements. Cette route est désactivée en production.

## Fonctionnement de l'argent

L'établissement de paiement n'émet pas de monnaie électronique : l'app ne tient pas de solde client. L'argent circule entre les portefeuilles existants des clients, via un agrégateur au départ.

| Opération | Étapes |
| --- | --- |
| Envoi | Collecte sur le portefeuille du client (il valide chez son opérateur) → envoi vers le bénéficiaire. Si l'envoi échoue, remboursement automatique du montant et des frais. |
| Retrait | Collecte → code à 6 chiffres affiché dans l'app → l'agent saisit le code et remet les espèces. Son float est crédité, il touche une commission. Code expiré : remboursement automatique. |
| Dépôt | L'agent reçoit les espèces → son float est débité → envoi vers le portefeuille du client. |

Chaque mouvement est écrit dans un **grand livre en double écriture** (`ledger_entries`), dont la somme est toujours nulle. Chaque opération porte une **clé d'idempotence** envoyée par l'app, et les webhooks rejoués sont sans effet : un envoi ne part jamais deux fois.

## Brancher un vrai agrégateur

Tout passe par l'interface `PaymentProvider` (`api/src/payments/payment-provider.ts`) : `collect`, `payout`, `parseWebhook`. Pour CinetPay, Hub2, PayDunya ou un autre, écrire un adaptateur qui l'implémente, puis le déclarer dans `api/src/app.module.ts` selon `PAYMENT_PROVIDER`. Le passage ultérieur aux connexions directes avec les opérateurs ou à PI-SPI se fera de la même façon.

## Tests

```bash
cd api && npm test        # 16 tests, dont les parcours complets envoi / retrait / dépôt / remboursement
cd app && flutter test
```

## Avant la production

- remplacer `synchronize` de TypeORM par des migrations ;
- brancher le fournisseur SMS (OTP et codes de retrait) et le KYC (CNI + selfie) ;
- écrire l'adaptateur de l'agrégateur choisi et tester en mode bac à sable chez lui ;
- plafonds par client et par jour, détection de fraude simple, journal d'audit consultable ;
- rapprochement quotidien entre le grand livre et les relevés de l'agrégateur ;
- revue juridique des parcours avec le périmètre exact de l'agrément.
