# headful-farm

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

Une ferme de profils Chrome **headful** pour agents IA. Chaque profil vit dans son propre conteneur
Docker, avec ses cookies, sa langue, son fuseau et son proxy, et se pilote avec la commande `farm`.

« Headful » veut dire que Chrome s'affiche pour de vrai, avec sa fenêtre et ses barres. Il tourne
sur un écran virtuel (Xvfb) : il ne touche ni à ton bureau, ni à ta souris, ni à ton focus.

Trois objectifs :

- **Discret** : pas de `--enable-automation`, pas de `Runtime.enable`, aucun script injecté dans la page,
  souris et clavier qui se comportent comme un humain.
- **Durable** : version de Chrome figée, profils persistants sur disque, arrêt propre, verrous et caches nettoyés.
- **Économe en tokens** : l'agent lit un arbre d'accessibilité compact avec des refs, ou seulement les
  différences depuis l'étape précédente. Les captures d'écran sont réservées aux cas bloquants.

## Démarrage

```bash
npm install && npm link                    # `farm` disponible partout (sinon ./bin/farm)
farm build                                 # image Docker avec chrome, chromium et cft
farm create p1 --browser chrome --tz Europe/Paris --lang fr-FR --proxy http://ip:port --note "compte A"
farm doctor p1                             # l'empreinte colle-t-elle aux réglages ?
farm ls
```

Les profils vivent dans `~/.headful-farm/profiles` (`FARM_DIR` pour changer).
Sans Docker (Linux avec Xvfb et Chrome installés) : `FARM_RUNTIME=local`, et
`FARM_CHROME_BIN` si Chrome n'est pas trouvé tout seul.

## Utilisation par un agent (Claude Code…)

L'agent pilote le navigateur par la CLI, documentée par le skill
[`.claude/skills/browser-farm`](.claude/skills/browser-farm/SKILL.md) (à copier dans
`~/.claude/skills/` pour l'utiliser depuis d'autres projets). Pas de serveur MCP :
voir [ADR 0026](docs/adr/0026-cli-et-skill-plutot-que-mcp.md).

```console
$ export FARM_HOLDER=tache-42
$ farm open p1 https://exemple.fr/login        # lance le profil si besoin, prend le bail
→ https://exemple.fr/login « Connexion »
# Connexion
- heading "Connexion" [level=1]
- textbox "E-mail" [ref=e3] [required]
- textbox "Mot de passe" [ref=e15] [required]
- button "Se connecter" [ref=e24]
$ farm fill p1 e3 "moi@exemple.fr"
- textbox "E-mail" [ref=e3] [required]
+ textbox "E-mail" [ref=e3] [required] value="moi@exemple.fr"
$ farm click p1 e24                            # défile à la molette, trajectoire humaine, clic
→ https://exemple.fr/accueil « Bienvenue »
…
$ farm release p1
```

Chaque action n'affiche que la nouvelle page ou ce qui a changé, plafonné ; le contenu complet
part dans un fichier du profil dont le chemin est affiché.

## Comparer les navigateurs

L'image contient trois navigateurs ; chaque profil choisit le sien.

| `--browser` | Quoi | À savoir |
|---|---|---|
| `chrome` (défaut) | Chrome stable officiel | figé au build de l'image (`--chrome-version` si Google la garde encore) |
| `chromium` | paquet Debian | `doctor` vérifie les codecs H.264 / AAC, absents de certaines compilations |
| `cft` | Chrome for Testing | version exacte au choix, mais bandeau « tests automatisés » repérable |

```bash
farm build --browsers "chrome chromium"     # n'installer que certains navigateurs
farm create p-chrome --browser chrome   --proxy http://ip1:port
farm create p-chromium --browser chromium --proxy http://ip2:port
farm set p-chrome --browser cft             # changer de navigateur (au prochain démarrage)
```

Au fil de l'utilisation, le journal (`journal.jsonl` dans le dossier des profils) compte les pages
chargées et les incidents. Les plus évidents (captcha, `/checkpoint`, accès refusé, limite de
fréquence) sont détectés tout seuls ; les autres se signalent à la main :

```bash
farm incident p-chrome logout --site exemple.fr --note "déconnecté après 40 pages"
farm incident p-chrome --undo               # faux positif détecté automatiquement
farm rank --since 30d --site exemple.fr     # du plus repéré au moins repéré
```

