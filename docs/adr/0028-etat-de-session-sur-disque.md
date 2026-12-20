# 0028. État de session et sorties volumineuses gardés sur disque

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Entre deux commandes CLI, il faut retrouver l'onglet courant, la position du curseur (sinon chaque trajectoire repart d'un point arbitraire, ce qui se repère) et le dernier instantané (sinon `diff` est impossible). Les sorties complètes (page entière, texte long) coûteraient cher si elles étaient affichées.

## Décision

`session.json` garde l'onglet et le curseur ; `snapshots/full.txt` et `snapshots/interactive.txt` les derniers instantanés par mode. Toute sortie dépassant son plafond est coupée, et le contenu complet est écrit dans le dossier du profil (`snapshot.txt`, `text.txt`, `diff.txt`, `eval.txt`, `shot.jpg`) dont le chemin est affiché : l'agent cherche dedans avec `grep`.

## Alternatives écartées

- Tout afficher : consommation de tokens imprévisible.
- Tronquer sans fichier : l'agent doit relancer la commande pour voir la suite.

## Conséquences

- Les refs (`backendNodeId`) restent valables d'une commande à l'autre tant que le document ne change pas : vérifié dans le parcours de test.
- Changer d'onglet remet les instantanés à zéro.
