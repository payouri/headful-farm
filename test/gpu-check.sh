#!/usr/bin/env bash
# Teste le rendu GPU sur une vraie machine (ex. la machine de test), sans droits root.
#   git clone <url-du-dépôt> agent-browser-farm && agent-browser-farm/test/gpu-check.sh
# Construit l'image (Chrome seul), lance un profil sans GPU puis un par moteur
# (vulkan, gl-egl, gl), lit ce que voit la page, et affiche un résumé à recoller.
# Options : --no-build (réutiliser l'image), --keep (garder les profils de test).
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

BUILD=1; KEEP=0
for a in "$@"; do
  case "$a" in
    --no-build) BUILD=0 ;;
    --keep) KEEP=1 ;;
    *) echo "option inconnue : $a" >&2; exit 2 ;;
  esac
done

say() { printf '\n== %s\n' "$*"; }

# --- Node 22 sans root, si besoin ---------------------------------------------------
node_major() { node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/'; }
if [[ "$(node_major)" -lt 22 ]] 2>/dev/null || ! command -v node >/dev/null; then
  NODE_DIR="$HOME/.cache/agent-browser-farm/node"
  if [[ ! -x "$NODE_DIR/bin/node" ]]; then
    say "téléchargement de Node 22 dans $NODE_DIR"
    base="https://nodejs.org/dist/latest-v22.x"
    file="$(curl -fsSL "$base/SHASUMS256.txt" | grep -oE 'node-v22[^ ]*-linux-x64\.tar\.xz' | head -1)"
    mkdir -p "$NODE_DIR"
    curl -fsSL "$base/$file" | tar -xJ -C "$NODE_DIR" --strip-components=1
  fi
  export PATH="$NODE_DIR/bin:$PATH"
fi
echo "node $(node -v)"
npm ci --silent >/dev/null 2>&1 || npm ci

# --- Machine -------------------------------------------------------------------------
say "machine"
uname -srm
# Docker seulement si son démon répond (le client peut être installé sans le service).
if [[ -n "${FARM_DOCKER_BIN:-}" ]]; then ENGINE="$FARM_DOCKER_BIN"
elif command -v docker >/dev/null && timeout 5 docker info >/dev/null 2>&1; then ENGINE=docker
elif command -v podman >/dev/null; then ENGINE=podman
else echo "ni Docker (démon actif) ni Podman : rien pour lancer les conteneurs"; exit 1; fi
echo "moteur de conteneurs : $ENGINE ($("$ENGINE" --version 2>/dev/null))"
if [[ "$ENGINE" == *podman* ]]; then
  echo "podman sans root : $("$ENGINE" info --format '{{.Host.Security.Rootless}}' 2>/dev/null)"
fi
echo "groupes : $(id -nG)"
GPU_OK=1
if [[ -d /dev/dri ]]; then
  ls -l /dev/dri
  for c in /sys/class/drm/card[0-9]; do
    [[ -e "$c/device/vendor" ]] || continue
    v="$(cat "$c/device/vendor")"; d="$(cat "$c/device/device")"
    drv="$(basename "$(readlink -f "$c/device/driver")")"
    case "$v" in 0x8086) n=Intel ;; 0x1002) n=AMD ;; 0x10de) n=NVIDIA ;; *) n=inconnu ;; esac
    echo "$(basename "$c") : $n ($v:$d), pilote $drv"
  done
  for r in /dev/dri/renderD*; do
    if [[ -r "$r" && -w "$r" ]]; then echo "accès à $r : oui"; else echo "accès à $r : NON"; GPU_OK=0; fi
  done
else
  echo "pas de /dev/dri : aucun GPU exploitable"; GPU_OK=0
fi
if [[ "$GPU_OK" == 0 ]]; then
  echo "→ sans accès en lecture/écriture au nœud render, le conteneur ne verra pas le GPU."
  echo "  En SSH, l'accès « de session » ne s'applique pas : ajoute l'utilisateur au groupe du nœud"
  echo "  (souvent render : sudo usermod -aG render \$USER), puis reconnecte-toi."
fi

# --- Image ---------------------------------------------------------------------------
export FARM_DIR; FARM_DIR="$(mktemp -d)"
export FARM_RUNTIME=docker FARM_DOCKER_BIN="$ENGINE"
if [[ "$BUILD" == 1 ]]; then
  say "construction de l'image (chrome seul, quelques minutes la première fois)"
  ./bin/farm build --browsers chrome || { echo "échec de la construction"; exit 1; }
fi

# --- Essais --------------------------------------------------------------------------
declare -a SUMMARY
run_case() {
  local name="$1"; shift
  say "profil $name"
  ./bin/farm create "$name" --proxy none "$@" >/dev/null 2>&1
  local out doc log verdict webgl webgpu
  if out="$(./bin/farm start "$name" 2>&1)"; then
    doc="$(./bin/farm doctor "$name" 2>&1)"
    log="$(./bin/farm logs "$name" 2>&1 | grep -E 'entrypoint|GPU|ERROR:gpu|vulkan|EGL' | grep -v keysym | tail -15)"
    echo "$doc" | grep -E 'webgl|webgpu|interface|navigator'
    echo "$log"
    webgl="$(echo "$doc" | grep -E '^. webgl' | sed -E 's/^. webgl +//')"
    webgpu="$(echo "$doc" | grep -E '^. webgpu' | sed -E 's/^. webgpu +//')"
    if [[ -z "$webgl" || "$webgl" == absent ]]; then verdict="pas de WebGL"
    elif grep -qiE 'swiftshader|llvmpipe|logiciel' <<<"$webgl"; then verdict="logiciel"
    else verdict="MATÉRIEL"; fi
    ./bin/farm stop "$name" --force >/dev/null 2>&1
  else
    verdict="échec du démarrage"; webgl="-"; webgpu="-"
    echo "$out" | tail -20
  fi
  SUMMARY+=("$(printf '%-10s %-20s webgl=%s | webgpu=%s' "$name" "$verdict" "$webgl" "$webgpu")")
}

run_case sans-gpu
run_case vulkan --gpu-backend vulkan
run_case gl-egl --gpu-backend gl-egl
run_case gl --gpu-backend gl

if [[ "$KEEP" == 1 ]]; then echo "profils gardés dans $FARM_DIR"; else rm -rf "$FARM_DIR"; fi

say "RÉSUMÉ À COLLER"
echo "machine : $(uname -srm), $ENGINE, accès GPU : $([[ $GPU_OK == 1 ]] && echo oui || echo non)"
printf '%s\n' "${SUMMARY[@]}"