Le score est la somme pondérée des incidents (blocage 10, vérification 4, déconnexion 3,
captcha 2, limite 2, autre 1) pour 100 pages. Il ne veut dire quelque chose qu'à usage
comparable : mêmes sites, même rythme, proxys de même qualité pour chaque navigateur.

Un profil écrit par une version plus récente refuse de s'ouvrir avec un navigateur plus
ancien : Chrome l'abîmerait ([ADR 0034](docs/adr/0034-garde-anti-retrogradation.md)).

## Gestion des profils

Côté code (orchestrateur, scripts), tout passe par `Farm` ; la CLI n'en est qu'une façade.

```ts
import { Farm, Browser } from "./src/index.ts";

const farm = new Farm();                       // profils dans ~/.headful-farm/profiles (ou $FARM_DIR)

// Bail exclusif : un seul agent par profil. Lance le profil si besoin,
// renouvelle le bail en tâche de fond tant que le processus vit.
const { endpoint, lease } = await farm.acquire("p1", { holder: "agent-42" });
// ou : await farm.acquireAny({ holder: "agent-42" }) → premier profil libre

const browser = await Browser.connect(endpoint);
// … travail de l'agent …
browser.close();
lease.release();                               // le profil reste lancé pour la tâche suivante
```

| Commande | Rôle |
|---|---|
| `create`, `set`, `rm` | créer, modifier (signale s'il faut redémarrer), supprimer (`--yes`) |
| `start`, `stop`, `restart` | `stop` refuse un profil tenu par un agent, sauf `--force` |
| `ls` | état, détenteur du bail, dernière activité, note |
| `reap --idle 15m` | arrête les profils sans bail inactifs : à planifier en cron |
| `release` | libère le bail d'un agent planté |
| `doctor` | langue, fuseau, écran, WebGL, codecs, `navigator.webdriver`, bandeaux, proxy |
| `incident`, `rank` | journal des incidents, classement des navigateurs |
| `backup [--stop]`, `restore [--name]` | archive `.tar.gz` sans caches, profil arrêté |

Chaque profil est un dossier : `profile.json` (réglages, modifiables à la main), `state.json`
(état), `lease.json` (bail en cours) et `user-data/` (le profil Chrome).

## API TypeScript (Page)

```ts
const page = await browser.page();
await page.goto("https://exemple.fr");
console.log(await page.snapshot({ interactiveOnly: true }));
// - heading "Connexion" [level=1]
// - textbox "E-mail" [ref=e17]
// - button "Se connecter" [ref=e20]
await page.fill("e17", "moi@exemple.fr");   // clic + Ctrl+A + frappe humaine
await page.click("e20");                     // trajectoire de souris, puis clic
console.log(await page.diff());              // seulement ce qui a changé
```

| Méthode | Rôle | Coût en tokens |
|---|---|---|
| `snapshot({ interactiveOnly })` | arbre d'accessibilité compact, refs `eNNN` | faible |
| `diff()` | lignes ajoutées ou retirées depuis le dernier instantané | très faible |
| `text(maxChars)` | `innerText` de la page, tronqué | faible |
| `screenshot({ maxWidth, quality })` | JPEG réduit en base64 | élevé, en dernier recours |
| `click(ref)`, `hover(ref)` | souris humaine, vérifie que rien ne recouvre l'élément | – |
| `fill(ref, texte)`, `type(texte)`, `press(touche)` | vrais événements clavier | – |
| `scroll(deltaY)` | molette, par crans | – |
| `evaluateIsolated(expr)` | JS dans un monde isolé, invisible pour le site | – |

Les refs viennent du `backendNodeId` de Chrome : elles restent stables tant que l'élément existe,
d'où la possibilité de n'envoyer que les différences.

## Choix techniques

**Isolation.** Un conteneur par profil, chacun avec son Xvfb, son `--user-data-dir` monté depuis
`profiles/<nom>/user-data`, ses limites mémoire et CPU. Chrome headful ignore `--remote-debugging-address`,
donc un relais `socat` expose le port CDP, que Docker ne publie que sur `127.0.0.1` de l'hôte.
**Quiconque accède à ce port contrôle tout le navigateur** : ne l'expose jamais ailleurs.

**Sandbox.** Chrome garde sa sandbox par espaces de noms utilisateur : les conteneurs sont lancés
avec un profil seccomp dérivé de celui de Docker (`docker/seccomp-chrome.json`). Si l'hôte bloque
ces espaces de noms (Ubuntu 24.04 : `sysctl kernel.apparmor_restrict_unprivileged_userns=0`),
le script repasse en `--no-sandbox` et le dit dans `farm logs`. Voir [ADR 0032](docs/adr/0032-sandbox-espaces-de-noms.md).

**Discrétion.** Vérifié sur Chrome 158 sous Xvfb : `navigator.webdriver` vaut `false`, les événements
souris et clavier sont `isTrusted`, `navigator.languages` et le fuseau suivent le profil.
Le client CDP n'active jamais le domaine `Runtime` et n'évalue du JS que dans un monde isolé.

**Souris.** Courbes de Bézier, durée selon la loi de Fitts, profil de vitesse « minimum jerk »,
léger tremblement, dépassement de la cible suivi d'une correction de temps en temps, point de clic
aléatoire dans l'élément. Pas d'émulation tactile : sur un poste de bureau, c'est plus suspect qu'utile.

**Durabilité.** Au démarrage, le script refuse un profil écrit par une version plus récente du
navigateur, supprime les verrous `Singleton*`, marque la session précédente comme fermée
proprement et vide les caches jetables (`PURGE_CACHE=0` pour les garder). Cookies, Local Storage
et IndexedDB sont conservés. À l'arrêt, Chrome a 20 s pour tout écrire. Les versions des
navigateurs ne changent qu'à la reconstruction de l'image.

Chaque choix est détaillé, avec les alternatives écartées, dans [`docs/adr`](docs/adr/README.md).

## Limites connues

- **Bandeau Chrome for Testing** : avec `--browser cft`, un bandeau « réservé aux tests automatisés »
  réduit le viewport d'environ 57 px (repérable). D'où `chrome` par défaut ([ADR 0033](docs/adr/0033-image-multi-navigateurs.md)).
- **WebGL** : sans GPU, le rendu passe par SwiftShader et le nom du moteur le dit. On ne le
  falsifie pas : une incohérence se repère mieux qu'un rendu logiciel ([ADR 0036](docs/adr/0036-gpu-reel-pas-de-spoof.md)).
  Avec un GPU Intel ou AMD sur l'hôte : `farm create p1 --gpu` (Chrome passe par Vulkan).
  Validé sur un Radeon 680M avec Podman sans root : rendu matériel, WebGL et WebGPU cohérents.
  `test/gpu-check.sh` refait l'essai sur une autre machine.
- **Proxy avec identifiants** : `--proxy-server` ne les accepte pas. Passe par un proxy local
  qui les ajoute (gost, 3proxy…).
- **Éléments cliquables sans rôle** (un `div` avec `onclick`) : invisibles dans l'arbre
  d'accessibilité. Utiliser `text()` ou `evaluateIsolated()` pour les trouver.
- **`--from`** copie un profil modèle (réglages, extensions). Ne copie pas un profil connecté
  vers une autre identité : deux profils avec les mêmes cookies sur deux IP, c'est le meilleur moyen
  de se faire repérer.
- Une IP, un fuseau et une langue par profil, toujours les mêmes : la cohérence dans le temps
  compte plus que n'importe quel réglage.

## Structure

```
docker/Dockerfile        image : Debian 13 + Xvfb + noVNC + navigateurs (install-browsers.sh)
docker/seccomp-chrome.json  profil seccomp pour la sandbox de Chrome
docker/entrypoint.sh     démarrage, hygiène du profil, arrêt propre (marche aussi hors Docker)
bin/farm                 lanceur de la CLI
src/cli.ts               CLI `farm` : profils (façade de src/farm)
src/cli-browser.ts       CLI `farm` : commandes navigateur pour les agents
src/farm/                profils : stockage, runtimes Docker et local, baux, doctor, sauvegardes
src/browser.ts           connexion à un Chrome lancé
src/cdp/connection.ts    client CDP sans dépendance (WebSocket natif)
src/cdp/page.ts          actions humaines + lecture économe
src/cdp/snapshot.ts      rendu compact de l'arbre d'accessibilité, diff
src/human/               souris, clavier, aléa
src/farm/session.ts      état entre deux commandes CLI (onglet, curseur, instantanés)
src/farm/journal.ts      journal d'usage, détection d'incidents, classement
.claude/skills/browser-farm/SKILL.md   mode d'emploi pour l'agent
test/unit, test/e2e.sh   tests unitaires et parcours agent complet (lancés par la CI)
test/gpu-check.sh        essai du rendu GPU sur une vraie machine
examples/demo.ts
```

Prérequis : Node ≥ 22.4, et Docker ou Podman (ou Linux + Xvfb + Chrome en runtime local).
