# 0005. Garder la sandbox de Chrome (setuid) plutôt que `--no-sandbox`

- Statut : Remplacée par 0032
- Date : 2026-12-20

## Contexte

Dans Docker, la sandbox par espaces de noms utilisateur est souvent bloquée. La solution courante est `--no-sandbox`, qui affiche un bandeau d'avertissement (visible et qui décale le viewport) et retire une protection contre les pages malveillantes.

## Décision

Le binaire `chrome_sandbox` est rendu setuid root dans l'image et désigné par `CHROME_DEVEL_SANDBOX`. Le conteneur tourne avec l'UID de l'utilisateur hôte. `CHROME_NO_SANDBOX=1` reste disponible en secours.

## Alternatives écartées

- `--no-sandbox` : bandeau, moins de sécurité.
- Lancer le conteneur en `--privileged` ou avec `SYS_ADMIN` : ouvre beaucoup trop de droits.

## Conséquences

- Si le setuid ne fonctionne pas sur un hôte donné (option `no-new-privileges`), il faudra passer par un profil seccomp adapté à Chrome.
- Non testé dans le conteneur au moment du premier jet (pas d'accès Docker Hub dans la session).
