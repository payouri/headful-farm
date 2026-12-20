# 0030. Profils dans `~/.agent-browser-farm/profiles` par défaut

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Avec une CLI lancée depuis n'importe quel dossier par un agent, un défaut relatif (`./profiles`) créerait des profils dans chaque projet, avec des sessions connectées au milieu du code.

## Décision

Le dossier par défaut devient `~/.agent-browser-farm/profiles` ; `FARM_DIR` le surcharge. `bin/farm` permet d'appeler la CLI depuis n'importe où (`npm link` ou lien dans le `PATH`).

## Alternatives écartées

- Garder `./profiles` : profils éparpillés, risque de les committer ailleurs.
- Dossier XDG (`~/.local/share`) : plus standard sous Linux, moins évident sous macOS et Windows.

## Conséquences

- Les profils créés avec l'ancien défaut restent dans `./profiles` : les déplacer ou pointer `FARM_DIR` dessus.
