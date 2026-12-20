# 0004. Chrome for Testing à version figée

- Statut : Remplacée par 0033
- Date : 2026-12-20

## Contexte

Un profil migré par une version plus récente de Chrome ne peut pas revenir en arrière. Une mise à jour automatique peut casser des profils en production ou changer des signaux d'empreinte du jour au lendemain.

## Décision

L'image installe Chrome for Testing à une version précise (`ARG CHROME_VERSION`, 158.0.8127.107 au départ). Changer de version est un acte volontaire : `farm build --chrome-version …`.

## Alternatives écartées

- Paquet `google-chrome-stable` du dépôt apt de Google : se met à jour, versions anciennes difficiles à obtenir.
- Chromium de Debian : en retard sur Chrome, empreinte différente de Chrome.

## Conséquences

- Il faut suivre les versions et monter régulièrement : une version trop vieille devient elle-même un signal (User-Agent ancien).
- Avant de monter, sauvegarder les profils.
- Constaté le 2026-12-20 : Chrome for Testing affiche un bandeau « réservé aux tests automatisés » sous la barre d'adresse. Il réduit le viewport d'environ 57 px, ce qui se lit dans `outerHeight - innerHeight` (143 px au lieu de ~86). Voir l'ADR 0033.
