# The site and its backend in one small image. Build from the repository root:
#   docker build -f server/Dockerfile -t catportfolio-cloud .
# Files are copied by name, so a local .env can never end up in the bundle.

FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.node.json components.json ./
COPY scripts ./scripts
COPY public ./public
COPY src ./src
RUN npm run build
# The server sends the .gz when the browser accepts it.
RUN find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.json' \) -size +1k -exec gzip -9 -k {} +

FROM golang:1.27-alpine AS server
WORKDIR /app/server
COPY server/go.mod server/go.sum ./
RUN go mod download
COPY server ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /server .

# No shell, no package manager, not root.
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=server /server /server
COPY --from=web /app/dist /site/dist
COPY src/content/layout.json /site/src/content/layout.json
COPY public/profile-pieces /site/public/profile-pieces
ENV SITE_DIR=/site STATIC_DIR=/site/dist
EXPOSE 8080
ENTRYPOINT ["/server"]
