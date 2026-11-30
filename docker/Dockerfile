# syntax=docker/dockerfile:1.7@sha256:a57df69d0ea827fb7266491f2813635de6f17269be881f696fbfdf2d83dda33e

ARG SOURCE_DATE_EPOCH=0
ARG VCS_REF=unknown
# x-release-please-start-version
ARG APP_VERSION=0.4.0
# x-release-please-end

ARG NODE_IMAGE=node:24.15.0-bookworm-slim@sha256:4e6b70dd6cbfc88c8157ba19aa3d9f9cce6ba4703576d55459e45efcbc9c5f5d
ARG FRANKENPHP_IMAGE=dunglas/frankenphp@sha256:681db339fc7751be886ac69b6daab1ac32c0a78ed8fa255abdacc75391a00480
ARG COMPOSER_IMAGE=composer:2.9.8@sha256:b09bccd91a78fe8a9ab4b33d707b862e8fe54fec17782e32683ad2a69c46867d
ARG PLAYWRIGHT_IMAGE=mcr.microsoft.com/playwright:v1.65.1-noble@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579

FROM ${NODE_IMAGE} AS frontend-deps
COPY frontend/package.json frontend/package-lock.json /workspace/frontend/
RUN --mount=type=cache,id=falkenwarte-npm,target=/root/.npm \
    npm --prefix /workspace/frontend ci --no-audit --no-fund
RUN npm --prefix /workspace/frontend sbom --sbom-format=cyclonedx --sbom-type=application --omit=dev --package-lock-only > /tmp/falkenwarte-frontend-sbom.cdx.json \
    && node --input-type=commonjs -e 'const fs = require("node:fs"); const path = "/tmp/falkenwarte-frontend-sbom.cdx.json"; const bom = JSON.parse(fs.readFileSync(path, "utf8")); if (bom.bomFormat !== "CycloneDX" || !Array.isArray(bom.components)) process.exit(1); fs.writeFileSync(path, JSON.stringify({bomFormat: bom.bomFormat, components: bom.components}) + "\n");'

FROM frontend-deps AS frontend
COPY contracts/openapi.yaml /workspace/contracts/
COPY contracts/schemas/ /workspace/contracts/schemas/
RUN npm --prefix /workspace/frontend run generate:api
COPY frontend/ /workspace/frontend/
RUN npm --prefix /workspace/frontend run build

FROM ${COMPOSER_IMAGE} AS composer

FROM ${FRANKENPHP_IMAGE} AS php-runtime

