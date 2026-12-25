# 0006. Relais CDP via socat, publié sur 127.0.0.1 uniquement

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Chrome headful ignore `--remote-debugging-address` et n'écoute que sur 127.0.0.1 à l'intérieur du conteneur. Or l'agent tourne sur l'hôte. Le port CDP donne un contrôle total du navigateur et du profil (cookies compris).

## Décision

`socat` relaie le port 9223 du conteneur vers le 9222 interne de Chrome. Docker ne publie ce port que sur `127.0.0.1` de l'hôte (`-p 127.0.0.1:930X:9223`). Même règle pour noVNC (`630X`), y compris en runtime local, où `websockify` écoute directement sur `127.0.0.1:630X`.

## Alternatives écartées

- `--network host` : expose Chrome directement mais casse l'isolation réseau entre profils.
- Passer Chrome en headless pour que `--remote-debugging-address` fonctionne : contraire à l'ADR 0003.

## Conséquences

- Pour piloter depuis une autre machine, passer par un tunnel SSH, jamais par une ouverture de port.
- Des sites peuvent sonder `localhost:9222` depuis la page ; les ports utilisés côté hôte (9300+) et les protections réseau local de Chrome limitent ce risque.
