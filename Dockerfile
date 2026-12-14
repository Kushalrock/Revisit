FROM node:22-alpine AS web
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY examples/average-speed/manifest.json ./examples/average-speed/manifest.json
RUN npm run build

FROM alpine:3.22 AS pocketbase
ARG TARGETARCH
ARG POCKETBASE_VERSION=0.40.6
RUN apk add --no-cache ca-certificates curl unzip && \
    case "${TARGETARCH}" in \
      amd64) checksum=0e1f609158ed945f809f8a02ae012aa0427129c66ebb63c1aee76f2c0309373f ;; \
      arm64) checksum=d22c66ceb67ca92b7d767f36d826e848a276bcfa3c197ead20bf87c42208984f ;; \
      *) exit 1 ;; \
    esac && \
    curl -fSL "https://github.com/pocketbase/pocketbase/releases/download/v${POCKETBASE_VERSION}/pocketbase_${POCKETBASE_VERSION}_linux_${TARGETARCH}.zip" -o /tmp/pocketbase.zip && \
    echo "${checksum}  /tmp/pocketbase.zip" | sha256sum -c - && \
    unzip /tmp/pocketbase.zip pocketbase -d /usr/local/bin

FROM alpine:3.22
RUN apk add --no-cache ca-certificates && addgroup -g 10001 revisit && adduser -D -u 10001 -G revisit revisit && mkdir /data && chown revisit:revisit /data
WORKDIR /revisit
COPY --from=pocketbase /usr/local/bin/pocketbase /usr/local/bin/pocketbase
COPY --from=web /src/dist ./public
COPY server/pb_hooks ./pb_hooks
COPY server/pb_migrations ./pb_migrations
USER revisit
EXPOSE 8090
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD wget -q --spider http://127.0.0.1:8090/api/health || exit 1
ENTRYPOINT ["/usr/local/bin/pocketbase"]
CMD ["serve", "--http=0.0.0.0:8090", "--dir=/data", "--publicDir=/revisit/public", "--hooksDir=/revisit/pb_hooks", "--migrationsDir=/revisit/pb_migrations", "--hooksWatch=false"]