USER root
ARG DEBIAN_SNAPSHOT=20261104T212339Z
RUN set -eux; \
    export SOURCE_DATE_EPOCH=0; \
    source_file=/etc/apt/sources.list.d/debian.sources; \
    test -f "$source_file"; \
    grep -Fq "snapshot.debian.org/archive/debian/${DEBIAN_SNAPSHOT}" "$source_file"; \
    grep -Fq "snapshot.debian.org/archive/debian-security/${DEBIAN_SNAPSHOT}" "$source_file"; \
    sed -i \
        -e "s#^URIs: http://deb.debian.org/debian\$#URIs: https://snapshot.debian.org/archive/debian/${DEBIAN_SNAPSHOT}#" \
        -e "s#^URIs: http://deb.debian.org/debian-security\$#URIs: https://snapshot.debian.org/archive/debian-security/${DEBIAN_SNAPSHOT}#" \
        -e '/^Components:/a Check-Valid-Until: no' \
        "$source_file"; \
    grep -Fq "URIs: https://snapshot.debian.org/archive/debian/${DEBIAN_SNAPSHOT}" "$source_file"; \
    grep -Fq "URIs: https://snapshot.debian.org/archive/debian-security/${DEBIAN_SNAPSHOT}" "$source_file"; \
    install-php-extensions intl pcntl zip; \
    rm -rf /var/lib/apt/lists/* /var/log/apt; \
    rm -f /var/log/dpkg.log /var/log/alternatives.log /var/cache/ldconfig/aux-cache
RUN setcap -r /usr/local/bin/frankenphp \
    && test -z "$(getcap /usr/local/bin/frankenphp)"

ARG SQLITE_VERSION=3510300
ARG SQLITE_SHA256=81f5be397049b0cae1b167f2225af7646fc0f82e4a9b3c48c9ea3a533e21d77a
RUN set -eux; \
    export SOURCE_DATE_EPOCH=0; \
    archive="/tmp/sqlite-autoconf-${SQLITE_VERSION}.tar.gz"; \
    curl -fsSL "https://sqlite.org/2026/sqlite-autoconf-${SQLITE_VERSION}.tar.gz" -o "$archive"; \
    echo "${SQLITE_SHA256}  ${archive}" | sha256sum -c -; \
    mkdir -p /tmp/sqlite-source; \
    tar -xzf "$archive" --strip-components=1 -C /tmp/sqlite-source; \
    cd /tmp/sqlite-source; \
    CFLAGS="-O2 -DSQLITE_ENABLE_FTS5 -DSQLITE_ENABLE_RTREE" ./configure --prefix=/usr/local --disable-static --enable-shared; \
    make -j2; \
    make install; \
    ldconfig; \
    rm -f /var/cache/ldconfig/aux-cache; \
    rm -rf /tmp/sqlite-source "$archive"; \
    php -r '$version = SQLite3::version(); if ($version["versionNumber"] < 3051003) { fwrite(STDERR, "SQLite 3.51.3 or newer is required.\n"); exit(1); } $pdo = new PDO("sqlite::memory:"); if (version_compare($pdo->query("SELECT sqlite_version()")->fetchColumn(), "3.51.3", "<")) { exit(1); } echo "SQLite3 and PDO SQLite ".$version["versionString"]."\n";'

FROM php-runtime AS php-deps
COPY --from=composer /usr/bin/composer /usr/local/bin/composer
COPY composer.json composer.lock /app/
# Composer needs the path package metadata to install the locked dependencies.
COPY packages/link-notes/composer.json /app/packages/link-notes/
RUN --mount=type=cache,id=falkenwarte-composer,target=/tmp/composer-cache,sharing=locked \
    COMPOSER_CACHE_DIR=/tmp/composer-cache composer install --working-dir=/app --no-dev --no-interaction --no-progress --prefer-dist --no-scripts

FROM php-deps AS qa-deps
RUN --mount=type=cache,id=falkenwarte-composer,target=/tmp/composer-cache,sharing=locked \
    COMPOSER_CACHE_DIR=/tmp/composer-cache composer install --working-dir=/app --no-interaction --no-progress --prefer-dist --no-scripts --no-autoloader

FROM php-deps AS handbook
COPY docs/ /app/docs/
COPY contracts/ /app/contracts/
COPY scripts/build-docs.php scripts/render-docs.php scripts/handbuch.css /app/scripts/
ARG VCS_REF
RUN php /app/scripts/build-docs.php --revision="$VCS_REF"

FROM php-deps AS inventory
COPY --from=frontend-deps /tmp/falkenwarte-frontend-sbom.cdx.json /tmp/falkenwarte-frontend-sbom.cdx.json
COPY scripts/build-image-inventory.php /app/scripts/
COPY version.txt /app/
ARG FRANKENPHP_IMAGE
ARG VCS_REF
ARG APP_VERSION
ARG SOURCE_DATE_EPOCH
RUN php /app/scripts/build-image-inventory.php --output=/usr/share/falkenwarte/image-audit \
        --revision="$VCS_REF" --app-version="$APP_VERSION" --debian-snapshot="$DEBIAN_SNAPSHOT" \
        --source-date-epoch="$SOURCE_DATE_EPOCH" --frankenphp-image="$FRANKENPHP_IMAGE" \
    && touch -d "@$SOURCE_DATE_EPOCH" /usr/share/falkenwarte/image-audit/runtime-evidence.json

FROM php-runtime AS app
RUN install -d -o www-data -g www-data /app /app/var /app/var/cache /app/var/log /data /data/caddy /certs
USER www-data
COPY --link --chown=33:33 composer.json composer.lock /app/
COPY --link --chown=33:33 --from=php-deps /app/vendor/ /app/vendor/
COPY --link --chown=33:33 packages/link-notes/ /app/packages/link-notes/
# Replace the metadata-only path package with Composer's full local mirror.
RUN --mount=type=bind,from=composer,source=/usr/bin/composer,target=/usr/local/bin/composer \
    composer reinstall --working-dir=/app falkenwarte/link-notes --no-autoloader --no-interaction --no-scripts
COPY --link --chown=33:33 src/ /app/src/
COPY --link --chown=33:33 migrations/ /app/migrations/
RUN --mount=type=bind,from=composer,source=/usr/bin/composer,target=/usr/local/bin/composer \
    composer dump-autoload --working-dir=/app --no-dev --classmap-authoritative --no-scripts

COPY --link --chown=33:33 .env version.txt /app/
COPY --link --chown=33:33 bin/ /app/bin/
COPY --link --chown=33:33 config/ /app/config/
COPY --link --chown=33:33 contracts/ /app/contracts/
COPY --link --chown=33:33 packages/t3-mcp-bridge/manifest.json /app/packages/t3-mcp-bridge/
ENV APP_ENV=prod \
    APP_DEBUG=0 \
    SERVER_NAME=localhost:8443 \
    XDG_DATA_HOME=/data \
    FALKENWARTE_DATA_DIR=/data \
    FALKENWARTE_DB=/data/falkenwarte.sqlite \
    FALKENWARTE_BACKUP_DIR=/data/backups \
    FALKENWARTE_PUBLIC_ORIGIN=https://localhost:8443 \
    MERCURE_ISSUER=https://localhost:8443 \
    MERCURE_RESOURCE_IDENTIFIER=https://localhost:8443/.well-known/mercure \
    MERCURE_PUBLIC_URL=https://localhost:8443/.well-known/mercure \
    MERCURE_INTERNAL_URL=http://127.0.0.1:8080/.well-known/mercure

RUN APP_SECRET=falkenwarte-image-build-validation-secret-not-used-at-runtime php /app/bin/console lint:container --no-interaction \
    && rm -rf /app/var/cache/*

ARG SOURCE_DATE_EPOCH
RUN touch -d "@$SOURCE_DATE_EPOCH" /app/composer.lock
COPY --link --chown=33:33 docs/ /app/docs/
COPY --link --chown=33:33 scripts/build-docs.php scripts/render-docs.php scripts/handbuch.css scripts/build-image-inventory.php /app/scripts/
COPY --link --chown=33:33 public/ /app/public/
COPY --link --chown=33:33 skills/falkenwarte/SKILL.md /app/skills/falkenwarte/
COPY --link --chown=33:33 --from=frontend /workspace/public/build/ /app/public/build/
COPY --link --chown=33:33 --from=handbook /app/public/docs/ /app/public/docs/
COPY --link --from=inventory /usr/share/falkenwarte/image-audit/ /usr/share/falkenwarte/image-audit/
COPY --link docker/Caddyfile /etc/frankenphp/Caddyfile
COPY --link --chmod=0755 docker/entrypoint.sh /usr/local/bin/falkenwarte-entrypoint
COPY --link --chmod=0755 docker/healthcheck.php /usr/local/bin/falkenwarte-healthcheck

WORKDIR /app
ARG VCS_REF
ARG APP_VERSION
LABEL org.opencontainers.image.title="Falkenwarte" \
      org.opencontainers.image.description="Private single-user control platform for project work and T3 Code." \
      org.opencontainers.image.source="https://github.com/DZunke/Falkenwarte" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.version="${APP_VERSION}"
EXPOSE 8443
HEALTHCHECK --interval=15s --timeout=5s --start-period=90s --retries=4 CMD ["php", "/usr/local/bin/falkenwarte-healthcheck"]
ENTRYPOINT ["/usr/local/bin/falkenwarte-entrypoint"]

FROM app AS qa
COPY --from=composer /usr/bin/composer /usr/local/bin/composer
COPY --link --chown=33:33 --from=qa-deps /app/vendor/ /app/vendor/
RUN composer dump-autoload --classmap-authoritative --no-scripts

FROM ${NODE_IMAGE} AS qa-mocks
COPY --link qa/mocks/ /app/qa/mocks/
COPY --link qa/fixtures/ /app/qa/fixtures/
WORKDIR /app
ENV NODE_ENV=production

FROM ${PLAYWRIGHT_IMAGE} AS e2e-runner
RUN apt-get update \
    && apt-get install -y --no-install-recommends libnss3-tools unzip \
    && rm -rf /var/lib/apt/lists/*
COPY tests/e2e/package.json tests/e2e/package-lock.json /app/tests/e2e/
RUN --mount=type=cache,id=falkenwarte-npm,target=/root/.npm \
    npm --prefix /app/tests/e2e ci --no-audit --no-fund
COPY --link tests/e2e/ /app/tests/e2e/
COPY --link qa/playwright-reporter.mjs qa/scenarios.json /app/qa/
COPY --link qa/fixtures/fixture-seed.json /app/qa/fixtures/
COPY --link scripts/run-browser-qa.sh /usr/local/bin/run-browser-qa
WORKDIR /app
