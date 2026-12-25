#!/usr/bin/env bash
# Démarre Xvfb, (option) VNC, le relais CDP, puis Chrome sur le profil monté.
# Fonctionne aussi hors Docker : PROFILE_DIR=./p1 CHROME_BIN=$(which google-chrome) ./entrypoint.sh
set -euo pipefail

PROFILE_DIR="${PROFILE_DIR:-/profile}"
# Navigateur : BROWSER=chrome|chromium|cft parmi ceux installés dans l'image (/opt/browsers),
# ou CHROME_BIN pour un binaire précis (runtime local).
BROWSER="${BROWSER:-}"
CHROME_BIN="${CHROME_BIN:-}"
ALLOW_DOWNGRADE="${ALLOW_DOWNGRADE:-0}"
SCREEN_W="${SCREEN_W:-1280}"
SCREEN_H="${SCREEN_H:-800}"
DISPLAY_NUM="${DISPLAY_NUM:-99}"
BROWSER_LANG="${BROWSER_LANG:-fr-FR}"
# Langues annoncées aux sites (navigator.languages, en-tête Accept-Language).
ACCEPT_LANG="${ACCEPT_LANG:-${BROWSER_LANG},${BROWSER_LANG%%-*},en-US,en}"
# GPU=1 : /dev/dri monté, rendu matériel. Sinon WebGL passe par SwiftShader (logiciel, repérable).
GPU="${GPU:-0}"
# Sous Xvfb, OpenGL via X est logiciel : il faut un chemin qui parle directement au GPU.
# vulkan (ANGLE sur Vulkan, pilotes Mesa), gl-egl (ANGLE sur EGL), gl (ANGLE sur GLX, logiciel sous Xvfb).
GPU_BACKEND="${GPU_BACKEND:-vulkan}"
DEBUG_PORT="${DEBUG_PORT:-9222}"        # port interne de Chrome (127.0.0.1 seulement)
RELAY_PORT="${RELAY_PORT-9223}"         # port exposé par le relais socat ("" = pas de relais)
VNC="${VNC:-0}"
# noVNC n'a pas de mot de passe : boucle locale par défaut. L'image Docker écoute sur toutes les
# interfaces du conteneur, et Docker ne publie le port que sur 127.0.0.1 de l'hôte.
VNC_LISTEN="${VNC_LISTEN:-127.0.0.1:6080}"
VNC_RFB_PORT="${VNC_RFB_PORT:-5900}"    # port interne de x11vnc (127.0.0.1 seulement)
PURGE_CACHE="${PURGE_CACHE:-1}"
PROXY="${PROXY:-}"                      # ex. http://host:3128 ou socks5://host:1080 (sans identifiants)
EXTRA_CHROME_FLAGS="${EXTRA_CHROME_FLAGS:-}"
# Sandbox de Chrome : auto (active si les espaces de noms utilisateur sont disponibles), on, off.
CHROME_SANDBOX="${CHROME_SANDBOX:-auto}"
[[ "${CHROME_NO_SANDBOX:-0}" == "1" ]] && CHROME_SANDBOX=off

export DISPLAY=":${DISPLAY_NUM}"
# Sous Linux, --lang est ignoré : la langue de l'interface vient de LANGUAGE.
export LANGUAGE="${LANGUAGE:-${BROWSER_LANG/-/_}}"
mkdir -p "$PROFILE_DIR" "${HOME:-/tmp/home}"

log() { echo "[entrypoint] $*"; }

if [[ -z "$CHROME_BIN" ]]; then
  if [[ -z "$BROWSER" ]]; then
    for b in chrome chromium cft; do [[ -x "/opt/browsers/$b/chrome" ]] && { BROWSER=$b; break; }; done
  fi
  CHROME_BIN="/opt/browsers/${BROWSER}/chrome"
  if [[ ! -x "$CHROME_BIN" ]]; then
    log "navigateur « ${BROWSER} » absent de l'image (installés : $(find /opt/browsers -mindepth 1 -maxdepth 1 -printf '%f ' 2>/dev/null))"
    exit 2
  fi
