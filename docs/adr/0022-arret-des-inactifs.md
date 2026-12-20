# 0022. Arrêt des profils inactifs par commande (`farm reap`), pas par démon

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Un profil lancé coûte 300 à 600 Mo de RAM. Un agent qui oublie d'arrêter son profil, ou qui plante, laisse Chrome tourner indéfiniment.

## Décision

Chaque bail met à jour `lastUsedAt` (prise, heartbeat, libération). `farm reap --idle 15m` arrête les profils sans bail actif dont la dernière activité dépasse la durée. À lancer par cron ou par l'orchestrateur ; l'API expose `farm.reap(ms)`.

## Alternatives écartées

- Démon de supervision : plus réactif, mais un processus de plus à maintenir en vie.
- Arrêt immédiat à la libération du bail : on paierait un redémarrage (1 à 2 s, caches froids) à chaque tâche.

## Conséquences

- Il faut planifier `farm reap` (ex. toutes les 5 min).
- Un profil lancé à la main sans bail sera arrêté après la durée d'inactivité.
