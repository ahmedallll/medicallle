/**
 * MediFlow DZ — Production Centralized Backend Server
 * 
 * Authoritative central multi-device backend running Express + SQLite in WAL mode.
 * Persistent storage path configured via MEDIFLOW_CENTRAL_DB_PATH.
 */

const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');

// Attempt to load .env if available
try {
  require('dotenv').config();
} catch {}

// Locate and require CentralBackend from local deployment or root
let CentralBackend;
try {
  CentralBackend = require('./centralBackend.cjs').CentralBackend;
} catch {
  CentralBackend = require('../electron/centralBackend.cjs').CentralBackend;
}

const PORT = parseInt(process.env.PORT || '4000', 10);
const DB_PATH = process.env.MEDIFLOW_CENTRAL_DB_PATH || path.join(process.cwd(), 'data', 'mediflow-central.db');

// Ensure parent storage directory exists
const dbDir = path.dirname(DB_PATH);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}

console.log('----------------------------------------------------');
console.log(' MediFlow DZ — Central Clinic Backend Engine');
console.log('----------------------------------------------------');
console.log(` Persistent Database Path : ${DB_PATH}`);
console.log(` Port                     : ${PORT}`);
console.log(` Node Environment         : ${process.env.NODE_ENV || 'production'}`);
console.log('----------------------------------------------------');

const backend = new CentralBackend(DB_PATH);
const app = express();

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// CORS configuration for authorized clinical clients
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Device-Id');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Root ping
app.get('/', (_req, res) => {
  res.json({
    service: 'MediFlow DZ Authoritative Central Backend',
    status: 'online',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

// Central router mounted on authoritative prefix
app.use('/api/central', backend.createExpressRouter());

const server = http.createServer(app);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[MediFlow DZ] Central backend successfully listening on http://0.0.0.0:${PORT}`);
  console.log(`[MediFlow DZ] Health endpoint ready at http://0.0.0.0:${PORT}/api/central/health`);
});

// Graceful shutdown
function gracefulShutdown(signal) {
  console.log(`[MediFlow DZ] Received ${signal}. Shutting down gracefully...`);
  server.close(() => {
    console.log('[MediFlow DZ] HTTP server closed.');
    try {
      if (backend && backend.db && typeof backend.db.close === 'function') {
        backend.db.close();
        console.log('[MediFlow DZ] Persistent SQLite database handle cleanly closed.');
      }
    } catch (err) {
      console.warn('[MediFlow DZ] Warning closing database handle:', err);
    }
    process.exit(0);
  });

  // Force shutdown after 10s timeout
  setTimeout(() => {
    console.error('[MediFlow DZ] Forcing shutdown after timeout.');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
