# 0037. Podman accepté comme moteur de conteneurs, avec ou sans root

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

La machine de test tourne sous Arch avec Podman, pas Docker. Podman sans root ne gère pas les identités comme Docker : `--user UID:GID` donnerait un profil monté inaccessible, et un GID de l'hôte ne peut pas être ajouté au conteneur. Il refuse aussi les noms d'image courts sans terminal.

## Décision

La farm détecte le moteur (`docker` sinon `podman`, ou `FARM_DOCKER_BIN`). Avec Podman sans root : `--userns keep-id` à la place de `--user`, et `--group-add keep-groups` pour transmettre les groupes de l'utilisateur (dont celui du GPU). Les images locales sont nommées `localhost/…` avec Podman, et le Dockerfile part de `docker.io/library/debian:trixie-slim`, nom complet.

## Alternatives écartées

- Exiger Docker : l'installer sur la machine en plus de Podman n'apporte rien.
- Le socket de compatibilité Docker de Podman : un service de plus, et les différences d'identité restent.

## Conséquences

- Les limites `--memory` et `--cpus` demandent que systemd délègue ces contrôleurs à l'utilisateur, ce qui est le cas par défaut sur Arch récent.
- Le chemin Podman n'est pas couvert par la CI (runners Docker). Validé le 2026-12-20 sur la machine de test (Arch, Podman sans root) : construction de l'image, démarrage, accès au GPU par `keep-groups`.
- La farm prend Docker seulement si son démon répond : sur la machine, le client docker est installé sans le service.
