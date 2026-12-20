# 0003. Chrome headful sur écran virtuel Xvfb

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Le mode headless reste plus facile à repérer (historique « HeadlessChrome », différences de rendu et d'API). On veut un vrai Chrome headful, mais sans fenêtre sur le bureau de l'utilisateur.

## Décision

Chrome tourne en headful sur un serveur X virtuel (Xvfb), un écran par conteneur, à la résolution du profil (1280x800 par défaut). Pas de gestionnaire de fenêtres ; on ajoute `--disable-backgrounding-occluded-windows`, `--disable-renderer-backgrounding` et `--disable-background-timer-throttling` pour que Chrome ne se croie pas caché.

## Alternatives écartées

- Headless (`--headless=new`) : plus léger mais plus repérable.
- Compositeur Wayland headless (weston, cage) : plus moderne, mais moins d'outillage (VNC, captures) et plus de pièges avec Chrome.
- Xvnc seul : possible, mais Xvfb + x11vnc à la demande évite de faire tourner un serveur VNC en permanence.

## Conséquences

- Taille d'écran, fenêtre et viewport restent cohérents entre eux.
- Pas de GPU sous Xvfb : voir ADR 0013.
