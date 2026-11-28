FROM node:22-alpine AS web-build
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.26-alpine AS api-build
WORKDIR /src/api
RUN apk add --no-cache ca-certificates git
COPY api/go.mod api/go.sum ./
RUN go mod download
COPY api/ ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/boviid-api ./cmd/api
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/boviid-cli ./cmd/cli

FROM api-build AS integration-tests
RUN apk add --no-cache python3 tzdata
COPY ml/boviid_ml /src/ml/boviid_ml
ENV PYTHONDONTWRITEBYTECODE=1 CGO_ENABLED=0
CMD ["go", "test", "./..."]

FROM alpine:3.21
RUN apk add --no-cache ca-certificates tzdata && addgroup -S boviid && adduser -S -G boviid boviid
WORKDIR /app/api
COPY --from=api-build /out/boviid-api /usr/local/bin/boviid-api
COPY --from=api-build /out/boviid-cli /usr/local/bin/boviid-cli
COPY --from=api-build /src/api/migrations ./migrations
COPY --from=web-build /src/web/dist /app/web
ENV WEB_DIST=/app/web PORT=8080 GIN_MODE=release
USER boviid
EXPOSE 8080
ENTRYPOINT ["/usr/local/bin/boviid-api"]
