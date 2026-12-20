# 0034. Refuser d'ouvrir un profil écrit par une version plus récente du navigateur

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Avec plusieurs navigateurs et des images reconstruites, un profil peut être ouvert par une version plus ancienne que celle qui l'a écrit (passer de chrome à cft, restaurer une vieille image). Chrome ne sait pas relire un profil plus récent : au mieux il le réinitialise, au pire il corrompt cookies et sessions.

## Décision

Au démarrage, le script compare `Last Version` (écrit par Chrome dans le profil) à la version du binaire (`sort -V`). Si le profil est plus récent, il refuse (code 3) avec un message qui explique quoi faire. `FARM_ALLOW_DOWNGRADE=1` force l'ouverture, à ses risques.

## Alternatives écartées

- Avertir sans bloquer : l'avertissement passe inaperçu dans un journal, le profil est abîmé quand même.
- Faire la vérification dans la CLI : il faudrait connaître la version du binaire avant de lancer le conteneur.

## Conséquences

- Vérifié en local et dans le parcours e2e (profil marqué 999.0.0.0 : démarrage refusé).
- Le message d'erreur remonte dans `farm start` grâce au journal joint aux échecs de démarrage.
