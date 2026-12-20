# 0026. Les agents pilotent le navigateur par la CLI et un skill, pas par un serveur MCP

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

Le serveur MCP était l'étape prévue. Les mesures publiées en 2026 vont dans l'autre sens pour les agents qui ont un shell (Claude Code, Copilot) : Microsoft annonce environ 114 000 tokens par tâche avec Playwright MCP contre 27 000 avec sa CLI, et oriente désormais les agents de code vers la CLI ; Scalekit mesure `gh` 10 à 32 fois moins cher que le MCP GitHub, avec plus de réussite. L'écart vient surtout du chargement de tous les schémas d'outils au départ et des instantanés complets renvoyés à chaque action. Smithery trouve à l'inverse de meilleurs taux de réussite avec des outils natifs bien décrits : le vrai clivage est « tout charger d'avance » contre « à la demande ».

## Décision

Les commandes navigateur sont des sous-commandes de `farm` (`open`, `snap`, `diff`, `click`, `fill`, `type`, `press`, `scroll`, `text`, `shot`, `eval`, `tabs`…), documentées par un skill (`.claude/skills/browser-farm/SKILL.md`) que l'agent ne charge qu'au besoin. La bibliothèque `Farm` reste derrière : un serveur MCP reste possible plus tard pour les clients sans shell (Claude Desktop).

## Alternatives écartées

- Serveur MCP d'abord : schémas chargés en permanence dans le contexte, pour des agents qui ont de toute façon un shell.
- Les deux tout de suite : double maintenance avant d'avoir des usages réels.

## Conséquences

- Chaque commande est un processus court : il faut garder l'état entre commandes sur disque (ADR 0028) et un bail sans processus (ADR 0027).
- Reconnexion CDP à chaque commande : quelques millisecondes, négligeable face aux délais humains des actions.
- Parcours de test complet (formulaire, case à cocher, défilement, envoi, retour) : sorties de quelques centaines de caractères par étape.

## Sources

- [Playwright CLI, documentation](https://playwright.dev/docs/getting-started-cli) et [comparatif CLI / MCP](https://testcollab.com/blog/playwright-cli) (~114 000 contre ~27 000 tokens)
- [Firecrawl, MCP vs CLI](https://firecrawl.dev/blog/mcp-vs-cli) (benchmark Scalekit, 75 runs sur GitHub)
- [Smithery, « MCP vs CLI Is the Wrong Fight »](https://smithery.ai/blog) (756 runs, résultat inverse sur des API bien décrites)