fi
BIN_VERSION="$("$CHROME_BIN" --version 2>/dev/null | grep -oE '[0-9]+(\.[0-9]+){3}' | head -1 || true)"
log "navigateur : ${BROWSER:-$CHROME_BIN} ${BIN_VERSION:-version inconnue}"

# Garde anti-rétrogradation : Chrome ne sait pas relire un profil écrit par une version plus
# récente (au mieux il le réinitialise, au pire il le corrompt). On refuse plutôt que de casser.
LAST_FILE="$PROFILE_DIR/Last Version"
if [[ -f "$LAST_FILE" && -n "$BIN_VERSION" ]]; then
  PREV="$(tr -d '[:space:]' <"$LAST_FILE")"
  NEWEST="$(printf '%s\n%s\n' "$PREV" "$BIN_VERSION" | sort -V | tail -1)"
  if [[ "$PREV" != "$BIN_VERSION" && "$NEWEST" == "$PREV" ]]; then
    if [[ "$ALLOW_DOWNGRADE" == "1" ]]; then
      log "attention : profil écrit par $PREV, ouvert avec $BIN_VERSION (ALLOW_DOWNGRADE=1)"
    else
      log "refus : profil écrit par Chrome $PREV, plus récent que $BIN_VERSION. Il serait abîmé."
      log "Utilise un navigateur au moins aussi récent, restaure une sauvegarde, ou force avec ALLOW_DOWNGRADE=1."
      exit 3
    fi
  fi
fi

# --- Hygiène du profil -------------------------------------------------------
# Verrous laissés par un arrêt brutal : sinon Chrome croit le profil déjà ouvert.
rm -f "$PROFILE_DIR"/SingletonLock "$PROFILE_DIR"/SingletonSocket "$PROFILE_DIR"/SingletonCookie

# Marque la dernière session comme propre : pas de bulle « restaurer ».
PREFS="$PROFILE_DIR/Default/Preferences"
if [[ -f "$PREFS" ]]; then
  sed -i 's/"exit_type":"Crashed"/"exit_type":"Normal"/; s/"exited_cleanly":false/"exited_cleanly":true/' "$PREFS"
fi

# Caches jetables. On garde Cookies, Local Storage, IndexedDB (les sessions connectées).
if [[ "$PURGE_CACHE" == "1" ]]; then
  rm -rf "$PROFILE_DIR/Default/Cache" "$PROFILE_DIR/Default/Code Cache" \
         "$PROFILE_DIR/Default/GPUCache" "$PROFILE_DIR/ShaderCache" \
         "$PROFILE_DIR/GrShaderCache" "$PROFILE_DIR/GraphiteDawnCache" \
         "$PROFILE_DIR/Default/DawnWebGPUCache" "$PROFILE_DIR/Default/DawnGraphiteCache"
fi

# --- Écran virtuel ------------------------------------------------------------
rm -f "/tmp/.X${DISPLAY_NUM}-lock" "/tmp/.X11-unix/X${DISPLAY_NUM}"
Xvfb "$DISPLAY" -screen 0 "${SCREEN_W}x${SCREEN_H}x24" -nolisten tcp -dpi 96 &
XVFB_PID=$!
for _ in $(seq 1 50); do [[ -S "/tmp/.X11-unix/X${DISPLAY_NUM}" ]] && break; sleep 0.1; done
[[ -S "/tmp/.X11-unix/X${DISPLAY_NUM}" ]] || { log "Xvfb n'a pas démarré"; exit 1; }

PIDS=()
if [[ "$VNC" == "1" ]]; then
  x11vnc -display "$DISPLAY" -forever -shared -nopw -localhost -rfbport "$VNC_RFB_PORT" -quiet &
  PIDS+=($!)
  websockify --web /usr/share/novnc "$VNC_LISTEN" "127.0.0.1:${VNC_RFB_PORT}" >/dev/null 2>&1 &
  PIDS+=($!)
  log "noVNC sur ${VNC_LISTEN} (vnc.html)"
fi

