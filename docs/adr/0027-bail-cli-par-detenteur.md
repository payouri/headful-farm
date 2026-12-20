# 0027. En CLI, bail lié au nom du détenteur et prolongé à chaque commande

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Le bail de l'ADR 0021 est lié à un processus (PID + heartbeat). Une commande CLI meurt aussitôt après avoir agi : son bail serait jugé périmé immédiatement, et un autre agent pourrait prendre le profil entre deux commandes.

## Décision

Les commandes navigateur posent un bail avec `pid: 0`, lié au nom du détenteur (`--as` ou `FARM_HOLDER`, `cli` par défaut). Chaque commande le prolonge (10 min par défaut, `--ttl` ou `FARM_LEASE_TTL`). Un autre détenteur est refusé tant que l'échéance n'est pas passée. `farm release` le libère.

## Alternatives écartées

- Lier le bail au PID du shell parent : fragile (sous-shells, agents qui lancent chaque commande dans un shell neuf).
- Démon de session par profil qui garde le bail : un processus de plus, pour peu de gain.

## Conséquences

- Si l'agent oublie `release`, le profil reste réservé jusqu'à l'échéance, puis `reap` peut l'arrêter.
- Deux agents qui utiliseraient le même nom de détenteur ne seraient pas distingués : le skill demande un nom propre à la tâche.
