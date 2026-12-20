# 0013. WebGL par SwiftShader par défaut, GPU en option

- Statut : Acceptée, complétée par 0036 (mode GPU)
- Date : 2026-12-20

## Contexte

Test du premier jet : sous Xvfb sans GPU, WebGL est totalement absent depuis que Chrome n'active plus SwiftShader d'office. Une absence de WebGL est très suspecte.

## Décision

Par défaut, `--enable-unsafe-swiftshader` active le rendu logiciel. Avec `farm create --gpu`, le conteneur monte `/dev/dri` et Chrome utilise ANGLE sur OpenGL (pilotes Mesa présents dans l'image).

## Alternatives écartées

- Laisser WebGL absent : pire signal.
- Mesa llvmpipe via ANGLE/GL sous Xvfb : n'a pas donné de WebGL dans les tests.

## Conséquences

- Le moteur annoncé (« SwiftShader ») trahit un rendu logiciel. Pour les sites sensibles, préférer une machine avec GPU.
- Le mode `--gpu` n'est pas testé.
