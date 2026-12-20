# 0023. `farm doctor` compare l'empreinte annoncée aux réglages du profil

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Les erreurs de cohérence (langue restée en `en-US`, fuseau faux, WebGL absent) ont été découvertes par hasard pendant les tests du premier jet. Elles doivent se voir tout de suite, sur chaque profil.

## Décision

`doctor` ouvre un onglet `about:blank` temporaire, lit l'empreinte depuis un monde isolé (User-Agent, `navigator.webdriver`, langues, fuseau, écran, hauteur des barres, WebGL, tactile, plugins), la compare à `profile.json`, puis ferme l'onglet. Résultat en ok / avertissement / échec, avec un code de sortie non nul en cas d'échec. Il signale aussi l'absence de proxy, l'état du bail et la taille du profil.

## Alternatives écartées

- Pages de test en ligne (CreepJS, BrowserScan) : plus complètes, mais dépendent du réseau et ne connaissent pas les réglages attendus.
- Tester dans l'onglet de l'agent : risquerait de perturber sa navigation.

## Conséquences

- Ne vérifie pas encore l'IP de sortie du proxy ni sa cohérence géographique avec le fuseau.
- Une hauteur de barres supérieure à 140 px signale un bandeau probable (`--no-sandbox`, traduction…).
