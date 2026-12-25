# Un conteneur = un profil Chrome headful sur un écran virtuel (Xvfb).
# L'image peut contenir plusieurs navigateurs ; chaque profil choisit le sien au démarrage (BROWSER).

# Debian 13 : son paquet chromium reçoit encore les mises à jour de sécurité.
FROM docker.io/library/debian:trixie-slim

# Navigateurs installés : chrome (Chrome stable), chromium (Debian), cft (Chrome for Testing).
ARG BROWSERS="chrome chromium cft"
# Chrome stable : vide = version courante au moment du build. Sinon une version précise,
# si Google la garde encore dans son dépôt (seules les plus récentes y restent).
ARG CHROME_VERSION=
# Chrome for Testing : n'importe quelle version publiée.
ARG CFT_VERSION=158.0.8127.107

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl unzip tini socat procps tzdata util-linux \
      xvfb x11vnc novnc python3-websockify \
      # Polices : un poste « normal » en a beaucoup, et la liste est lisible par les sites.
      fonts-liberation fonts-dejavu-core fonts-noto-core fonts-noto-color-emoji \
      fonts-noto-cjk fonts-freefont-ttf \
      # Pilotes Mesa (OpenGL/EGL et Vulkan), utilisés seulement avec GPU=1 (/dev/dri monté).
      libgl1-mesa-dri libegl1 libgles2 mesa-vulkan-drivers libvulkan1 \
    && rm -rf /var/lib/apt/lists/* \
    # Xvfb ne crée pas ce dossier s'il ne tourne pas en root.
    && mkdir -p /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix

COPY install-browsers.sh /usr/local/bin/install-browsers.sh
RUN BROWSERS="$BROWSERS" CHROME_VERSION="$CHROME_VERSION" CFT_VERSION="$CFT_VERSION" \
    bash /usr/local/bin/install-browsers.sh

ENV HOME=/tmp/home
# Dans le conteneur, noVNC doit écouter hors boucle locale pour que Docker puisse publier son port
# (sur 127.0.0.1 de l'hôte uniquement, voir src/farm/runtime.ts).
ENV VNC_LISTEN=0.0.0.0:6080

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

LABEL org.opencontainers.image.title="agent-browser-farm" \
      agent-browser-farm.browsers="${BROWSERS}"

# 9223 : relais CDP (Chrome headful n'écoute que sur 127.0.0.1 dans le conteneur).
# 6080 : noVNC, seulement si VNC=1.
EXPOSE 9223 6080
VOLUME /profile

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/entrypoint.sh"]
