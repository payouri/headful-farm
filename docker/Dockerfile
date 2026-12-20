# Un conteneur = un profil Chrome headful sur un écran virtuel (Xvfb).
# L'agent pilote Chrome en CDP ; noVNC est là pour reprendre la main à la souris.

FROM debian:bookworm-slim

# Version figée : un profil migré par une version plus récente ne redescend pas.
ARG CHROME_VERSION=158.0.8127.107

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl unzip tini socat procps tzdata \
      xvfb x11vnc novnc python3-websockify \
      # Polices : un poste « normal » en a beaucoup, et la liste est lisible par les sites.
      fonts-liberation fonts-dejavu-core fonts-noto-core fonts-noto-color-emoji \
      fonts-noto-cjk fonts-freefont-ttf \
      # Bibliothèques dont Chrome a besoin.
      libnss3 libnspr4 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libdbus-1-3 \
      libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libxshmfence1 \
      libgbm1 libasound2 libpango-1.0-0 libcairo2 libgtk-3-0 libx11-xcb1 libxss1 \
      libvulkan1 \
      # Pilotes Mesa, utilisés seulement avec GPU=1 (/dev/dri monté).
      libgl1-mesa-dri libegl1 libgles2 \
    && rm -rf /var/lib/apt/lists/*

# Chrome for Testing : téléchargeable à une version précise, sans mise à jour automatique.
RUN curl -fsSL -o /tmp/chrome.zip \
      "https://storage.googleapis.com/chrome-for-testing-public/${CHROME_VERSION}/linux64/chrome-linux64.zip" \
    && unzip -q /tmp/chrome.zip -d /opt \
    && mv /opt/chrome-linux64 /opt/chrome \
    && rm /tmp/chrome.zip \
    # Sandbox setuid : évite --no-sandbox (bandeau visible + sécurité en moins).
    # Chrome cherche « chrome-sandbox » à côté du binaire ; CHROME_DEVEL_SANDBOX pointe sur l'autre nom.
    && cp /opt/chrome/chrome_sandbox /opt/chrome/chrome-sandbox \
    && chown root:root /opt/chrome/chrome_sandbox /opt/chrome/chrome-sandbox \
    && chmod 4755 /opt/chrome/chrome_sandbox /opt/chrome/chrome-sandbox

ENV CHROME_BIN=/opt/chrome/chrome \
    CHROME_DEVEL_SANDBOX=/opt/chrome/chrome_sandbox \
    HOME=/tmp/home

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

# 9223 : relais CDP (Chrome headful n'écoute que sur 127.0.0.1 dans le conteneur).
# 6080 : noVNC, seulement si VNC=1.
EXPOSE 9223 6080
VOLUME /profile

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/entrypoint.sh"]
