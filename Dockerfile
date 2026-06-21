FROM docker.1ms.run/library/node:22-bookworm-slim AS build

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM docker.1ms.run/library/node:22-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production
ENV MOBILE_PORT=4174

COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules

EXPOSE 4174

CMD ["node", "server/lan-server.mjs"]
