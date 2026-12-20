# 0033. Une image avec trois navigateurs, choisi par profil (Chrome stable par défaut)

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Chrome for Testing (ADR 0004) affiche un bandeau « réservé aux tests automatisés » qui réduit le viewport d'environ 57 px, ce qui se repère. Les alternatives ont chacune un risque : Chrome stable ne se fige pas aussi facilement, Chromium peut manquer de codecs propriétaires. Plutôt que de trancher sur le papier, on veut les comparer en conditions réelles.

## Décision

L'image installe jusqu'à trois navigateurs sous `/opt/browsers/<nom>` : `chrome` (paquet officiel Google, version courante ou `CHROME_VERSION`), `chromium` (paquet Debian) et `cft` (`CFT_VERSION`). `BROWSERS` au build choisit lesquels (`farm build --browsers …`). Chaque profil choisit le sien (`farm create|set --browser`), transmis au conteneur par `BROWSER`. Défaut : `chrome`. L'image passe à Debian 13 (trixie), dont le paquet chromium reçoit encore des mises à jour de sécurité ; les dépendances de Chrome for Testing sont résolues depuis son `deb.deps` (anciens noms devenus virtuels sous Debian 13). Les binaires setuid `chrome-sandbox` sont retirés des trois (ADR 0032). En local, `FARM_BIN_<NAVIGATEUR>` désigne le binaire de chacun.

## Alternatives écartées

- Garder Chrome for Testing seul : bandeau repérable.
- Une image par navigateur : trois images à construire et à publier, et changer de navigateur oblige à changer d'image.
- Chromium seul : codecs et Widevine possiblement absents ; à mesurer plutôt qu'à supposer (`doctor` vérifie H.264 et AAC).

## Conséquences

- Remplace l'ADR 0004.
- Image plus lourde avec les trois (environ 1 Go de plus) ; `--browsers chrome` pour une image légère.
- Chrome stable n'est figé qu'au build : reconstruire l'image peut monter la version. La garde de l'ADR 0034 empêche l'inverse, qui casserait les profils.
- La CI construit et teste chaque navigateur séparément (matrice), et publie le résultat de `doctor` de chacun dans le résumé du job.
