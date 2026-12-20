# 0020. Runtime local en plus de Docker

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Docker n'est pas toujours disponible (machine de dev, environnement de test, serveur sans Docker). Le script de démarrage fonctionne déjà hors conteneur.

## Décision

`FARM_RUNTIME=local` lance `docker/entrypoint.sh` directement sur l'hôte, dans son propre groupe de processus : écran Xvfb `:100+index`, Chrome sur le port CDP du profil (pas de relais), `HOME` et journal dans le dossier du profil. Le runtime qui a lancé un profil est noté dans `state.json`, pour l'arrêter avec le même. Docker reste le défaut.

## Alternatives écartées

- Docker uniquement : bloque le développement et les tests là où Docker manque.
- Un script séparé pour le local : deux chemins de démarrage à maintenir.

## Conséquences

- Pas d'isolation ni de limites de ressources en local : réservé au développement ou à un hôte dédié.
- Linux avec Xvfb uniquement. En root, la sandbox de Chrome est désactivée (bandeau signalé par `doctor`).
- C'est le runtime utilisé pour tester ce lot de fonctionnalités.
