# 0018. TypeScript sur Node ≥ 22.4, exécuté par tsx

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

L'équipe travaille en TypeScript. Node 22.4+ fournit `WebSocket` et `fetch` natifs, ce qui permet un client CDP sans dépendance.

## Décision

Code en TypeScript strict (`noUncheckedIndexedAccess`), modules ES, exécuté directement par `tsx`, vérifié par `tsc --noEmit`. Aucune dépendance d'exécution ; `tsx`, `typescript` et `@types/node` en développement.

## Alternatives écartées

- Compilation vers `dist/` : une étape de plus sans besoin à ce stade.
- Python + Playwright : écarté avec l'ADR 0007.

## Conséquences

- Pour publier en paquet npm, il faudra ajouter une étape de build.
