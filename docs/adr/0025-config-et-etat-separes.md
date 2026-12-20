# 0025. Réglages (`profile.json`) et état (`state.json`) séparés, écritures atomiques

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Les réglages sont modifiés par l'utilisateur ; l'état (PID, runtime, dernières activités) change à chaque action. Les mélanger exposerait les réglages à être écrasés par une écriture d'état concurrente.

## Décision

Chaque profil a `profile.json` (réglages, modifiables à la main ou par `farm set`), `state.json` (écrit par la farm) et éventuellement `lease.json`. Toutes les écritures JSON passent par un fichier temporaire puis un renommage atomique. `farm set` indique si le profil doit redémarrer pour appliquer le changement.

## Alternatives écartées

- Un seul fichier : plus simple, mais collisions entre l'utilisateur et la farm.
- Base SQLite commune : plus robuste à grande échelle, inutile pour quelques dizaines de profils.

## Conséquences

- Lisible et modifiable sans outil.
- À plusieurs centaines de profils ou sur plusieurs hôtes, il faudra passer à une base.
