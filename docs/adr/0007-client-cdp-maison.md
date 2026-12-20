# 0007. Client CDP maison sans dépendance plutôt que Playwright ou Puppeteer

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Quand Playwright ou Puppeteer lancent Chrome, ils ajoutent `--enable-automation`, qui met `navigator.webdriver` à `true`. En connexion à un Chrome existant, ils activent quand même `Runtime` et injectent des liaisons (`__playwright__binding__`…), repérables par les anti-bots. On a besoin de maîtriser exactement les domaines CDP activés.

## Décision

Un client CDP minimal en TypeScript sur le WebSocket natif de Node ≥ 22.4, sans dépendance d'exécution. Chrome est lancé par l'image, jamais par la bibliothèque. Le client s'attache à un onglet en session aplatie (`flatten: true`).

## Alternatives écartées

- Playwright `connectOverCDP` : pratique mais active `Runtime` et ajoute ses scripts.
- Puppeteer : mêmes problèmes, plus des patches communautaires à suivre.
- `chrome-remote-interface` : correct, mais une dépendance pour peu de code.

## Conséquences

- Plus de code à maintenir (attente de navigation, coordonnées, clavier).
- Aucune dépendance d'exécution : rien à auditer côté chaîne d'approvisionnement.
