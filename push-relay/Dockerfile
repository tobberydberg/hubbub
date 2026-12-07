# syntax=docker/dockerfile:1
#
# Hubbub push relay. Build from this folder:
#   docker build -t hubbub-push-relay:dev .
#   docker buildx build --platform linux/amd64,linux/arm64 -t hubbub-push-relay:dev .
#
# The relay is plain JavaScript once compiled and has no runtime dependencies, so the build stage runs on
# the build machine's own platform and only the runtime image differs per architecture.
#
# Base images are pinned by tag and digest (multi-arch index digests); Dependabot proposes new digests.

FROM --platform=$BUILDPLATFORM node:24-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143 AS build
WORKDIR /src
COPY package.json package-lock.json ./
# Only the compiler and Node's type definitions are needed here; no install scripts run
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:205ca5a5517c7c6177471aa27774daa918e87e291796688877eded3b01e3f8b6
ARG VERSION=dev
LABEL org.opencontainers.image.title="hubbub-push-relay" \
      org.opencontainers.image.description="Push relay for the Hubbub phone apps: Nextcloud push notifications to APNs and FCM" \
      org.opencontainers.image.source="https://github.com/tobberydberg/hubbub" \
      org.opencontainers.image.licenses="Apache-2.0" \
      org.opencontainers.image.version="${VERSION}"
WORKDIR /app
# package.json only for "type": "module"; there is no node_modules
COPY --from=build /src/package.json ./package.json
COPY --from=build /src/dist ./dist
ENV NODE_ENV=production \
    PORT=8080 \
    ADMIN_PORT=9090
# distroless "nonroot"; the relay writes nothing, so the root filesystem can be read-only
USER 65532:65532
EXPOSE 8080 9090
# The image's entrypoint is node; no HEALTHCHECK: Kubernetes probes use /healthz and /readyz on 9090
CMD ["dist/main.js"]
