# 0024. Sauvegarde en `.tar.gz` d'un profil arrêté, l'archive est un secret

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Un profil connecté représente du travail (connexions, historique, réputation du compte). Il doit pouvoir être sauvegardé et déplacé. Copier les bases SQLite de Chrome pendant qu'il tourne donne des fichiers incohérents.

## Décision

`farm backup` archive `profile.json` et `user-data` avec le `tar` du système, sans verrous ni caches jetables. Le profil doit être arrêté (`--stop` pour l'arrêter d'abord). `farm restore` extrait dans un dossier temporaire, vérifie l'archive, réattribue l'index (donc les ports) et peut renommer (`--name`).

## Alternatives écartées

- Copier le dossier à chaud : bases corrompues possibles.
- Format maison ou dépendance d'archivage : `tar` est partout.

## Conséquences

- L'archive contient les cookies ; sous Linux avec `--password-store=basic`, leur chiffrement est symbolique. La CLI rappelle de la chiffrer (ex. `age`).
- Restaurer une même archive sous deux noms crée deux profils aux cookies identiques : à éviter (voir ADR 0017).
