# Mes Prêts — V1.1.1

Petite application personnelle (PWA) de suivi des prêts accordés à des proches.
100 % locale : aucune donnée n'est envoyée sur Internet, aucun compte, aucune API externe.

## Corrections V1.1.1

- Récupération automatique de la copie de secours si les données principales sont illisibles (avec avertissement) ; écran de récupération si aucune copie n'est exploitable, sans rien écraser.
- Un échec d'enregistrement ou de restauration ne modifie pas les données déjà enregistrées.
- Devise verrouillée dès qu'un prêt comporte des opérations.
- Archivage réservé aux prêts entièrement remboursés.
- Détection des emprunteurs en double (même nom, même devise), avec création possible d'un homonyme après confirmation.
- Validation stricte des dates (ex. 31 février refusé), à la saisie et à la restauration.

## Nouveautés V1.1

- **Prêter à nouveau** : depuis la fiche d'un emprunteur, bouton « Prêter » (ou « + Prêter à nouveau » si le prêt est soldé ou archivé). Le montant s'ajoute au même prêt, dans la même devise, et apparaît dans l'historique ; il est modifiable et supprimable. Un prêt soldé repasse automatiquement « en cours ».
- Format de données 2 ; les sauvegardes V1.0 restent restaurables (conversion automatique).

## Contenu

| Fichier | Rôle |
|---|---|
| `index.html` | Page unique de l'application |
| `styles.css` | Design (clair / sombre) |
| `app.js` | Toute la logique (prêts, remboursements, sauvegarde) |
| `sw.js` | Service worker : fonctionnement hors connexion |
| `manifest.webmanifest` | Installation comme application Android |
| `icons/` | Icône de l'application |
| `tests/test.js` | Tests automatisés (Playwright, données fictives) |

Aucune dépendance, aucune étape de compilation.

## Mise en ligne gratuite (GitHub Pages, ~5 minutes, 0 CHF)

Une PWA doit être servie en HTTPS pour être installable. Seul le code est publié ; vos données restent sur le téléphone.

1. Sur github.com, créer un dépôt **public** nommé par ex. `mes-prets` (GitHub Pages gratuit exige un dépôt public).
2. « Add file » → « Upload files » : glisser **tout le contenu** du dossier (y compris le dossier `icons`), puis « Commit changes ».
3. Settings → Pages → Source : « Deploy from a branch », branche `main`, dossier `/ (root)` → Save.
4. Après 1–2 minutes, l'adresse s'affiche : `https://<votre-identifiant>.github.io/mes-prets/`.

## Installation sur Android (Samsung Galaxy)

1. Ouvrir l'adresse ci-dessus dans **Chrome** (pas Samsung Internet, pour une installation plus fiable).
2. Menu ⋮ → **« Ajouter à l'écran d'accueil »** → **« Installer »**.
3. L'icône « Mes Prêts » apparaît dans le tiroir d'applications ; l'app s'ouvre en plein écran et fonctionne hors connexion.
4. Premier réflexe : ⚙︎ → **Exporter une sauvegarde**, puis copier le fichier dans Google Drive ou l'envoyer par e-mail.

## Mettre à jour l'application

1. Remplacer les fichiers modifiés dans le dépôt.
2. Dans `sw.js`, incrémenter `CACHE` (ex. `mes-prets-v1.0.1`) et, dans `app.js`, `APP_VERSION`.
3. Au prochain lancement avec connexion, la nouvelle version est installée. Les données ne sont pas touchées.

Si le format des données doit évoluer : incrémenter `SCHEMA_VERSION` et ajouter l'étape dans `migrate()` (app.js). Les anciennes sauvegardes restent alors restaurables.

## Sauvegardes

- Enregistrement automatique local après chaque modification (+ copie de l'état précédent).
- Export : fichier `mes-prets-sauvegarde-AAAA-MM-JJ-HHMM.json`.
- Restauration : vérification complète du fichier, confirmation avant remplacement, possibilité d'annuler la dernière restauration.
- Les montants sont stockés en centimes (entiers) : aucune erreur d'arrondi.

⚠️ Effacer les données de Chrome, désinstaller l'app ou réinitialiser le téléphone supprime les données. Seule une sauvegarde exportée et conservée ailleurs protège contre cette perte.
