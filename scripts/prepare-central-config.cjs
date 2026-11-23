'use strict';

const fs = require('fs');
const path = require('path');
const centralConfig = require('../electron/central-config.cjs');

const DEFAULT_OUT_PATH = path.resolve(__dirname, '../build-resources/central-backend-config.json');
const DEFAULT_SOURCE_PATH = path.resolve(__dirname, '../central-backend-config.json');

function resolveBackendUrlFromSource(sourcePath) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  } catch (err) {
    throw new Error(`Fichier source central-backend-config.json invalide : ${err.message}`);
  }
  if (parsed && typeof parsed.backendUrl === 'string' && parsed.backendUrl.trim()) {
    return parsed.backendUrl.trim();
  }
  return null;
}

function prepareCentralConfig(options = {}) {
  const offline = Boolean(options.offline);
  const outPath = path.resolve(options.outPath || DEFAULT_OUT_PATH);
  const sourcePath = options.sourcePath !== undefined ? options.sourcePath : DEFAULT_SOURCE_PATH;
  const env = options.env || process.env;

  const outDir = path.dirname(outPath);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  if (offline) {
    const localPayload = {
      provider: 'local',
      intentionalLocalBuild: true,
      generatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(outPath, JSON.stringify(localPayload, null, 2) + '\n', 'utf8');
    return { success: true, mode: 'local', outPath, config: localPayload };
  }

  const envUrl = String(env.MEDIFLOW_CENTRAL_BACKEND_URL || '').trim();
  const rawUrl = envUrl || resolveBackendUrlFromSource(sourcePath) || '';

  if (!rawUrl || centralConfig.isPlaceholderUrl(rawUrl)) {
    throw new Error(
      'URL du serveur central Express manquante ou non configurée : définissez backendUrl dans central-backend-config.json ou MEDIFLOW_CENTRAL_BACKEND_URL (ou utilisez --offline pour un build local explicite).'
    );
  }

  const normalizedUrl = centralConfig.normalizeBackendUrl(rawUrl);
  const remotePayload = {
    provider: 'express',
    backendUrl: normalizedUrl,
    packagedBuild: true,
    generatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(outPath, JSON.stringify(remotePayload, null, 2) + '\n', 'utf8');

  // Post-write verification
  const written = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  if (
    !written ||
    written.provider !== 'express' ||
    centralConfig.isPlaceholderUrl(written.backendUrl) ||
    written.userOverride === true ||
    written.supabaseUrl ||
    written.supabasePublishableKey
  ) {
    throw new Error('La vérification post-écriture de central-backend-config.json a échoué.');
  }

  const renormalized = centralConfig.normalizeBackendUrl(written.backendUrl);
  if (renormalized !== normalizedUrl) {
    throw new Error('Incohérence détectée après écriture de central-backend-config.json.');
  }

  return { success: true, mode: 'express', outPath, config: remotePayload };
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let offline = false;
  let outPath = DEFAULT_OUT_PATH;
  let sourcePath = DEFAULT_SOURCE_PATH;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--offline') {
      offline = true;
    } else if (args[i] === '--out' && args[i + 1]) {
      outPath = args[i + 1];
      i++;
    } else if (args[i] === '--source' && args[i + 1]) {
      sourcePath = args[i + 1];
      i++;
    }
  }
  return { offline, outPath, sourcePath };
}

if (require.main === module) {
  try {
    const opts = parseCliArgs(process.argv);
    const res = prepareCentralConfig(opts);
    if (res.mode === 'local') {
      console.log(`[prepare-central-config] Generated explicit local-mode config at ${res.outPath}`);
    } else {
      console.log(
        `[prepare-central-config] Generated production Express config (${res.config.backendUrl}) at ${res.outPath}`
      );
    }
  } catch (err) {
    console.error(`[prepare-central-config] ERROR: ${err?.message || err}`);
    process.exit(1);
  }
}

module.exports = {
  DEFAULT_OUT_PATH,
  DEFAULT_SOURCE_PATH,
  prepareCentralConfig,
};
