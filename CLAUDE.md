# CLAUDE.md : contexte du projet Mobile Money CI

Réponds en **français**, simplement : la personne qui porte le projet n'est pas développeuse de métier.

## Le but

Une app multi-plateforme (Android, iOS, web) qui regroupe tous les services de mobile money de Côte d'Ivoire (Orange Money, MTN MoMo, Moov Money, Wave) en un seul endroit. « Mobile Money CI » est un nom provisoire : le nom et l'identité visuelle sont à définir.

## Les faits métier (à respecter dans le code)

- L'entreprise détient un **agrément d'établissement de paiement BCEAO**. Elle n'émet pas de monnaie électronique : **l'app ne tient aucun solde client**. L'argent circule entre les portefeuilles existants des clients (Orange, MTN, Moov, Wave), via des agrégateurs.
- L'entreprise a déjà un **réseau d'agents et de points de vente**. Ils utilisent la même app (onglet Agent) pour servir les retraits, enregistrer les dépôts, suivre leur float et leurs commissions.
- Les deux actions principales de l'app client sont **Dépôt** et **Retrait** d'espèces chez un agent. Décision du 14/12/2026 : l'envoi d'argent entre portefeuilles (« Envoyer ») est **retiré de l'app**. L'API garde la route `/transfers`, mais aucun écran ne l'utilise. Ne pas le remettre sans le demander.
- Dépôt côté client : l'écran montre le portefeuille à créditer et son numéro. C'est l'agent qui enregistre le dépôt (onglet Agent), avec son float.
- Lancement d'abord pour les **particuliers**. Marchands et entreprises viendront plus tard.
- Tous les montants sont des multiples de 5 FCFA (exigence CinetPay).

Le détail du fonctionnement (envoi, retrait, dépôt, grand livre en double écriture, idempotence) est dans [README.md](README.md).

## Les choix techniques

| Partie | Choix |
| --- | --- |
| API | NestJS (TypeScript) + PostgreSQL, dossier `api/` |
| App | Flutter, dossier `app/` (client + mode agent) |
| Paiements | Routeur multi-agrégateurs avec bascule automatique (`api/src/payments/payment-router.ts`) : CinetPay et Moneroo écrits d'après leur doc publique, à tester en bac à sable. Hub2 et PayDunya en attente des documents du compte marchand. Simulateur `sandbox` pour le développement. |
| Test en ligne | Render, offre gratuite (`render.yaml`, [docs/deploiement-test.md](docs/deploiement-test.md)) |

Règle importante du routeur : si l'issue d'un envoi est inconnue, **ne jamais basculer** vers un autre agrégateur (risque de payer deux fois). L'opération passe en revue manuelle.

## Sur ce PC (Windows)

Installé : Git, Node.js 22, Flutter (`C:\Users\LENOVO\flutter`), PostgreSQL 18 (service `postgresql-x64-18`, `psql` dans `C:\Program Files\PostgreSQL\18\bin`), VS Code, Chrome.

Base de test : utilisateur `mm`, mot de passe `mm`, base `mobile_money`. Elle correspond au `DATABASE_URL` de `api/.env` (copié de `.env.example`).

Commandes :

```powershell
# API (http://localhost:3000, vérifier /health)
cd api; npm run start:dev

# App dans Chrome
cd app; flutter run -d chrome --dart-define=API_URL=http://localhost:3000

# Faire avancer la dernière opération simulée (validation du client, ou arrivée de l'argent)
Invoke-RestMethod -Method Post -Uri http://localhost:3000/sandbox/advance -ContentType application/json -Body '{}'

# Tests
cd api; npx jest --testTimeout=120000
cd app; flutter test
```

Dans VS Code, les tâches « API + App » et « Tous les tests » sont dans `.vscode/`, et `api/requests.http` contient des requêtes prêtes à l'emploi. Guide pas à pas : [docs/tests-en-local-windows.md](docs/tests-en-local-windows.md).

Remarque : sur ce PC, `npm test` dépasse le délai de 5 s de Jest pour les tests de parcours complets (`api/test/flows.e2e-spec.ts`, base en mémoire pg-mem). Lancer avec `--testTimeout=120000`, ou augmenter `testTimeout` dans la config Jest de `api/package.json`.

## Prochaines étapes

- Tester CinetPay et Moneroo dans leur bac à sable, puis écrire Hub2 et PayDunya quand les documents marchands arrivent.
- Brancher le fournisseur SMS (OTP, codes de retrait) et le KYC (CNI + selfie).
- Remplacer `synchronize` de TypeORM par des migrations.
- Plafonds par client et par jour, détection de fraude simple, journal d'audit.
- Rapprochement quotidien entre le grand livre et les relevés des agrégateurs.
- Revue juridique des parcours avec le périmètre exact de l'agrément.
- Choisir le nom et l'identité visuelle.
- Plus tard : offres marchands et entreprises.

## Règles de travail

- Ne pas pousser sur GitHub (`git push`) sans l'accord de la personne.
- Ne jamais mettre de vraies clés d'agrégateur dans le code ou dans un commit : elles vont dans `api/.env`, qui n'est pas versionné.
