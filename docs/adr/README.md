# Décisions d'architecture (ADR)

Une décision par fichier : contexte, décision, alternatives écartées, conséquences.
Pour en ajouter une : copier `template.md`, prendre le numéro suivant, ajouter une ligne ici.

| N° | Décision | Statut |
|---|---|---|
| 0001 | [Consigner les décisions dans des ADR](0001-consigner-les-decisions.md) | Acceptée |
| 0002 | [Un conteneur Docker par profil](0002-un-conteneur-par-profil.md) | Acceptée |
| 0003 | [Chrome headful sur écran virtuel Xvfb](0003-headful-sur-xvfb.md) | Acceptée |
| 0004 | [Chrome for Testing à version figée](0004-chrome-for-testing-version-figee.md) | Acceptée |
| 0005 | [Garder la sandbox de Chrome (setuid) plutôt que `--no-sandbox`](0005-sandbox-setuid.md) | Acceptée |
| 0006 | [Relais CDP via socat, publié sur 127.0.0.1 uniquement](0006-relais-cdp-boucle-locale.md) | Acceptée |
| 0007 | [Client CDP maison sans dépendance plutôt que Playwright ou Puppeteer](0007-client-cdp-maison.md) | Acceptée |
| 0008 | [Jamais `Runtime.enable`, JavaScript seulement dans un monde isolé](0008-pas-de-runtime-enable.md) | Acceptée |
| 0009 | [Lecture de page par arbre d'accessibilité compact, refs stables et diff](0009-snapshot-accessibilite.md) | Acceptée |
| 0010 | [Trajectoires de souris réalistes plutôt qu'émulation tactile](0010-souris-humaine.md) | Acceptée |
| 0011 | [Frappe par `Input.dispatchKeyEvent` plutôt que `Input.insertText`](0011-clavier-dispatchkeyevent.md) | Acceptée |
| 0012 | [Langue via `LANGUAGE` et `--accept-lang`, fuseau via `TZ`](0012-langue-et-fuseau.md) | Acceptée |
| 0013 | [WebGL par SwiftShader par défaut, GPU en option](0013-webgl-swiftshader.md) | Acceptée |
| 0014 | [Hygiène du profil au démarrage et arrêt propre](0014-hygiene-du-profil.md) | Acceptée |
| 0015 | [Orchestrateur `farm` en CLI sur le binaire docker, profils sur disque](0015-orchestrateur-cli.md) | Acceptée |
| 0016 | [Un proxy par profil, sans identifiants dans Chrome](0016-proxy-par-profil.md) | Acceptée |
| 0017 | [`--from` copie un profil modèle, jamais une identité connectée](0017-profil-modele.md) | Acceptée |
| 0018 | [TypeScript sur Node ≥ 22.4, exécuté par tsx](0018-stack-typescript-node.md) | Acceptée |