# Chrome headful ignore --remote-debugging-address : il n'écoute que sur 127.0.0.1.
# socat relaie vers l'extérieur du conteneur ; Docker ne publie ce port que sur 127.0.0.1 de l'hôte.
if [[ -n "$RELAY_PORT" ]]; then
  socat "TCP-LISTEN:${RELAY_PORT},fork,reuseaddr" "TCP:127.0.0.1:${DEBUG_PORT}" &
  PIDS+=($!)
fi

# --- Chrome -------------------------------------------------------------------
# Jamais --enable-automation (il met navigator.webdriver à true).
# shellcheck disable=SC2054  # virgules voulues : --window-position=0,0, --window-size=W,H
FLAGS=(
  --user-data-dir="$PROFILE_DIR"
  --remote-debugging-port="$DEBUG_PORT"
  --no-first-run
  --no-default-browser-check
  --hide-crash-restore-bubble
  --password-store=basic
  --lang="$BROWSER_LANG"
  --accept-lang="$ACCEPT_LANG"
  --window-position=0,0
  --window-size="${SCREEN_W},${SCREEN_H}"
  # Pas de gestionnaire de fenêtres : on évite que Chrome se croie caché et ralentisse.
  --disable-backgrounding-occluded-windows
  --disable-renderer-backgrounding
  --disable-background-timer-throttling
)
if [[ "$GPU" == "1" ]]; then
  # shellcheck disable=SC2054  # virgules voulues dans --enable-features
  case "$GPU_BACKEND" in
    vulkan) FLAGS+=(--use-angle=vulkan --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan --ignore-gpu-blocklist) ;;
    gl-egl) FLAGS+=(--use-gl=angle --use-angle=gl-egl --ignore-gpu-blocklist) ;;
    gl)     FLAGS+=(--use-gl=angle --use-angle=gl --ignore-gpu-blocklist) ;;
    *) log "GPU_BACKEND inconnu : $GPU_BACKEND (vulkan, gl-egl, gl)"; exit 2 ;;
  esac
  log "GPU : /dev/dri $( [[ -e /dev/dri/renderD128 ]] && echo présent || echo ABSENT ), moteur ANGLE $GPU_BACKEND"
else
  # Sans ça, pas de WebGL du tout sous Xvfb, ce qui est encore plus suspect que SwiftShader.
  FLAGS+=(--enable-unsafe-swiftshader)
fi
[[ -n "$PROXY" ]] && FLAGS+=(--proxy-server="$PROXY")
if [[ "$CHROME_SANDBOX" == "auto" ]]; then
  if [[ "$(id -u)" == "0" ]]; then
    CHROME_SANDBOX=off   # Chrome refuse de tourner en root avec sa sandbox
  elif unshare --user --map-root-user --pid --net --fork true 2>/dev/null; then
    CHROME_SANDBOX=on
  else
    CHROME_SANDBOX=off
  fi
fi
if [[ "$CHROME_SANDBOX" == "off" ]]; then
  FLAGS+=(--no-sandbox)
  log "sandbox de Chrome : désactivée (bandeau visible ; voir docs/adr/0032)"
else
  log "sandbox de Chrome : active"
fi
# shellcheck disable=SC2206
[[ -n "$EXTRA_CHROME_FLAGS" ]] && FLAGS+=($EXTRA_CHROME_FLAGS)

"$CHROME_BIN" "${FLAGS[@]}" about:blank &
CHROME_PID=$!
log "Chrome PID $CHROME_PID, profil $PROFILE_DIR, écran ${SCREEN_W}x${SCREEN_H}"

shutdown() {
  log "arrêt propre de Chrome"
  kill -TERM "$CHROME_PID" 2>/dev/null || true
  # Chrome écrit cookies et préférences à la fermeture : on lui laisse le temps.
  for _ in $(seq 1 150); do kill -0 "$CHROME_PID" 2>/dev/null || break; sleep 0.1; done
  kill -KILL "$CHROME_PID" 2>/dev/null || true
  for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
  kill "$XVFB_PID" 2>/dev/null || true
  exit 0
}
trap shutdown TERM INT

# Si Chrome meurt tout seul, le conteneur s'arrête (l'orchestrateur décide de relancer).
wait "$CHROME_PID" || true
log "Chrome s'est arrêté"
for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
kill "$XVFB_PID" 2>/dev/null || true
