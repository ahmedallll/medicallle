FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
RUN npm install --omit=dev

COPY centralBackend.cjs server.cjs ./

RUN mkdir -p /data
ENV NODE_ENV=production
ENV PORT=8080
ENV HOST=0.0.0.0
ENV MEDIFLOW_CENTRAL_DB_PATH=/data/mediflow-central-authoritative.db
ENV MEDIFLOW_LICENSE_API_URL=https://techdesk-license-api.ahmedmeraimi685.workers.dev

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.cjs"]
