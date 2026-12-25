#!/usr/bin/env bash
# Parcours d'agent complet en CLI, sur des pages locales. Utilisé par la CI.
# Prérequis : FARM_RUNTIME (local ou docker) et ce qu'il faut pour lancer un profil.
set -euo pipefail
cd "$(dirname "$0")/.."
FARM="./bin/farm"
export FARM_DIR="${FARM_DIR:-$(mktemp -d)}"
export FARM_HOLDER=e2e
FIXTURES="${FIXTURES_URL:-file://$PWD/test/fixtures}"
P=e2e

fail() { echo "ÉCHEC : $*" >&2; $FARM logs "$P" | tail -30 >&2 || true; exit 1; }
expect() { grep -q -- "$2" <<<"$1" || fail "$3 (attendu : $2)"$'\n'"$1"; }
ref() { grep -oE "$1 \\[ref=e[0-9]+\\]" <<<"$2" | head -1 | grep -oE 'e[0-9]+'; }

trap '$FARM stop "$P" --force >/dev/null 2>&1 || true' EXIT

BROWSER_ARGS=()
[[ -n "${E2E_BROWSER:-}" ]] && BROWSER_ARGS=(--browser "$E2E_BROWSER")
$FARM create "$P" "${BROWSER_ARGS[@]}" --tz America/Bogota --lang es-CO --proxy none >/dev/null

out=$($FARM open "$P" "$FIXTURES/login.html")
echo "$out"
expect "$out" '« Connexion »' "titre après open"
expect "$out" 'textbox "E-mail"' "champ e-mail visible"
grep -q "Texte de présentation" <<<"$out" && fail "le mode interactif ne doit pas montrer le texte"

email=$(ref 'textbox "E-mail"' "$out"); pass=$(ref 'textbox "Mot de passe"' "$out")
check=$(ref 'checkbox "Rester connecté"' "$out"); submit=$(ref 'button "Se connecter"' "$out")

out=$($FARM fill "$P" "$email" "agent@exemple.co")
expect "$out" 'value="agent@exemple.co"' "diff après fill"
$FARM fill "$P" "$pass" "secret123" --quiet
out=$($FARM click "$P" "$check")
expect "$out" 'checked' "case cochée"

# Un autre agent ne peut pas prendre le profil pendant ce temps.
if FARM_HOLDER=intrus $FARM snap "$P" >/dev/null 2>&1; then fail "le bail aurait dû refuser un autre agent"; fi

stats=$($FARM eval "$P" "document.body.dataset.stats")
echo "stats : $stats"
expect "$stats" '"untrusted":0' "événements isTrusted"
expect "$($FARM eval "$P" "navigator.webdriver")" 'false' "navigator.webdriver"

out=$($FARM click "$P" "$submit")   # bouton en bas : défilement à la molette puis envoi
echo "$out"
expect "$out" '« Bienvenue »' "navigation après envoi du formulaire"
expect "$($FARM text "$P")" 'Connecté en tant que agent@exemple.co' "texte de la page"

out=$($FARM back "$P")
expect "$out" '« Connexion »' "retour arrière"

# Détection automatique d'incident, puis retrait du faux positif.
out=$($FARM open "$P" "$FIXTURES/challenge.html")
expect "$out" 'incident probable : captcha' "détection automatique d'un défi"
expect "$($FARM incident "$P" --undo)" 'retiré : captcha' "retrait de l'incident"
$FARM incident "$P" checkpoint --site test.local --note e2e >/dev/null
rank=$($FARM rank)
echo "$rank"
expect "$rank" "${E2E_BROWSER:-chrome}" "classement"
$FARM back "$P" --quiet

shot=$($FARM shot "$P")
[[ -s "$shot" ]] || fail "capture vide"

doc=$($FARM doctor "$P" || true)
echo "$doc"
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  # shellcheck disable=SC2016  # backquotes Markdown, pas une substitution
  printf '### doctor : %s (%s)\n```\n%s\n```\n' "${E2E_BROWSER:-défaut}" "${FARM_RUNTIME:-docker}" "$doc" >>"$GITHUB_STEP_SUMMARY"
fi
expect "$doc" '✓ langue' "doctor : langue"
expect "$doc" '✓ fuseau' "doctor : fuseau"
expect "$doc" '✓ navigator.webdriver' "doctor : webdriver"

if [[ "${E2E_EXPECT_SANDBOX:-0}" == "1" ]]; then
  expect "$($FARM logs "$P")" 'sandbox de Chrome : active' "sandbox de Chrome active"
fi

$FARM release "$P" >/dev/null
$FARM stop "$P"

# noVNC n'a pas de mot de passe : il répond sur l'URL annoncée, et seulement en boucle locale.
vnc_url=$($FARM start "$P" --vnc 2>&1 >/dev/null | grep -oE 'http://127\.0\.0\.1:[0-9]+/vnc\.html') || fail "URL noVNC absente"
curl -fsS --retry 10 --retry-delay 1 --retry-all-errors -o /dev/null "$vnc_url" || fail "noVNC ne répond pas sur $vnc_url"
vnc_port=$(grep -oE ':[0-9]+/' <<<"$vnc_url" | tr -d ':/')
listen=$(ss -Hltn "sport = :$vnc_port" | awk '{print $4}')
echo "noVNC écoute sur : $listen"
[[ "$listen" == "127.0.0.1:$vnc_port" ]] || fail "noVNC exposé hors de la boucle locale : $listen"
$FARM stop "$P" --force

# Garde anti-rétrogradation : un profil écrit par une version plus récente ne démarre pas.
LAST="$FARM_DIR/$P/user-data/Last Version"
cp "$LAST" "$LAST.bak"
echo "999.0.0.0" >"$LAST"
if out=$($FARM start "$P" 2>&1); then fail "le profil aurait dû refuser de démarrer"; fi
expect "$out" 'plus récent' "garde anti-rétrogradation"
mv "$LAST.bak" "$LAST"
echo "OK : parcours e2e réussi"
