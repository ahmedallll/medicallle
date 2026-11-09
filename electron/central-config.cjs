/**
 * MediFlow DZ — Production Centralized Backend Configuration
 * 
 * Provides configuration and remote endpoint discovery for packaged
 * and production MediFlow DZ installations.
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_PRODUCTION_BACKEND_URL = 'https://api.mediflow.dz/api/central';

function getProductionBackendUrl(appInstance = null) {
  // 1. Explicit environment variable override
  if (process.env.MEDIFLOW_CENTRAL_BACKEND_URL && process.env.MEDIFLOW_CENTRAL_BACKEND_URL.trim()) {
    return process.env.MEDIFLOW_CENTRAL_BACKEND_URL.trim();
  }

  // 2. Config file in userData (for custom clinic cloud/on-prem deployments)
  if (appInstance && typeof appInstance.getPath === 'function') {
    try {
      const configPath = path.join(appInstance.getPath('userData'), 'central-backend-config.json');
      if (fs.existsSync(configPath)) {
        const raw = fs.readFileSync(configPath, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed.backendUrl && typeof parsed.backendUrl === 'string' && parsed.backendUrl.trim()) {
          return parsed.backendUrl.trim();
        }
      }
    } catch (e) {
      // Ignore reading error, fallback to default
    }
  }

  // 3. Fallback to production default URL
  return DEFAULT_PRODUCTION_BACKEND_URL;
}

module.exports = {
  DEFAULT_PRODUCTION_BACKEND_URL,
  getProductionBackendUrl,
};
