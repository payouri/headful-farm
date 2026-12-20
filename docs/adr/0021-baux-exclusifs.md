# 0021. Un seul agent par profil, par bail sur fichier avec heartbeat

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Deux agents sur le même profil se marchent dessus (clics croisés, navigations concurrentes) : comportement erratique, exactement ce que repèrent les anti-bots, et sessions abîmées.

## Décision

`farm.acquire(nom, { holder })` crée `lease.json` de façon atomique (`O_EXCL`), avec une échéance (2 min par défaut) renouvelée par un heartbeat au tiers de la durée. Un bail est périmé si l'échéance est passée ou si son processus n'existe plus sur la même machine ; il est alors repris. `stop` et `rm` refusent un profil tenu, sauf `--force`. `acquireAny()` prend le premier profil libre, en privilégiant ceux déjà lancés. `farm release` libère un bail à la main.

## Alternatives écartées

- Verrou en mémoire dans un démon : un service de plus à faire tourner et à superviser.
- `flock` : ne survit pas bien aux montages réseau et ne porte pas d'info sur le détenteur.
- Pas de verrou : les collisions finissent par arriver dès qu'il y a plusieurs agents.

## Conséquences

- Valable pour une machine. Pour plusieurs hôtes partageant les profils, il faudra un verrou distribué (Redis, base).
- Fenêtre de course résiduelle très courte quand deux processus reprennent le même bail périmé au même instant.
- Testé : refus du second agent, refus de `stop`, survie au-delà du TTL grâce au heartbeat, reprise d'un bail dont le processus est mort.
