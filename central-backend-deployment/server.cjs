'use strict';

require('dotenv').config();
const path = require('path');
const fs = require('fs');
const express = require('express');
const { getCentralBackendInstance } = require('./centralBackend.cjs');

const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = process.env.MEDIFLOW_CENTRAL_DB_PATH
  ? path.resolve(process.env.MEDIFLOW_CENTRAL_DB_PATH)
  : path.resolve(__dirname, 'data', 'mediflow-central-authoritative.db');

const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

const app = express();

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.CORS_ALLOW_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id, ngrok-skip-browser-warning');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

const centralBackend = getCentralBackendInstance(DB_PATH);

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'mediflow-central-backend',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/central', centralBackend.createExpressRouter());

const WORKER_API_URL =
  process.env.MEDIFLOW_WORKER_API ||
  process.env.WORKER_LICENSE_API ||
  process.env.MEDIFLOW_LICENSE_API_URL ||
  'https://techdesk-license-api.ahmedmeraimi685.workers.dev';

const server = app.listen(PORT, HOST, () => {
  console.log(`[MediFlow Central Backend] Listening on http://${HOST}:${PORT}/api/central`);
  console.log(`[MediFlow Central Backend] Health endpoints: /health and /api/central/health`);
  console.log(`[MediFlow Central Backend] SQLite Database: ${DB_PATH}`);
  console.log(`[MediFlow Central Backend] License Worker API: ${WORKER_API_URL}`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
process.on('SIGINT', () => {
  server.close(() => process.exit(0));
});
