# Zimbabwe Super App — single-origin API + web image
# Build the SPA first (npm run build -w apps/web), then build this image.
FROM node:22-alpine AS base
WORKDIR /app
ENV NODE_ENV=production

FROM base AS install
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci

FROM install AS build
COPY . .
RUN npm run build

FROM base AS runtime
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/package.json ./apps/api/package.json
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/db ./db
RUN mkdir -p /app/data/uploads/public
ENV PORT=3001 HOST=0.0.0.0 WEB_DIST_DIR=/app/apps/web/dist DATA_DIR=/app/data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/server.js"]
