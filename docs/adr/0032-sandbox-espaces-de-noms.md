# 0032. Sandbox de Chrome par espaces de noms utilisateur, avec un profil seccomp dédié

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Premier passage de la CI : l'image de l'ADR 0005 démarre, mais Chrome plante aussitôt.
Le binaire setuid `chrome_sandbox` essaie de créer des espaces de noms PID et réseau ; dans un
conteneur Docker sans `CAP_SYS_ADMIN`, même un binaire setuid root n'en a pas le droit
(`Failed to move to new namespace … Operation not permitted`), et Chrome s'arrête (zygote).
Le même journal montre aussi qu'Xvfb, lancé sans être root, ne crée pas `/tmp/.X11-unix`.

## Décision

- L'image supprime `chrome_sandbox` : Chrome utilise sa sandbox par espaces de noms utilisateur,
  qui n'a besoin d'aucun privilège.
- La farm lance les conteneurs avec `docker/seccomp-chrome.json` : le profil seccomp par défaut
  de Docker, plus une règle qui autorise `clone`, `unshare` et `setns` sans `CAP_SYS_ADMIN`
  (provenance et licence dans `docker/seccomp-chrome.NOTICE`). `FARM_SECCOMP=default` garde le
  profil de Docker, `FARM_SECCOMP=<chemin>` en impose un autre.
- Le script de démarrage choisit seul (`CHROME_SANDBOX=auto`) : sandbox active si
  `unshare --user --map-root-user --pid --net` réussit, sinon `--no-sandbox` avec un message
  clair dans le journal. `CHROME_SANDBOX=on|off` force le choix ; en root, elle est toujours coupée
  (Chrome refuse). `CHROME_NO_SANDBOX=1` reste accepté.
- L'image crée `/tmp/.X11-unix` (mode 1777).

## Alternatives écartées

- Garder la sandbox setuid avec `--cap-add SYS_ADMIN` : donne au conteneur bien plus de droits que nécessaire.
- `--security-opt seccomp=unconfined` : coupe tout le filtrage seccomp du conteneur pour un seul besoin.
- `--no-sandbox` systématique : une page malveillante qui exploite une faille du moteur de rendu
  atteint directement le conteneur et le profil.

## Conséquences

- Remplace l'ADR 0005.
- Sur un hôte Ubuntu 24.04, AppArmor bloque aussi les espaces de noms utilisateur non privilégiés :
  il faut `sysctl kernel.apparmor_restrict_unprivileged_userns=0` (ou un profil AppArmor dédié),
  sinon le repli `--no-sandbox` s'applique. La CI le fait et vérifie que la sandbox est active.
- Vérifié en local avec un utilisateur non root : sandbox active, Chrome démarre.
