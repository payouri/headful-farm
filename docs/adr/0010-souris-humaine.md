# 0010. Trajectoires de souris réalistes plutôt qu'émulation tactile

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Des déplacements instantanés ou en ligne droite sont repérables. L'émulation d'un écran tactile a été envisagée pour éviter le problème.

## Décision

La souris suit des courbes de Bézier cubiques, avec une durée calculée selon la loi de Fitts, un profil de vitesse « minimum jerk », un léger tremblement en milieu de trajet, parfois un dépassement de la cible suivi d'une correction, et un point de clic tiré autour du centre de l'élément. Avant le clic, on vérifie depuis le monde isolé que rien ne recouvre le point ; sinon on retente un autre point. Le défilement se fait à la molette, par crans de 100 px.

## Alternatives écartées

- Émulation tactile : `maxTouchPoints > 0` sur un Chrome Linux de bureau est rare donc suspect, certains sites servent une autre interface, et le tactile n'émet aucun `mousemove`.
- Émulation mobile complète : cohérente, mais c'est une autre stratégie (version mobile des sites).
- Bibliothèque `ghost-cursor` : liée à Puppeteer.

## Conséquences

- Chaque action prend du temps (de l'ordre de la seconde) : c'est voulu.
- Les paramètres (Fitts, dépassement) sont des constantes à affiner sur des cas réels.
