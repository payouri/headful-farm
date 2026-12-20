# 0029. Après une action : la nouvelle page ou seulement ce qui a changé

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Un agent a besoin de savoir ce que son action a produit, sans relire toute la page à chaque étape.

## Décision

Chaque action attend que la page se stabilise (si un chargement a démarré, sa fin), puis affiche : soit `→ url « titre »` et les éléments interactifs si le document a changé, soit le diff des éléments interactifs (lignes `+` / `-`, ou « aucun changement »). Plafonds par défaut : 3 000 caractères pour une nouvelle page, 1 500 pour un diff. `--quiet` n'affiche rien. Un clic dont la cible était recouverte le signale.

## Alternatives écartées

- N'afficher que « ok » : l'agent enchaîne un `snap` à chaque fois, donc deux appels au lieu d'un.
- Afficher toujours l'instantané complet : c'est précisément ce qui rend Playwright MCP coûteux.

## Conséquences

- Les changements de texte hors éléments interactifs n'apparaissent pas dans le diff : `farm diff --full` ou `farm text` pour les voir.
