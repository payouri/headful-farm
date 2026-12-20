# 0035. Journal d'usage, détection prudente des incidents, classement des navigateurs

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Pour savoir quel navigateur est « le moins cramé », il faut des faits sur la durée : combien de pages chargées, combien de captchas, de vérifications, de blocages, par navigateur. Compter à la main ne tiendrait pas.

## Décision

Un journal JSONL en ajout seul (`<FARM_DIR>/journal.jsonl`) enregistre chaque nouvelle page chargée par une commande navigateur, chaque résultat de `doctor` (nombre d'avertissements et d'échecs) et chaque incident. Les incidents évidents sont détectés automatiquement à chaque nouvelle page : iframe d'un fournisseur de captcha, défi « êtes-vous humain », URL de vérification (`/checkpoint`, `/challenge`), page d'accès refusé ou de compte restreint, limite de fréquence ; l'agent reçoit alors un avertissement qui lui demande de s'arrêter. Le reste se signale avec `farm incident <profil> <type>` ; `--undo` retire un faux positif. `farm rank` classe les navigateurs du plus repéré au moins repéré : somme pondérée des incidents (blocage 10, vérification 4, déconnexion 3, captcha 2, limite 2, autre 1) pour 100 pages, filtrable par période et par site, avec la moyenne des alertes `doctor`.

## Alternatives écartées

- Signalement uniquement manuel : oublis certains, classement faussé.
- Détection agressive (mot « captcha » dans la page, retour sur une page de connexion) : trop de faux positifs, qui faussent tout autant.
- Base de données : inutile pour un journal d'ajout de quelques milliers de lignes.

## Conséquences

- Le classement n'a de sens qu'à usage comparable : mêmes sites, même rythme, des proxys de même qualité pour chaque navigateur. La CLI prévient tant qu'un navigateur a moins de 100 pages.
- Les pondérations sont un point de départ, à ajuster avec l'expérience.
- Le journal contient les sites visités : à traiter comme une donnée sensible.
