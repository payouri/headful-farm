---
name: browser-farm
description: Naviguer sur un vrai site web avec un profil Chrome isolé (headful, sessions persistantes) via la CLI `farm` — ouvrir une page, lire ses éléments, cliquer, remplir un formulaire, lire le texte. À utiliser dès qu'une tâche demande d'agir dans un navigateur avec un profil géré par agent-browser-farm.
---

# Naviguer avec `farm`

Chaque profil est un Chrome headful isolé, avec ses cookies, son fuseau, sa langue et son proxy.
Les commandes lancent le profil si besoin et te réservent un bail : aucun autre agent ne peut le
piloter tant que tu t'en sers (le bail est prolongé à chaque commande, 10 min par défaut).

Identifie-toi une fois pour toute la session : `export FARM_HOLDER=<ton-nom-de-tâche>`.

## Boucle de travail

1. `farm open <profil> <url>` : affiche l'URL, le titre et les éléments interactifs.
2. Repère la ref de l'élément visé (`[ref=e123]`).
3. Agis : `farm click <profil> e123`, `farm fill <profil> e45 "texte"`, `farm press <profil> Enter`.
4. Lis la sortie de l'action :
   - `→ url « titre »` suivi d'éléments : tu as changé de page, les anciennes refs ne valent plus ;
   - lignes `+` / `-` : ce qui est apparu ou a disparu sur la même page ;
   - `(aucun changement)` : l'action n'a rien modifié de visible dans les éléments interactifs.
5. Recommence. À la fin : `farm release <profil>`.

## Lire au moindre coût

Par ordre de coût croissant, et n'utilise le suivant que si le précédent ne suffit pas :

| Besoin | Commande |
|---|---|
| Ce qui a changé | `farm diff <profil>` |
| Ce sur quoi agir | `farm snap <profil>` (éléments interactifs et titres) |
| Lire le contenu | `farm text <profil>` |
| Structure complète | `farm snap <profil> --full` |
| Une valeur précise | `farm eval <profil> "document.querySelector('…').textContent"` |
| Voir la page | `farm shot <profil>` puis lire l'image (cher : dernier recours) |

Une sortie trop longue est coupée et le complet est écrit dans un fichier dont le chemin est
affiché : cherche dedans avec `grep` plutôt que de relancer sans limite.

## Toutes les commandes

```
farm open <p> <url>                 farm snap <p> [--full]        farm diff <p> [--full]
farm click <p> <ref> [--double]     farm hover <p> <ref>          farm scroll <p> <pixels|ref>
farm fill <p> <ref> "<texte>" [--append]                          farm type <p> "<texte>"
farm press <p> <touche>             (Enter, Tab, Escape, ArrowDown, Ctrl+a…)
farm back <p>   farm url <p>   farm tabs <p>   farm tab <p> <n>
farm text <p>   farm shot <p> [--out f.jpg]   farm eval <p> "<expr>"
farm release <p>   farm ls   farm doctor <p>   farm incident <p> <type> [--site …]   farm rank
Options : --max <caractères>  --quiet (pas de sortie après l'action)  --as <agent>
```

## Règles

- Les refs viennent du dernier `snap`/`open`/action. Après un changement de page, reprends-les
  dans la nouvelle sortie ; n'en invente jamais.
- `fill` vide le champ avant de taper (`--append` pour ajouter). `type` tape là où est le focus.
- Si `click` prévient qu'un élément recouvrait la cible, regarde le `diff` ou le `snap` : une
  bannière (cookies, modale) est probablement à fermer d'abord.
- Les actions sont lentes exprès (souris et frappe humaines) : n'enchaîne pas des dizaines de
  clics inutiles, et ne contourne pas ce rythme.
- Si une sortie commence par `⚠ incident probable`, arrête-toi et préviens l'humain : l'incident
  est déjà noté dans le journal. Si c'est manifestement un faux positif, `farm incident <p> --undo`.
- Captcha, double authentification, demande de connexion : arrête-toi et demande à l'humain.
- Signale ce que la détection automatique ne voit pas, avec le site concerné :
  `farm incident <p> logout|checkpoint|blocked|captcha|ratelimit|other --site <domaine> --note "…"`.
  Ces signalements servent à classer les navigateurs (`farm rank`) : ne les invente pas, ne les omets pas.
  Il peut prendre la main avec `farm restart <p> --vnc` puis ouvrir l'URL noVNC affichée.
- Ne crée pas, ne supprime pas et ne modifie pas de profil (`create`, `rm`, `set`) sans qu'on te le demande.
- Si une commande répond qu'un profil est pris par un autre agent, n'utilise pas `release` pour
  le lui retirer : prends un autre profil (`farm ls`) ou demande.
