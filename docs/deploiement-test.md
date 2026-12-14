# Mettre en ligne l'environnement de test (Render, gratuit)

Cet environnement sert à **tester l'app en ligne avec de fausses opérations**. Aucun argent réel ne circule : l'API utilise le simulateur d'agrégateur.

Il comprend :

| Élément | Nom sur Render | Rôle |
| --- | --- | --- |
| API | `mm-ci-api-test` | Le serveur (NestJS) |
| Base de données | `mm-ci-db-test` | PostgreSQL |
| Version web de l'app | `mm-ci-web-test` | L'app Flutter, utilisable dans un navigateur |

## Limites de l'offre gratuite Render

- L'API **s'endort après 15 minutes** sans visite. Le premier appel suivant prend environ 1 minute.
- La base gratuite **expire après 30 jours** (14 jours de plus pour passer à une offre payante, sinon elle est supprimée). Pour un test plus long : offre « Basic » de Render, quelques dollars par mois.
- [Détail des limites](https://render.com/docs/free).

## Étapes

### 1. Créer le compte Render (5 minutes)

1. Aller sur [render.com](https://render.com) et s'inscrire **avec GitHub** (bouton « GitHub »).
2. Autoriser Render à accéder au dépôt `mobile-money-ci` (vous pouvez limiter l'accès à ce seul dépôt).

### 2. Créer l'environnement à partir du fichier `render.yaml`

1. Dans Render : **New** → **Blueprint**.
2. Choisir le dépôt `mobile-money-ci`, branche `main`.
3. Render lit `render.yaml` et propose les 3 éléments. Il demande deux valeurs :
   - `PUBLIC_API_URL` : mettre pour l'instant `https://mm-ci-api-test.onrender.com`
   - `API_URL` : la même adresse.
4. Cliquer **Apply**. La première construction prend 5 à 10 minutes (la version web télécharge Flutter).

### 3. Vérifier les adresses

Render peut ajouter un suffixe au nom si `mm-ci-api-test` est déjà pris. Ouvrir le service `mm-ci-api-test` et copier son adresse (en haut, se termine par `.onrender.com`).

- Ouvrir `<adresse de l'API>/health` dans un navigateur : la page doit afficher `{"ok":true}`.
- Si l'adresse diffère de celle saisie à l'étape 2 : corriger `PUBLIC_API_URL` (service API) et `API_URL` (service web) dans **Environment**, puis **Manual Deploy** sur le service web.

### 4. Tester

1. Ouvrir l'adresse du service `mm-ci-web-test`.
2. Se connecter avec un numéro ivoirien : le code SMS est pré-rempli (mode test).
3. Lier un portefeuille, puis faire un envoi.
4. L'opération reste « Validez sur votre téléphone » : c'est normal, il n'y a pas de vrai opérateur. Pour simuler la validation du client, puis l'envoi au bénéficiaire :

```bash
API=https://mm-ci-api-test.onrender.com     # votre adresse
ID=<identifiant de l'opération>              # visible dans l'historique (Référence) ou dans les logs Render
curl -X POST $API/sandbox/settle -H 'Content-Type: application/json' -d "{\"reference\":\"$ID:collect\",\"status\":\"success\"}"
curl -X POST $API/sandbox/settle -H 'Content-Type: application/json' -d "{\"reference\":\"$ID:payout\",\"status\":\"success\"}"
```

Remplacer `success` par `failed` pour tester un échec et le remboursement automatique.

### 5. Tester le mode agent

```bash
curl -X POST $API/sandbox/make-agent -H 'Content-Type: application/json' -d '{"phone":"0505050505","shopName":"Boutique test"}'
```

Se déconnecter puis se reconnecter avec ce numéro : l'onglet **Agent** apparaît. Un agent a besoin de float pour les dépôts ; il le gagne en servant des retraits (ou par `POST /agent/float/topup`).

## Tester l'app Android sur un téléphone

```bash
cd app
flutter build apk --release --dart-define=API_URL=https://mm-ci-api-test.onrender.com
```

Le fichier `build/app/outputs/flutter-apk/app-release.apk` s'installe directement sur un téléphone Android (autoriser les « sources inconnues »). Pour iOS, il faut un Mac et un compte Apple Developer (TestFlight).

## Passer aux vrais agrégateurs (plus tard)

Dans le service API, onglet **Environment** :

| Variable | Valeur |
| --- | --- |
| `PAYMENT_PROVIDERS` | `cinetpay,moneroo` (ordre de préférence) |
| `CINETPAY_API_KEY`, `CINETPAY_SITE_ID`, `CINETPAY_SECRET_KEY`, `CINETPAY_TRANSFER_PASSWORD` | fournis par CinetPay |
| `MONEROO_SECRET_KEY`, `MONEROO_WEBHOOK_SECRET` | fournis par Moneroo |
| `ALLOW_SANDBOX_SETTLE`, `OTP_DEV_ECHO` | `false` |

Et déclarer chez chaque agrégateur l'adresse de webhook : `<adresse de l'API>/payments/webhook/cinetpay` et `<adresse de l'API>/payments/webhook/moneroo`.

**Ne pas utiliser cet environnement gratuit avec de l'argent réel** : la production demande une base sauvegardée, des serveurs qui ne s'endorment pas, un fournisseur SMS, un audit de sécurité et la validation de conformité BCEAO.
