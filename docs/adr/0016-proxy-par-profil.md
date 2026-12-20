# 0016. Un proxy par profil, sans identifiants dans Chrome

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

La cohérence dans le temps (même IP, même fuseau, même langue) compte plus que n'importe quel réglage. `--proxy-server` n'accepte pas d'identifiants, et les gérer via CDP (`Fetch.authRequired`) oblige à intercepter toutes les requêtes.

## Décision

Chaque profil a son proxy fixe (`farm create --proxy`), passé en `--proxy-server`. Pour un proxy authentifié, on recommande un proxy local qui ajoute les identifiants (gost, 3proxy…).

## Alternatives écartées

- Interception `Fetch` pour l'authentification : coût en performance et domaine CDP de plus.
- Proxy partagé entre profils : relie les identités entre elles.

## Conséquences

- Un composant à ajouter pour les proxys authentifiés (piste : un sidecar par profil dans l'orchestrateur).
