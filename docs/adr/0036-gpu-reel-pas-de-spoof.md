# 0036. Pas de falsification du moteur WebGL : un vrai GPU, ou SwiftShader assumé

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Sans GPU, WebGL annonce « SwiftShader », ce qui trahit un rendu logiciel. On pourrait surcharger `getParameter` pour annoncer une autre carte. Mais une surcharge en JavaScript se repère (`toString`, descripteurs, workers et `OffscreenCanvas` qui redonnent la vraie valeur), et tout le reste (empreinte de rendu, extensions, limites, temps de calcul, adaptateur WebGPU) continue de décrire SwiftShader. Une incohérence est un signal plus fort qu'un rendu logiciel, que de vrais utilisateurs ont aussi (machines virtuelles, bureaux à distance). Par ailleurs, l'ancien mode `--gpu` passait par OpenGL via X, qui reste logiciel sous Xvfb, et le conteneur n'avait pas le droit d'ouvrir le GPU.

## Décision

Aucune falsification de l'empreinte graphique. Pour un rendu crédible : `--gpu`, qui monte `/dev/dri`, ajoute au conteneur les groupes des nœuds du GPU, et fait parler Chrome directement au GPU par ANGLE sur Vulkan (`--gpu-backend vulkan`, pilotes Mesa dans l'image), avec `gl-egl` et `gl` en alternatives. `doctor` vérifie que WebGL et WebGPU décrivent le même GPU (sonde lancée dans une page locale, contexte sécurisé). `test/gpu-check.sh` essaie les trois moteurs sur une vraie machine et résume le résultat.

## Alternatives écartées

- Surcharger `getParameter` ou les extensions WebGL : repérable, et contraire à l'ADR 0008.
- Navigateur « anti-detect » modifié : maintenance lourde, et toujours incohérent avec le rendu réel.
- Désactiver WebGL : plus suspect encore.

## Conséquences

- Validé le 2026-12-20 sur la machine de test (AMD Radeon 680M, pilote amdgpu, Podman sans root) : `vulkan` donne un rendu matériel, WebGL « ANGLE (AMD, Vulkan 1.4.305 (AMD Radeon 680M (RADV REMBRANDT)…), radv) » et WebGPU « amd rdna-2 », cohérents entre eux. `gl-egl` et `gl` retombent sur llvmpipe (logiciel) sous Xvfb. `vulkan` reste donc le défaut ; les deux autres ne servent qu'au diagnostic.
- Point à surveiller avec `farm rank` : un vrai Chrome de bureau sous Linux passe plus souvent par OpenGL que par Vulkan, donc « Vulkan » dans le nom du moteur peut être moins courant. Obtenir OpenGL matériel demanderait un vrai serveur d'affichage sur le GPU (compositeur Wayland sans écran) à la place de Xvfb.
- Aucune machine de CI n'a de GPU : la vérification se refait avec `test/gpu-check.sh` après chaque changement d'image ou de pilote.
- Les GPU NVIDIA à pilote propriétaire ne sont pas couverts (pilotes Mesa seulement).
