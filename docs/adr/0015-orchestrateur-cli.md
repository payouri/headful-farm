# 0015. Orchestrateur `farm` en CLI sur le binaire docker, profils sur disque

- Statut : Acceptée, complétée par 0019 (bibliothèque `Farm`), 0020 (runtime local) et 0030 (dossier des profils)
- Date : 2026-12-20

## Contexte

Il faut créer, lancer, arrêter et lister des profils simplement, sans base de données ni service à faire tourner.

## Décision

Une CLI TypeScript (`src/cli.ts`) qui appelle le binaire `docker`. Chaque profil est un dossier `profiles/<nom>/` (`profile.json` + `user-data/`), emplacement surchargeable par `FARM_DIR`. Ports déterministes : CDP sur 9300 + index, noVNC sur 6300 + index, l'index étant le plus petit libre. Limites par défaut : 1 Go de RAM, 1 CPU, `--shm-size 1g`. `farm start` attend que `/json/version` réponde avant de rendre l'endpoint. `farm rm` exige `--yes` car il supprime cookies et sessions.

## Alternatives écartées

- `dockerode` : dépendance de plus pour peu de gain.
- Docker Compose : statique, mal adapté à un nombre variable de profils.
- Kubernetes : disproportionné à ce stade.

## Conséquences

- Un seul hôte. Pour plusieurs machines, il faudra un orchestrateur réseau (voir plus tard).
- `profiles/` est dans `.gitignore` : il contient des sessions connectées, à sauvegarder à part et chiffré.
