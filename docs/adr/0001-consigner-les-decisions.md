# 0001. Consigner les décisions dans des ADR

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Le projet fait beaucoup de choix techniques dont la raison n'est pas visible dans le code (discrétion, durabilité, coût en tokens). Sans trace écrite, on risque de défaire un choix sans savoir pourquoi il avait été fait.

## Décision

Chaque décision structurante est consignée dans `docs/adr/NNNN-titre.md`, au format court : contexte, décision, alternatives écartées, conséquences. Une décision remplacée n'est pas supprimée : son statut passe à « Remplacée par NNNN ».

## Alternatives écartées

- Notes dans le README : se mélangent avec la doc d'usage et se perdent.
- Messages de commit seuls : introuvables après quelques mois.

## Conséquences

- Toute nouvelle décision ajoute un ADR et une ligne dans `docs/adr/README.md`.
- Les ADR 0002 et suivants rattrapent les décisions du premier jet (commit 744d78d).
