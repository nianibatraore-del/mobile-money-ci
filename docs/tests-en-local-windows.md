# Tester l'app sur votre ordinateur (Windows)

Tout tourne sur votre PC : la base de données, l'API et l'app (dans Chrome). Aucun argent réel : les paiements sont simulés.

Compter environ 45 minutes la première fois, surtout pour les installations.

## 1. Installer les outils (une seule fois)

| Outil | Où le trouver | Pendant l'installation |
| --- | --- | --- |
| Git | [git-scm.com/download/win](https://git-scm.com/download/win) | Options par défaut |
| Node.js 22 LTS | [nodejs.org](https://nodejs.org) (version « LTS ») | Options par défaut |
| PostgreSQL 16 | [postgresql.org/download/windows](https://www.postgresql.org/download/windows/) | **Notez le mot de passe** demandé pour l'utilisateur `postgres`. Port 5432. |
| Flutter | [docs.flutter.dev/get-started/install/windows](https://docs.flutter.dev/get-started/install/windows) | Suivre la partie « Web » : il faut aussi Google Chrome |

Après les installations, **fermez et rouvrez PowerShell**, puis vérifiez :

```powershell
git --version
node --version
flutter --version
```

## 2. Récupérer le code

```powershell
cd $HOME\INFORMATIQUE
git clone https://github.com/nianibatraore-del/mobile-money-ci.git
cd mobile-money-ci
```

GitHub demandera de vous connecter (le dépôt est privé).

## 3. Créer la base de données

Ouvrir **SQL Shell (psql)** depuis le menu Démarrer, appuyer sur Entrée à chaque question, puis saisir le mot de passe `postgres` choisi à l'installation. Ensuite taper :

```sql
CREATE DATABASE mobile_money;
\q
```

## 4. Lancer l'API

Dans PowerShell, depuis le dossier `mobile-money-ci` :

```powershell
cd api
copy .env.example .env
notepad .env
```

Dans le Bloc-notes, remplacer la ligne `DATABASE_URL=` par (avec **votre** mot de passe PostgreSQL) :

```
DATABASE_URL=postgres://postgres:VOTRE_MOT_DE_PASSE@localhost:5432/mobile_money
```

Enregistrer, fermer, puis :

```powershell
npm install
npm run start:dev
```

L'API est prête quand vous voyez `Nest application successfully started`. **Laissez cette fenêtre ouverte.**

Vérification : ouvrir [http://localhost:3000/health](http://localhost:3000/health) dans le navigateur, qui doit afficher `{"ok":true}`.

## 5. Lancer l'app

Ouvrir une **deuxième** fenêtre PowerShell :

```powershell
cd $HOME\INFORMATIQUE\mobile-money-ci\app
flutter pub get
flutter run -d chrome --dart-define=API_URL=http://localhost:3000
```

L'app s'ouvre dans Chrome.

## 6. Faire un envoi de test

1. Saisir un numéro ivoirien (ex. `07 58 12 34 56`), puis **Recevoir un code** : le code est pré-rempli en mode test. Valider.
2. Créer un code PIN à 4 chiffres.
3. **Lier** un portefeuille : Orange, numéro `07 58 12 34 56`.
4. **Envoyer** : bénéficiaire `05 01 02 03 04`, réseau Wave, montant `10000`. Confirmer avec le PIN.
5. L'écran affiche « Validez sur votre téléphone » : c'est l'étape où, en vrai, le client confirme chez Orange.

Pour simuler cette validation, ouvrir une **troisième** fenêtre PowerShell :

```powershell
# Le client valide chez son opérateur
Invoke-RestMethod -Method Post -Uri http://localhost:3000/sandbox/advance -ContentType application/json -Body '{}'
# L'argent arrive chez le bénéficiaire
Invoke-RestMethod -Method Post -Uri http://localhost:3000/sandbox/advance -ContentType application/json -Body '{}'
```

Après quelques secondes, l'app affiche **Terminé**.

Pour tester un échec et le remboursement automatique, remplacer `'{}'` par `'{"status":"failed"}'` à la deuxième commande.

## 7. Tester un retrait chez un agent

1. Dans l'app : **Retrait**, montant `15000`, PIN. Puis simuler la validation du client :

   ```powershell
   Invoke-RestMethod -Method Post -Uri http://localhost:3000/sandbox/advance -ContentType application/json -Body '{}'
   ```

   L'app affiche un **code à 6 chiffres**. Notez-le.
2. Transformer un autre numéro en agent :

   ```powershell
   Invoke-RestMethod -Method Post -Uri http://localhost:3000/sandbox/make-agent -ContentType application/json -Body '{"phone":"0505050505","shopName":"Boutique test"}'
   ```

3. Dans l'app : se déconnecter (icône en haut à droite), se connecter avec `05 05 05 05 05`, créer un PIN. L'onglet **Agent** apparaît.
4. Saisir le code du client puis le PIN : l'app indique le montant à remettre, et le float et les commissions de l'agent augmentent.

## Tout faire depuis VS Code

Le dépôt contient une configuration VS Code prête à l'emploi.

1. Dans VS Code : **Fichier → Ouvrir le dossier…** et choisir `mobile-money-ci`.
2. VS Code propose d'installer les extensions recommandées (Flutter, Dart, REST Client) : accepter.
3. Faire une fois les étapes 3 (base de données) et 4 (fichier `api\.env`) ci-dessus, puis **Terminal → Exécuter la tâche… → API : installer les dépendances**.

Ensuite :

| Pour… | Dans VS Code |
| --- | --- |
| Lancer l'API et l'app ensemble | Onglet **Exécuter et déboguer** (Ctrl+Maj+D), choisir **API + App**, puis ▶ |
| Lancer tous les tests automatiques | **Terminal → Exécuter la tâche de test…** puis **Tous les tests** |
| Lancer seulement ceux de l'API ou de l'app | **Terminal → Exécuter la tâche…** puis **API : tests** ou **App : tests** |
| Simuler la validation d'un paiement, créer un agent | Ouvrir `api\requests.http` et cliquer sur **Send Request** au-dessus de la requête voulue |

Les résultats des tests s'affichent dans le panneau **Terminal** en bas : `Tests: 39 passed` côté API, `All tests passed!` côté app.

## Lancer les tests automatiques (sans VS Code)

```powershell
cd $HOME\INFORMATIQUE\mobile-money-ci\api
npm test
cd ..\app
flutter test
```

## En cas de problème

| Message | Solution |
| --- | --- |
| `password authentication failed` | Le mot de passe dans `api\.env` n'est pas celui de PostgreSQL. |
| `database "mobile_money" does not exist` | Refaire l'étape 3. |
| `'flutter' n'est pas reconnu…` | Flutter n'est pas dans le PATH : revoir son guide d'installation, puis rouvrir PowerShell. |
| L'app affiche « Connexion impossible » | L'API (étape 4) n'est pas lancée, ou sa fenêtre a été fermée. |
| Le montant est refusé | Il doit être un multiple de 5 FCFA. |
