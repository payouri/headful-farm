# 0031. CI GitHub Actions à chaque push sur `main` et sur les PR

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

L'image Docker n'avait jamais été construite (pas d'accès à Docker Hub depuis l'environnement de développement) et rien ne vérifiait automatiquement le parcours d'un agent.

## Décision

Trois jobs : (1) types, tests unitaires (`node --test` : instantané, diff, souris, clavier, stockage, baux, sauvegardes) et `shellcheck` ; (2) parcours agent complet en runtime local, Xvfb et Chrome du runner, avec la sandbox autorisée par sysctl ; (3) construction de l'image avec cache GitHub, puis le même parcours dans un vrai conteneur, les pages de test étant servies par HTTP à `host.docker.internal`. Pour cela, `FARM_DOCKER_ARGS` permet de passer des arguments docker supplémentaires.

## Alternatives écartées

- Tests unitaires seuls : ne détectent ni une image cassée ni une régression de discrétion.
- Tests contre de vrais sites : instables et contraires à leurs conditions d'utilisation.

## Conséquences

- Le parcours vérifie aussi `navigator.webdriver`, des événements `isTrusted`, la langue et le fuseau via `doctor`.
- Le job Docker prend plusieurs minutes au premier passage, moins ensuite grâce au cache.
