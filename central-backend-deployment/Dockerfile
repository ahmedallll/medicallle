FROM node:22-bullseye-slim

# Install system dependencies required for native SQLite compilation
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy dependency specifications
COPY package.json ./

# Install production dependencies
RUN npm install --omit=dev

# Copy server and backend code
COPY server.cjs ./
COPY centralBackend.cjs ./

# Create persistent storage mount directory
RUN mkdir -p /data && chown -R node:node /data /app

USER node

ENV NODE_ENV=production
ENV PORT=4000
ENV MEDIFLOW_CENTRAL_DB_PATH=/data/mediflow-central.db

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:4000/api/central/health || exit 1

CMD ["node", "server.cjs"]
