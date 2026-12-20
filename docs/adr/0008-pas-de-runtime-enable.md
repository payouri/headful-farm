# 0008. Jamais `Runtime.enable`, JavaScript seulement dans un monde isolé

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Activer le domaine `Runtime` est aujourd'hui le marqueur CDP le plus détecté (astuces de sérialisation d'objets dans `console`). Injecter du code dans le monde principal de la page laisse aussi des traces.

## Décision

Le client n'appelle jamais `Runtime.enable`. Quand il faut du JavaScript (lecture de `innerText`, test de recouvrement d'un élément), il crée un monde isolé (`Page.createIsolatedWorld`) et y évalue le code : même DOM, mais globals séparés, invisible pour les scripts du site. Le contexte est mis en cache et oublié à chaque navigation du cadre principal.

## Alternatives écartées

- `Runtime.evaluate` dans le monde principal : visible.
- Tout faire via le DOM CDP sans JS : possible mais beaucoup plus d'appels et de code.

## Conséquences

- Pas d'événements `consoleAPICalled` ni `executionContextCreated` : on ne lit pas la console de la page.
- Domaines utilisés : Page, DOM (appels ponctuels), Accessibility, Input, Target.
