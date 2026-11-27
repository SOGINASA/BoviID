FROM node:22-alpine AS web-build
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM nginx/nginx-unprivileged:1.30.8-alpine
COPY web/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=web-build /src/web/dist /usr/share/nginx/html
EXPOSE 8080
