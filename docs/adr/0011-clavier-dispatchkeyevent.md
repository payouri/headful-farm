# 0011. Frappe par `Input.dispatchKeyEvent` plutôt que `Input.insertText`

- Statut : Acceptée
- Date : 2026-12-20

## Contexte

`Input.insertText` remplit un champ sans déclencher `keydown` ni `keyup` : un site qui écoute le clavier voit du texte apparaître sans frappe.

## Décision

Chaque caractère produit un `keyDown` (avec texte) puis un `keyUp`, avec un temps d'appui et un délai entre touches tirés au hasard (environ 55 mots/minute, pauses après espaces et ponctuation, rares pauses de réflexion). `fill()` vide le champ par Ctrl+A puis Retour arrière avant de taper.

## Alternatives écartées

- `insertText` : instantané mais repérable.
- Coller via le presse-papiers : rare chez un humain pour un formulaire.

## Conséquences

- Taper un long texte est lent ; on pourra ajouter un mode « coller » pour les longs messages.
- Les caractères accentués n'ont pas de code physique (`code` vide) : seul le texte est envoyé.
