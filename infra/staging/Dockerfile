# Imagem única do ambiente de teste (staging local): API, web, worker e o job de preparação do banco.
# Construída a partir da raiz do repositório: docker compose -f infra/staging/docker-compose.yml build
FROM node:22.23.0-alpine AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build

FROM node:22.23.0-alpine
WORKDIR /app
RUN corepack enable
# O Node traz os dados de fuso (ICU completo): TZ funciona sem tzdata.
ENV TZ=America/Sao_Paulo
COPY --from=build /app /app
