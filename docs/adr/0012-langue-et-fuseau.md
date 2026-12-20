# 0012. Langue via `LANGUAGE` et `--accept-lang`, fuseau via `TZ`

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Test du premier jet : sous Linux, `--lang=fr-FR` ne change pas `navigator.languages`, qui restait à `en-US`. Une langue ou un fuseau incohérents avec l'IP du proxy sont des signaux forts.

## Décision

Le script de démarrage exporte `LANGUAGE` (langue de l'interface) et passe `--accept-lang=<langue>,<langue courte>,en-US,en` (langues annoncées aux sites, surchargeables par `ACCEPT_LANG`). Le fuseau vient de `TZ`. Les trois sont des réglages du profil (`farm create --tz --lang --accept-lang`).

## Alternatives écartées

- Écrire `intl.accept_languages` dans les préférences du profil : marche, mais seulement au premier lancement et plus fragile.

## Conséquences

- Vérifié : `navigator.languages` = `fr-FR, fr, en-US, en`, fuseau `Europe/Paris`.
- À l'utilisateur de choisir un proxy cohérent avec la langue et le fuseau du profil.
