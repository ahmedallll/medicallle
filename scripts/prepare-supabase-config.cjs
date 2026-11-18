'use strict';

const fs = require('fs');
const path = require('path');
const centralConfig = require('../electron/central-config.cjs');

const DEFAULT_OUT_PATH = path.resolve(__dirname, '../build-resources/central-backend-config.json');

function prepareSupabaseConfig(options = {}) {
  const offline = Boolean(options.offline);
  const outPath = path.resolve(options.outPath || DEFAULT_OUT_PATH);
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

  const rawUrl = String(env.MEDIFLOW_SUPABASE_URL || '').trim();
  const rawKey = String(
    env.MEDIFLOW_SUPABASE_PUBLISHABLE_KEY || env.MEDIFLOW_SUPABASE_ANON_KEY || ''
  ).trim();

  if (!rawUrl || !rawKey) {
    throw new Error(
      'Variables d’environnement manquantes : MEDIFLOW_SUPABASE_URL et MEDIFLOW_SUPABASE_PUBLISHABLE_KEY sont requises pour générer central-backend-config.json de production (ou utilisez --offline / electron:dist:local pour un build local explicite).'
    );
  }

  const normalized = centralConfig.normalizeSupabaseConfig(rawUrl, rawKey);
  const remotePayload = {
    provider: 'supabase',
    supabaseUrl: normalized.supabaseUrl,
    supabasePublishableKey: normalized.supabasePublishableKey,
    packagedBuild: true,
    generatedAt: new Date().toISOString(),
  };

  fs.writeFileSync(outPath, JSON.stringify(remotePayload, null, 2) + '\n', 'utf8');

  // Post-write verification: ensure packaged config on disk has real values and zero secret keys
  const written = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  if (
    !written ||
    written.provider !== 'supabase' ||
    centralConfig.isPlaceholderUrl(written.supabaseUrl) ||
    centralConfig.isPlaceholderSupabaseKey(written.supabasePublishableKey) ||
    centralConfig.isForbiddenSecretKey(written.supabasePublishableKey) ||
    written.userOverride === true
  ) {
    throw new Error('La vérification post-écriture de central-backend-config.json a échoué.');
  }
  const renormalized = centralConfig.normalizeSupabaseConfig(
    written.supabaseUrl,
    written.supabasePublishableKey
  );
  if (
    renormalized.supabaseUrl !== normalized.supabaseUrl ||
    renormalized.supabasePublishableKey !== normalized.supabasePublishableKey
  ) {
    throw new Error('Incohérence détectée après écriture de central-backend-config.json.');
  }

  return { success: true, mode: 'supabase', outPath, config: remotePayload };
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
    const res = prepareSupabaseConfig(opts);
    if (res.mode === 'local') {
      console.log(`[prepare-supabase-config] Generated explicit local-mode config at ${res.outPath}`);
    } else {
      console.log(
        `[prepare-supabase-config] Generated production Supabase config (${res.config.supabaseUrl}) at ${res.outPath}`
      );
    }
  } catch (err) {
    console.error(`[prepare-supabase-config] ERROR: ${err?.message || err}`);
    process.exit(1);
  }
}

module.exports = {
  DEFAULT_OUT_PATH,
  prepareSupabaseConfig,
};
