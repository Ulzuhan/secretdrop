# Build React with Node; ship only the Go binary and its embedded assets.

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS assets
WORKDIR /app
# Browser binaries are installed only for tests, never for the image build.
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
COPY package*.json ./
# `npm ci` y no `--omit=dev`: vite y su cadena son dependencias de desarrollo, y
# sin ellas no hay nada que compilar.
RUN npm ci
# La interfaz es CSS propio y fuentes autoalojadas (salen de node_modules): no
# hay PostCSS ni Tailwind que configurar. `npm ci` ya ha traído las fuentes.
COPY vite.config.mts tsconfig.json ./
COPY src ./src
COPY public ./public
RUN npx vite build

FROM golang:1.27.5-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS build
WORKDIR /src
# Sin dependencias externas: no hay `go.sum` que verificar ni módulos que bajar.
# Si algún día entra una, este build empezará a necesitar red y hay que verlo.
COPY go.mod ./
COPY cmd ./cmd
COPY internal ./internal
# Los assets vienen de la etapa anterior y nunca del host: `internal/web/dist`
# está en .dockerignore para que un `vite build` local no se cuele en la imagen.
COPY --from=assets /app/internal/web/dist ./internal/web/dist
# CGO fuera: binario estático, sin enlazar contra la libc de la imagen de
# compilación. -trimpath deja las rutas de compilación fuera del binario, que es
# lo que permite reconstruirlo igual desde otro directorio.
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/secretdrop ./cmd/secretdrop

FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS runtime
ENV HOSTNAME=0.0.0.0 PORT=3461 SECRETDROP_STORE_DIR=/data
# Preserve uid 10001: existing persistent volumes belong to this identity.
# apk upgrade picks up Alpine fixes published after the base (busybox
# 1.37.0-r32 and OpenSSL 3.5.10-r0 arrived this way). It only works if this
# layer is not reused from cache: the CI action always rebuilds the runtime
# stage (no-cache-filters: runtime).
RUN apk -U upgrade --no-cache \
 && addgroup -S -g 10001 secretdrop && adduser -S -u 10001 -G secretdrop secretdrop \
 && mkdir /data && chown secretdrop:secretdrop /data
# El binario y nada más. La interfaz va embebida con go:embed, así que aquí no
# hay ni `node_modules`, ni npm, ni Playwright, ni navegadores: no hay nada que
# retirar después como en la imagen de Node.
COPY --from=build /out/secretdrop /usr/local/bin/secretdrop
USER secretdrop
EXPOSE 3461

# Exercise the real read route with the nonexistent probe ID; expect 404.
# The built-in probe needs neither curl nor JavaScript.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["secretdrop", "health"]

CMD ["secretdrop"]
