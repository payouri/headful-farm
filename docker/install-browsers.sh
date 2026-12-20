#!/usr/bin/env bash
# Installe les navigateurs demandés sous /opt/browsers/<nom>/chrome (lien vers le binaire)
# et note leur version dans /opt/browsers/<nom>/VERSION.
set -euo pipefail

BROWSERS="${BROWSERS:-chrome chromium cft}"
CHROME_VERSION="${CHROME_VERSION:-}"
CFT_VERSION="${CFT_VERSION:-158.0.8127.107}"

apt-get update
mkdir -p /opt/browsers

# Les binaires setuid « chrome-sandbox » échouent dans Docker sans CAP_SYS_ADMIN et font
# planter Chrome : on les retire, Chrome utilise sa sandbox par espaces de noms (ADR 0032).
drop_suid_sandbox() { rm -f "$1/chrome-sandbox" "$1/chrome_sandbox"; }

# deb.deps (Chrome for Testing) utilise d'anciens noms (libasound2…) devenus virtuels sous
# Debian 13 (libasound2t64…) : on résout chaque dépendance vers un paquet installable.
install_deps_from() {
  local pkgs=() line alt name provider
  while IFS= read -r line; do
    [[ -z "$line" ]] && continue
    IFS='|' read -ra alts <<<"$line"
    for alt in "${alts[@]}"; do
      name="$(sed -E 's/\(.*\)//; s/[[:space:]]//g' <<<"$alt")"
      if apt-cache show "$name" >/dev/null 2>&1; then pkgs+=("$name"); break; fi
      provider="$(apt-cache showpkg "$name" 2>/dev/null | sed -n '/^Reverse Provides:/,$p' | sed -n 2p | cut -d' ' -f1)"
      if [[ -n "$provider" ]]; then pkgs+=("$provider"); break; fi
    done
  done <"$1"
  apt-get install -y --no-install-recommends "${pkgs[@]}"
}

for b in $BROWSERS; do
  echo "--- installation : $b"
  mkdir -p "/opt/browsers/$b"
  case "$b" in
    chrome)
      if [[ -n "$CHROME_VERSION" ]]; then
        url="https://dl.google.com/linux/chrome/deb/pool/main/g/google-chrome-stable/google-chrome-stable_${CHROME_VERSION}-1_amd64.deb"
      else
        url="https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb"
      fi
      curl -fsSL -o /tmp/chrome.deb "$url"
      apt-get install -y --no-install-recommends /tmp/chrome.deb
      rm -f /tmp/chrome.deb /etc/apt/sources.list.d/google-chrome.list
      drop_suid_sandbox /opt/google/chrome
      ln -sf /opt/google/chrome/chrome /opt/browsers/chrome/chrome
      ;;
    chromium)
      apt-get install -y --no-install-recommends chromium
      drop_suid_sandbox /usr/lib/chromium
      # Le binaire réel, pas le script /usr/bin/chromium qui ajoute ses propres options.
      ln -sf /usr/lib/chromium/chromium /opt/browsers/chromium/chrome
      ;;
    cft)
      curl -fsSL -o /tmp/cft.zip \
        "https://storage.googleapis.com/chrome-for-testing-public/${CFT_VERSION}/linux64/chrome-linux64.zip"
      unzip -q /tmp/cft.zip -d /tmp/cft
      mv /tmp/cft/chrome-linux64/* "/opt/browsers/cft/"
      rm -rf /tmp/cft /tmp/cft.zip
      install_deps_from /opt/browsers/cft/deb.deps
      drop_suid_sandbox /opt/browsers/cft
      ;;
    *)
      echo "navigateur inconnu : $b (chrome, chromium ou cft)" >&2
      exit 1
      ;;
  esac
  "/opt/browsers/$b/chrome" --version | tee "/opt/browsers/$b/VERSION"
done

rm -rf /var/lib/apt/lists/*
