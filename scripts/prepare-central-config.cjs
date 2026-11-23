'use strict';

const fs = require('fs');
const path = require('path');
const centralConfig = require('../electron/central-config.cjs');

const DEFAULT_OUT_PATH = path.resolve(__dirname, '../build-resources/central-backend-config.json');

function prepareCentralConfig(options = {}) {
  const offline = Boolean(options.offline);
  const outPath = path.resolve(options.outPath || DEFAULT_OUT_PATH);
  const env = options.env || process.env;

  const outDir = path.dirname(outPath);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const rawBackendUrl = String(env.MEDIFLOW_CENTRAL_BACKEND_URL || '').trim();

  if (offline || !rawBackendUrl || centralConfig.isPlaceholderUrl(rawBackendUrl)) {
    const localPayload = {
      provider: 'local',
      mode: 'local',
      intentionalLocalBuild: true,
      generatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(outPath, JSON.stringify(localPayload, null, 2) + '\n', 'utf8');
    return { success: true, mode: 'local', outPath, config: localPayload };
  }

  const normalizedUrl = centralConfig.normalizeBackendUrl(rawBackendUrl);
  const remotePayload = {
    provider: 'express',
    mode: 'remote',
    backendUrl: normalizedUrl,
    packagedBuild: true,
    generatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(outPath, JSON.stringify(remotePayload, null, 2) + '\n', 'utf8');

  const written = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  if (
    !written ||
    written.provider !== 'express' ||
    centralConfig.isPlaceholderUrl(written.backendUrl) ||
    written.userOverride === true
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

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--offline') {
      offline = true;
    } else if (args[i] === '--out' && args[i + 1]) {
      outPath = args[i + 1];
      i++;
    }
  }
  return { offline, outPath };
}

if (require.main === module) {
  try {
    const opts = parseCliArgs(process.argv);
    const res = prepareCentralConfig(opts);
    if (res.mode === 'local') {
      console.log(`[prepare-central-config] Generated local-mode config at ${res.outPath}`);
    } else {
      console.log(
        `[prepare-central-config] Generated Express remote config (${res.config.backendUrl}) at ${res.outPath}`
      );
    }
  } catch (err) {
    console.error(`[prepare-central-config] ERROR: ${err?.message || err}`);
    process.exit(1);
  }
}

module.exports = {
  DEFAULT_OUT_PATH,
  prepareCentralConfig,
};
