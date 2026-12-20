# 0019. Gestion des profils dans une bibliothèque `Farm`, la CLI n'est qu'une façade

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Le premier jet mettait toute la logique dans `src/cli.ts`. Or les profils seront aussi pilotés par du code : un serveur MCP, un orchestrateur d'agents, des scripts. Recopier la logique dans chacun mènerait à des comportements différents (verrous, arrêt propre).

## Décision

La gestion des profils vit dans `src/farm/` : `ProfileStore` (disque), `DockerRuntime` et `LocalRuntime` (exécution), baux, `doctor`, sauvegardes, réunis derrière la classe `Farm`, exportée par `src/index.ts`. La CLI ne fait que lire les options et afficher les résultats.

## Alternatives écartées

- Garder la CLI seule et l'appeler en sous-processus depuis le code : sorties texte à analyser, erreurs mal typées, lent.

## Conséquences

- Un serveur MCP pourra appeler `farm.acquire()`, `farm.doctor()`… directement.
- La CLI et le code partagent exactement les mêmes règles.
