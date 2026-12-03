# Site (React) servido pelo Caddy, que também faz o HTTPS e repassa /api para a API.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# DDD da cidade, para o WhatsApp da busca ativa funcionar com telefones salvos sem DDD.
ARG VITE_DDD_PADRAO=""
ENV VITE_DDD_PADRAO=$VITE_DDD_PADRAO
RUN npm run build

FROM caddy:2-alpine
COPY --from=build /app/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile
