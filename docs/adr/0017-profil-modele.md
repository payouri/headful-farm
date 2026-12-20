# 0017. `--from` copie un profil modèle, jamais une identité connectée

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Préparer chaque profil à la main (réglages, extensions éventuelles) est long. Mais deux profils avec les mêmes cookies sur deux IP différentes, c'est le moyen le plus sûr de se faire repérer.

## Décision

`farm create <nom> --from <modèle>` copie le `user-data` du modèle sans verrous, caches ni rapports de crash, et refuse si le modèle tourne (copie incohérente). La documentation précise que le modèle doit être un profil vierge de connexion.

## Alternatives écartées

- Pas de copie : chaque profil part de zéro.
- Copie par système de fichiers à copie sur écriture (reflink, overlayfs) : plus rapide, mais dépend du système de fichiers de l'hôte.

## Conséquences

- La CLI ne vérifie pas que le modèle est déconnecté : c'est une règle d'usage.
