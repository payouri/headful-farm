# 0014. Hygiène du profil au démarrage et arrêt propre

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Un arrêt brutal laisse des verrous (`SingletonLock`…) qui empêchent Chrome de rouvrir le profil, et une bulle « restaurer la session ». Les caches grossissent sans fin.

## Décision

Au démarrage : suppression des verrous `Singleton*`, session précédente marquée comme fermée proprement dans `Default/Preferences`, purge des caches jetables (`Cache`, `Code Cache`, `GPUCache`, caches de shaders), `PURGE_CACHE=0` pour les garder. Cookies, Local Storage et IndexedDB sont toujours conservés. À l'arrêt : SIGTERM à Chrome, jusqu'à 15 s d'attente dans le script, 20 s côté Docker (`--stop-timeout`), puis SIGKILL. `--hide-crash-restore-bubble` en filet de sécurité. Si Chrome meurt seul, le conteneur s'arrête et l'orchestrateur décide de relancer.

## Alternatives écartées

- Redémarrage automatique Docker (`--restart`) : masque les crashs et peut boucler.
- Garder les caches : démarrages plus rapides mais disque qui gonfle.

## Conséquences

- Vérifié : après arrêt, `exit_type` vaut `SessionEnded`.
- Premier chargement de chaque site un peu plus lent après purge.
