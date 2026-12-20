# Décisions d'architecture (ADR)

Une décision par fichier : contexte, décision, alternatives écartées, conséquences.
Pour en ajouter une : copier `template.md`, prendre le numéro suivant, ajouter une ligne ici.

| N° | Décision | Statut |
|---|---|---|
| 0001 | [Consigner les décisions dans des ADR](0001-consigner-les-decisions.md) | Acceptée |
| 0002 | [Un conteneur Docker par profil](0002-un-conteneur-par-profil.md) | Acceptée |
| 0003 | [Chrome headful sur écran virtuel Xvfb](0003-headful-sur-xvfb.md) | Acceptée |
| 0004 | [Chrome for Testing à version figée](0004-chrome-for-testing-version-figee.md) | Remplacée par 0033 |
| 0005 | [Garder la sandbox de Chrome (setuid) plutôt que `--no-sandbox`](0005-sandbox-setuid.md) | Remplacée par 0032 |
| 0006 | [Relais CDP via socat, publié sur 127.0.0.1 uniquement](0006-relais-cdp-boucle-locale.md) | Acceptée |
| 0007 | [Client CDP maison sans dépendance plutôt que Playwright ou Puppeteer](0007-client-cdp-maison.md) | Acceptée |
| 0008 | [Jamais `Runtime.enable`, JavaScript seulement dans un monde isolé](0008-pas-de-runtime-enable.md) | Acceptée |
| 0009 | [Lecture de page par arbre d'accessibilité compact, refs stables et diff](0009-snapshot-accessibilite.md) | Acceptée |
| 0010 | [Trajectoires de souris réalistes plutôt qu'émulation tactile](0010-souris-humaine.md) | Acceptée |
| 0011 | [Frappe par `Input.dispatchKeyEvent` plutôt que `Input.insertText`](0011-clavier-dispatchkeyevent.md) | Acceptée |
| 0012 | [Langue via `LANGUAGE` et `--accept-lang`, fuseau via `TZ`](0012-langue-et-fuseau.md) | Acceptée |
| 0013 | [WebGL par SwiftShader par défaut, GPU en option](0013-webgl-swiftshader.md) | Acceptée, complétée par 0036 |
| 0014 | [Hygiène du profil au démarrage et arrêt propre](0014-hygiene-du-profil.md) | Acceptée |
| 0015 | [Orchestrateur `farm` en CLI sur le binaire docker, profils sur disque](0015-orchestrateur-cli.md) | Acceptée, complétée par 0019, 0020, 0030 |
| 0016 | [Un proxy par profil, sans identifiants dans Chrome](0016-proxy-par-profil.md) | Acceptée |
| 0017 | [`--from` copie un profil modèle, jamais une identité connectée](0017-profil-modele.md) | Acceptée |
| 0018 | [TypeScript sur Node ≥ 22.4, exécuté par tsx](0018-stack-typescript-node.md) | Acceptée |
| 0019 | [Gestion des profils dans une bibliothèque `Farm`, la CLI n'est qu'une façade](0019-api-farm-bibliotheque.md) | Acceptée |
| 0020 | [Runtime local en plus de Docker](0020-runtime-local.md) | Acceptée |
| 0021 | [Un seul agent par profil, par bail sur fichier avec heartbeat](0021-baux-exclusifs.md) | Acceptée |
| 0022 | [Arrêt des profils inactifs par commande (`farm reap`), pas par démon](0022-arret-des-inactifs.md) | Acceptée |
| 0023 | [`farm doctor` compare l'empreinte annoncée aux réglages du profil](0023-doctor-empreinte.md) | Acceptée |
| 0024 | [Sauvegarde en `.tar.gz` d'un profil arrêté, l'archive est un secret](0024-sauvegardes.md) | Acceptée |
| 0025 | [Réglages (`profile.json`) et état (`state.json`) séparés, écritures atomiques](0025-config-et-etat-separes.md) | Acceptée |
| 0026 | [Les agents pilotent le navigateur par la CLI et un skill, pas par un serveur MCP](0026-cli-et-skill-plutot-que-mcp.md) | Acceptée |
| 0027 | [En CLI, bail lié au nom du détenteur et prolongé à chaque commande](0027-bail-cli-par-detenteur.md) | Acceptée |
| 0028 | [État de session et sorties volumineuses gardés sur disque](0028-etat-de-session-sur-disque.md) | Acceptée |
| 0029 | [Après une action : la nouvelle page ou seulement ce qui a changé](0029-sortie-apres-action.md) | Acceptée |
| 0030 | [Profils dans `~/.agent-browser-farm/profiles` par défaut](0030-profils-hors-du-depot.md) | Acceptée |
| 0031 | [CI GitHub Actions à chaque push sur `main` et sur les PR](0031-ci-github-actions.md) | Acceptée |
| 0032 | [Sandbox de Chrome par espaces de noms utilisateur, avec un profil seccomp dédié](0032-sandbox-espaces-de-noms.md) | Acceptée |
| 0033 | [Une image avec trois navigateurs, choisi par profil (Chrome stable par défaut)](0033-image-multi-navigateurs.md) | Acceptée |
| 0034 | [Refuser d'ouvrir un profil écrit par une version plus récente du navigateur](0034-garde-anti-retrogradation.md) | Acceptée |
| 0035 | [Journal d'usage, détection prudente des incidents, classement des navigateurs](0035-journal-et-classement.md) | Acceptée |
| 0036 | [Pas de falsification du moteur WebGL : un vrai GPU, ou SwiftShader assumé](0036-gpu-reel-pas-de-spoof.md) | Acceptée |
| 0037 | [Podman accepté comme moteur de conteneurs, avec ou sans root](0037-podman.md) | Acceptée |
