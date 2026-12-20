# 0002. Un conteneur Docker par profil

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Un agent doit naviguer en headful sans perturber l'utilisation de la machine, avec plusieurs identités en parallèle qui ne doivent rien partager.

## Décision

Chaque profil tourne dans son propre conteneur : son écran virtuel, son processus Chrome, son `--user-data-dir` monté depuis `profiles/<nom>/user-data`, ses limites mémoire et CPU.

## Alternatives écartées

- Plusieurs `--profile-directory` dans un même Chrome : un seul processus et un seul verrou pour tous les profils, un crash les emporte tous, et l'isolation réseau par profil est impossible.
- Une VM par profil : isolation plus forte mais 5 à 10 fois plus de RAM et un démarrage lent.
- Un utilisateur système par profil : ne marche que sous Linux, isolation faible, pas de limites de ressources simples.

## Conséquences

- Fonctionne pareil sous Linux, macOS et Windows (Docker Desktop tourne dans une VM Linux).
- Coût : environ 300 à 600 Mo de RAM par profil actif.
- Un profil arrêté ne coûte que son espace disque.
