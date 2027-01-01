# Qbazz in one container: core + website + Telegram bot (+ the Telegram proxy when a VPN subscription is given).
# Build context is made by `node deploy/build-image.mjs` (it puts the built site and the code under ./app).
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates tar ffmpeg \
 && rm -rf /var/lib/apt/lists/*

# sing-box: the small proxy client that carries Telegram through your VPN subscription. A fixed version from its release
# address (asking GitHub's API for "latest" is rate limited, and a failed answer used to ship an image without it). If it
# cannot be downloaded the build fails, so the version already running stays up.
ARG TARGETARCH=amd64
ARG SINGBOX=1.14.13
RUN set -e; \
    curl -fsSL --retry 5 --retry-delay 5 --retry-all-errors -m 300 "https://github.com/SagerNet/sing-box/releases/download/v${SINGBOX}/sing-box-${SINGBOX}-linux-${TARGETARCH}.tar.gz" -o /tmp/sb.tgz; \
    tar -xzf /tmp/sb.tgz -C /tmp; \
    install "$(find /tmp -name sing-box -type f | head -1)" /usr/local/bin/sing-box; \
    rm -rf /tmp/sb.tgz /tmp/sing-box*; \
    sing-box version

WORKDIR /app
COPY app/ /app/
# the bot imports Qbazz's code from ../qbazz-core; here that folder is called core
# The persistent disk is mounted at /data owned by root, so the container runs as root: as the unprivileged `node` user
# it cannot create anything on the disk (EACCES). The container is the isolation boundary on a platform like Runflare.
RUN ln -s core qbazz-core && mkdir -p /data

# everything that must survive a restart lives in /data: the database, the photos and the generated secrets
ENV QBAZZ_DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 8000
CMD ["node", "supervisor.mjs"]
