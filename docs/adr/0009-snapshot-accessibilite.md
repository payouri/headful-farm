# 0009. Lecture de page par arbre d'accessibilité compact, refs stables et diff

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Le poste de coût principal d'un agent navigateur, ce sont les tokens de lecture. Une capture d'écran coûte cher et oblige à raisonner en coordonnées ; le HTML brut est énorme et bruité.

## Décision

`snapshot()` rend l'arbre d'accessibilité (`Accessibility.getFullAXTree`) en lignes courtes `rôle "nom" [ref=eNNN] [états]`, en sautant les conteneurs anonymes et en ne descendant pas dans les éléments que leur nom résume. Les refs dérivent du `backendNodeId` : stables tant que le nœud existe. `diff()` renvoie seulement les lignes ajoutées ou retirées depuis le dernier instantané du même mode. `text()` donne l'`innerText` tronqué. `screenshot()` (JPEG réduit) reste un dernier recours.

## Alternatives écartées

- Captures d'écran systématiques : chères, imprécises.
- HTML simplifié : plus verbeux que l'arbre d'accessibilité, sans rôles.
- Refs séquentielles (e1, e2…) : changent à chaque instantané, rendent le diff inutile.

## Conséquences

- Les éléments cliquables sans rôle (un `div` avec `onclick`) n'apparaissent pas : il faut `text()` ou `evaluateIsolated()`.
- Le diff ignore l'ordre des lignes : suffisant pour décider, pas pour reconstruire la page.
- Plafond de caractères par défaut : 12 000 pour `snapshot`, 6 000 pour `diff`.
