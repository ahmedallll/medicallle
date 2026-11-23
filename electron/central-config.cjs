'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_NAME = 'central-backend-config.json';

const PLACEHOLDER_HOSTNAMES = new Set([
  'your-real-backend-domain',
  'your-actual-server-domain',
  'example-clinic-domain.dz',
  'your-project.supabase.co',
  'votre-projet.supabase.co',
  'example.supabase.co',
  'clinic-example.supabase.co',
]);

let lastConfigError = null;

function isPlaceholderUrl(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^\[?INSERT/i.test(trimmed) || /^YOUR[-_]/i.test(trimmed)) return true;
  if (/votre[-_]?projet/i.test(trimmed)) return true;
  if (/<[^>]+>/.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return PLACEHOLDER_HOSTNAMES.has(host) || host.includes('<') || host.includes('>');
  } catch {
    return false;
  }
}

function isPlaceholderSupabaseKey(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^\[?INSERT/i.test(trimmed) || /^YOUR[-_]/i.test(trimmed)) return true;
  if (/^sb_publishable_\.\.\.$/i.test(trimmed)) return true;
  if (/^(example|placeholder|votre[_-])/i.test(trimmed)) return true;
  if (/<[^>]+>/.test(trimmed)) return true;
  return false;
}

function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const jsonStr = Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(jsonStr);
  } catch {
    return null;
  }
}

function isForbiddenSecretKey(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^sb_secret_/i.test(trimmed)) return true;
  if (trimmed.includes('SERVICE_ROLE_KEY')) return true;
  const payload = decodeJwtPayload(trimmed);
  if (payload && String(payload.role || '').toLowerCase() === 'service_role') {
    return true;
  }
  return false;
}

function normalizeSupabaseConfig(rawUrl, rawKey) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('URL Supabase manquante.');
  }

  const trimmedUrl = rawUrl.trim();
  if (isPlaceholderUrl(trimmedUrl)) {
    throw new Error(
      'URL Supabase non configurée (valeur de démonstration détectée).'
    );
  }

  let url;
  try {
    url = new URL(trimmedUrl);
  } catch {
    throw new Error('URL Supabase invalide.');
  }

  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'localhost' &&
    url.hostname !== '127.0.0.1'
  ) {
    throw new Error('HTTPS est requis pour le serveur Supabase.');
  }

  if (url.username || url.password) {
    throw new Error("L'URL Supabase ne doit pas contenir d'identifiants.");
  }

  if (url.search || url.hash) {
    throw new Error("L'URL Supabase ne doit pas contenir de paramètres ou fragments.");
  }

  const cleanKey = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!cleanKey || isPlaceholderSupabaseKey(cleanKey)) {
    throw new Error('Clé publique Supabase (Publishable Key) manquante ou invalide.');
  }

  if (isForbiddenSecretKey(cleanKey)) {
    throw new Error(
      "Clé secrète (service_role ou sb_secret_) interdite dans l'application cliente. Utilisez uniquement la clé publique (Publishable Key)."
    );
  }

  const cleanPathname = url.pathname.replace(/\/+$/, '');
  const supabaseUrl = url.origin + cleanPathname;

  return {
    supabaseUrl,
    supabasePublishableKey: cleanKey,
  };
}

function isAuthorizedUserOverride(config) {
  if (!config || typeof config !== 'object') return false;
  return (
    config.userOverride === true &&
    config.overrideAuthorizedBy === 'mediflow-dz' &&
    typeof config.overrideReason === 'string' &&
    config.overrideReason.trim().length > 0
  );
}

function extractHostname(urlString) {
  if (!urlString || typeof urlString !== 'string') return null;
  try {
    return new URL(urlString).hostname;
  } catch {
    return null;
  }
}

function getConfigLocations(appInstance = null) {
  const packagedPath = process.resourcesPath
    ? path.join(process.resourcesPath, CONFIG_NAME)
    : null;

  let userPath = null;
  if (appInstance && typeof appInstance.getPath === 'function') {
    try {
      const userDir = appInstance.getPath('userData');
      if (userDir) {
        userPath = path.join(userDir, CONFIG_NAME);
      }
    } catch {}
  }

  const devPath = path.resolve(__dirname, '..', CONFIG_NAME);

  return {
    packagedPath,
    userPath:
      userPath && packagedPath && path.resolve(userPath) === path.resolve(packagedPath)
        ? null
        : userPath,
    devPath:
      (packagedPath && path.resolve(devPath) === path.resolve(packagedPath)) ||
      (userPath && path.resolve(devPath) === path.resolve(userPath))
        ? null
        : devPath,
  };
}

function inspectConfigFile(configPath, locationKind) {
  if (!configPath || !fs.existsSync(configPath)) {
    return { exists: false, status: 'missing', locationKind, configPath };
  }

  let config;
  try {
    config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    return {
      exists: true,
      status: 'invalid',
      provider: 'supabase',
      locationKind,
      configPath,
      configError: `Fichier central-backend-config.json invalide (${locationKind}): ${err.message}`,
    };
  }

  const authorizedOverride = isAuthorizedUserOverride(config);
  const overrideReason =
    authorizedOverride && typeof config?.overrideReason === 'string'
      ? config.overrideReason.trim()
      : null;

  if (config?.provider === 'local' && config?.intentionalLocalBuild === true) {
    return {
      exists: true,
      status: 'intentional_local',
      provider: 'local',
      intentionalLocalBuild: true,
      isAuthorizedOverride: authorizedOverride,
      overrideReason,
      locationKind,
      configPath,
    };
  }

  if (config?.provider === 'express' || (config?.backendUrl && !config?.supabaseUrl)) {
    return {
      exists: true,
      status: 'legacy_express',
      provider: 'supabase',
      locationKind,
      configPath,
      isAuthorizedOverride: authorizedOverride,
      overrideReason,
      configError:
        'Configuration Express obsolète détectée. MediFlow DZ utilise Supabase comme backend cloud.',
    };
  }

  const rawUrl = typeof config?.supabaseUrl === 'string' ? config.supabaseUrl.trim() : '';
  const rawKey = String(
    config?.supabasePublishableKey || config?.supabaseAnonKey || ''
  ).trim();

  if (isForbiddenSecretKey(rawKey)) {
    return {
      exists: true,
      status: 'invalid',
      provider: 'supabase',
      locationKind,
      configPath,
      isAuthorizedOverride: authorizedOverride,
      overrideReason,
      configError:
        "Clé secrète (service_role ou sb_secret_) interdite dans central-backend-config.json.",
    };
  }

  const urlMissingOrPlaceholder = !rawUrl || isPlaceholderUrl(rawUrl);
  const keyMissingOrPlaceholder = !rawKey || isPlaceholderSupabaseKey(rawKey);

  if (urlMissingOrPlaceholder && keyMissingOrPlaceholder) {
    return {
      exists: true,
      status: 'unconfigured',
      locationKind,
      configPath,
      isAuthorizedOverride: authorizedOverride,
      overrideReason,
    };
  }

  try {
    const normalized = normalizeSupabaseConfig(rawUrl, rawKey);
    return {
      exists: true,
      status: 'supabase',
      provider: 'supabase',
      supabaseUrl: normalized.supabaseUrl,
      supabasePublishableKey: normalized.supabasePublishableKey,
      supabaseHostname: extractHostname(normalized.supabaseUrl),
      isAuthorizedOverride: authorizedOverride,
      overrideReason,
      locationKind,
      configPath,
    };
  } catch (err) {
    return {
      exists: true,
      status: 'invalid',
      provider: 'supabase',
      locationKind,
      configPath,
      isAuthorizedOverride: authorizedOverride,
      overrideReason,
      configError: err.message,
    };
  }
}

function isConfiguredEntry(entry) {
  return Boolean(
    entry &&
      entry.exists &&
      (entry.status === 'supabase' || entry.status === 'intentional_local')
  );
}

function describeEntryTarget(entry) {
  if (!entry) return 'inconnue';
  if (entry.status === 'supabase') {
    return `Supabase (${entry.supabaseHostname || extractHostname(entry.supabaseUrl) || entry.supabaseUrl})`;
  }
  if (entry.status === 'intentional_local') return 'Mode Local hors-ligne';
  return entry.status || 'inconnue';
}

function areEntriesEquivalent(a, b) {
  if (!a || !b || a.status !== b.status) return false;
  if (a.status === 'supabase') {
    return (
      a.supabaseUrl === b.supabaseUrl &&
      a.supabasePublishableKey === b.supabasePublishableKey
    );
  }
  if (a.status === 'intentional_local') {
    return true;
  }
  return false;
}

function buildResultFromEntry(entry, configSource, isExplicitOverride) {
  if (entry.status === 'intentional_local') {
    return {
      mode: 'local',
      isRemote: false,
      provider: 'local',
      supabaseUrl: null,
      supabasePublishableKey: null,
      supabaseHostname: null,
      backendUrl: null,
      backendHostname: null,
      configSource,
      isExplicitOverride: Boolean(isExplicitOverride),
      overrideReason: isExplicitOverride ? entry.overrideReason || null : null,
      configError: null,
    };
  }

  const host = entry.supabaseHostname || extractHostname(entry.supabaseUrl) || null;
  return {
    mode: 'remote',
    isRemote: true,
    provider: 'supabase',
    supabaseUrl: entry.supabaseUrl,
    supabasePublishableKey: entry.supabasePublishableKey,
    supabaseHostname: host,
    backendUrl: entry.supabaseUrl,
    backendHostname: host,
    configSource,
    isExplicitOverride: Boolean(isExplicitOverride),
    overrideReason: isExplicitOverride ? entry.overrideReason || null : null,
    configError: null,
  };
}

function buildErrorResult({
  provider = 'supabase',
  mode = 'remote',
  isRemote = true,
  configSource = 'conflict',
  isExplicitOverride = false,
  overrideReason = null,
  configError,
}) {
  lastConfigError = configError;
  return {
    mode,
    isRemote,
    provider,
    supabaseUrl: null,
    supabasePublishableKey: null,
    supabaseHostname: null,
    backendUrl: null,
    backendHostname: null,
    configSource,
    isExplicitOverride,
    overrideReason,
    configError,
  };
}

function getCandidateConfigPaths(appInstance = null) {
  const { packagedPath, userPath, devPath } = getConfigLocations(appInstance);
  return [packagedPath, userPath, devPath].filter(Boolean);
}

function getProductionBackendUrl(appInstance = null) {
  const modeInfo = getClinicOperatingMode(appInstance);
  if (modeInfo.configError) {
    throw new Error(modeInfo.configError);
  }
  if (modeInfo.isRemote && modeInfo.supabaseUrl) {
    return modeInfo.supabaseUrl;
  }
  lastConfigError =
    'Supabase backend is not configured. Configure central-backend-config.json.';
  throw new Error(lastConfigError);
}

/**
 * Determines whether MediFlow should run in REMOTE CLINIC MODE (Supabase Cloud Backend)
 * or LOCAL MODE (offline local SQLite).
 *
 * Precedence:
 *  1. Explicit environment variables (MEDIFLOW_SUPABASE_URL + MEDIFLOW_SUPABASE_PUBLISHABLE_KEY / MEDIFLOW_SUPABASE_ANON_KEY)
 *  2. Explicit authorized userData override created by MediFlow migration/config workflow
 *     (requires userOverride === true && overrideAuthorizedBy === 'mediflow-dz' && overrideReason)
 *  3. Authoritative packaged configuration in process.resourcesPath/central-backend-config.json
 *     - If an unmarked userData Supabase configuration exists with DIFFERENT credentials, fail closed
 *       with an explicit configuration conflict error rather than silently choosing one.
 *     - Legacy Express userData files are ignored when a valid packaged/dev Supabase config exists.
 *  4. Development root central-backend-config.json (only when not packaged)
 */
function getClinicOperatingMode(appInstance = null) {
  lastConfigError = null;

  // 1. Explicit Supabase environment variables
  const envUrl = String(process.env.MEDIFLOW_SUPABASE_URL || '').trim();
  const envKey = String(
    process.env.MEDIFLOW_SUPABASE_PUBLISHABLE_KEY ||
      process.env.MEDIFLOW_SUPABASE_ANON_KEY ||
      ''
  ).trim();
  if (envUrl || envKey) {
    try {
      const normalized = normalizeSupabaseConfig(envUrl, envKey);
      const host = extractHostname(normalized.supabaseUrl);
      return {
        mode: 'remote',
        isRemote: true,
        provider: 'supabase',
        supabaseUrl: normalized.supabaseUrl,
        supabasePublishableKey: normalized.supabasePublishableKey,
        supabaseHostname: host,
        backendUrl: normalized.supabaseUrl,
        backendHostname: host,
        configSource: 'environment',
        isExplicitOverride: false,
        overrideReason: null,
        configError: null,
      };
    } catch (err) {
      return buildErrorResult({
        provider: 'supabase',
        configSource: 'environment',
        configError: err.message,
      });
    }
  }

  const isPackagedApp = Boolean(appInstance && appInstance.isPackaged === true);
  const { packagedPath, userPath, devPath } = getConfigLocations(appInstance);

  const packagedEntry = inspectConfigFile(packagedPath, 'packaged');
  const userEntry = inspectConfigFile(userPath, 'user');
  const devEntry = isPackagedApp
    ? { exists: false, status: 'missing', locationKind: 'development', configPath: null }
    : inspectConfigFile(devPath, 'development');

  // Corrupted JSON, secret keys, or malformed URLs always fail closed
  for (const entry of [packagedEntry, userEntry, devEntry]) {
    if (entry.status === 'invalid') {
      const sourceLabel =
        entry.locationKind === 'user'
          ? entry.isAuthorizedOverride
            ? 'user_override'
            : 'user'
          : entry.locationKind;
      return buildErrorResult({
        provider: 'supabase',
        configSource: sourceLabel,
        isExplicitOverride: Boolean(entry.locationKind === 'user' && entry.isAuthorizedOverride),
        overrideReason: entry.overrideReason || null,
        configError: entry.configError,
      });
    }
  }

  // Packaged or development config must never be legacy Express-only
  if (packagedEntry.status === 'legacy_express') {
    return buildErrorResult({
      provider: 'supabase',
      configSource: 'packaged',
      configError: packagedEntry.configError,
    });
  }
  if (!isPackagedApp && devEntry.status === 'legacy_express') {
    return buildErrorResult({
      provider: 'supabase',
      configSource: 'development',
      configError: devEntry.configError,
    });
  }

  const packagedConfigured = isConfiguredEntry(packagedEntry);
  const userConfigured = isConfiguredEntry(userEntry);
  const devConfigured = !isPackagedApp && isConfiguredEntry(devEntry);

  // 2. Packaged configuration exists (authoritative default for packaged production)
  if (packagedConfigured) {
    if (userConfigured) {
      if (userEntry.isAuthorizedOverride) {
        return buildResultFromEntry(userEntry, 'user_override', true);
      }
      if (areEntriesEquivalent(packagedEntry, userEntry)) {
        return buildResultFromEntry(packagedEntry, 'packaged', false);
      }
      return buildErrorResult({
        provider: 'supabase',
        configSource: 'conflict',
        isExplicitOverride: false,
        configError: `Conflit de configuration dans central-backend-config.json : la configuration empaquetée pointe vers ${describeEntryTarget(
          packagedEntry
        )}, tandis qu'une configuration utilisateur dans userData pointe vers ${describeEntryTarget(
          userEntry
        )} sans autorisation explicite de remplacement. Supprimez l'ancien fichier userData/central-backend-config.json ou réexécutez la migration Supabase.`,
      });
    }

    return buildResultFromEntry(packagedEntry, 'packaged', false);
  }

  // 3. No configured packaged resources file: check userData & development configs
  if (userConfigured) {
    if (userEntry.isAuthorizedOverride) {
      return buildResultFromEntry(userEntry, 'user_override', true);
    }

    if (devConfigured && !areEntriesEquivalent(devEntry, userEntry)) {
      return buildErrorResult({
        provider: 'supabase',
        configSource: 'conflict',
        isExplicitOverride: false,
        configError: `Conflit de configuration dans central-backend-config.json : le projet pointe vers ${describeEntryTarget(
          devEntry
        )}, tandis que userData pointe vers ${describeEntryTarget(
          userEntry
        )} sans autorisation explicite de remplacement.`,
      });
    }

    if (devConfigured && areEntriesEquivalent(devEntry, userEntry)) {
      return buildResultFromEntry(devEntry, 'development', false);
    }

    return buildErrorResult({
      provider: 'supabase',
      configSource: 'user_unverified',
      isExplicitOverride: false,
      configError: `Configuration utilisateur non autorisée détectée dans userData/central-backend-config.json (${describeEntryTarget(
        userEntry
      )}) sans marqueur de remplacement explicite MediFlow (userOverride). Reconfigurez via MediFlow ou utilisez un installateur empaqueté valide.`,
    });
  }

  if (devConfigured) {
    const devSource = devEntry.status === 'intentional_local' ? 'local' : 'development';
    return buildResultFromEntry(devEntry, devSource, false);
  }

  if (userEntry.status === 'legacy_express') {
    return buildErrorResult({
      provider: 'supabase',
      configSource: 'user',
      configError: userEntry.configError,
    });
  }

  if (
    process.env.USE_REMOTE_BACKEND === '1' ||
    process.env.USE_REMOTE_BACKEND === 'true'
  ) {
    return buildErrorResult({
      provider: 'supabase',
      configSource: 'missing',
      configError: "Le backend cloud Supabase de la clinique n'est pas configuré.",
    });
  }

  const allowLocalOverride = process.env.MEDIFLOW_ALLOW_LOCAL_MODE === '1';
  if (isPackagedApp && !allowLocalOverride) {
    return buildErrorResult({
      provider: 'supabase',
      configSource: 'missing',
      configError:
        "Configuration Supabase manquante dans l'installateur de production. Empaquetez avec MEDIFLOW_SUPABASE_URL et MEDIFLOW_SUPABASE_PUBLISHABLE_KEY (scripts/prepare-supabase-config.cjs) ou --offline.",
    });
  }

  return {
    mode: 'local',
    isRemote: false,
    provider: 'local',
    supabaseUrl: null,
    supabasePublishableKey: null,
    supabaseHostname: null,
    backendUrl: null,
    backendHostname: null,
    configSource: 'local',
    isExplicitOverride: false,
    overrideReason: null,
    configError: null,
  };
}

function getSafeConfigDiagnostics(appInstance = null) {
  const modeInfo = getClinicOperatingMode(appInstance);
  return {
    mode: modeInfo.mode,
    isRemote: modeInfo.isRemote,
    provider: modeInfo.provider || 'local',
    supabaseUrl: modeInfo.supabaseUrl || null,
    supabaseHostname:
      modeInfo.supabaseHostname || extractHostname(modeInfo.supabaseUrl) || null,
    backendUrl: modeInfo.supabaseUrl || null,
    backendHostname:
      modeInfo.supabaseHostname || extractHostname(modeInfo.supabaseUrl) || null,
    configSource: modeInfo.configSource || (modeInfo.isRemote ? 'unknown' : 'local'),
    isExplicitOverride: Boolean(modeInfo.isExplicitOverride),
    overrideReason: modeInfo.overrideReason || null,
    configError: modeInfo.configError || null,
  };
}

function writeUserSupabaseConfig(
  appInstance,
  {
    supabaseUrl,
    supabasePublishableKey,
    overrideReason = 'mediflow_supabase_migration',
  }
) {
  const normalized = normalizeSupabaseConfig(supabaseUrl, supabasePublishableKey);
  if (!appInstance || typeof appInstance.getPath !== 'function') {
    throw new Error(
      'Répertoire userData indisponible pour écrire la configuration Supabase.'
    );
  }
  const targetDir = appInstance.getPath('userData');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const cleanReason =
    typeof overrideReason === 'string' && overrideReason.trim()
      ? overrideReason.trim()
      : 'mediflow_supabase_migration';
  const targetPath = path.join(targetDir, CONFIG_NAME);
  const payload = {
    provider: 'supabase',
    supabaseUrl: normalized.supabaseUrl,
    supabasePublishableKey: normalized.supabasePublishableKey,
    userOverride: true,
    overrideAuthorizedBy: 'mediflow-dz',
    overrideReason: cleanReason,
    configuredAt: new Date().toISOString(),
  };
  fs.writeFileSync(targetPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return {
    configPath: targetPath,
    provider: 'supabase',
    supabaseUrl: normalized.supabaseUrl,
    supabaseHostname: extractHostname(normalized.supabaseUrl),
    userOverride: true,
    overrideAuthorizedBy: 'mediflow-dz',
    overrideReason: cleanReason,
  };
}

function getProductionBackendConfigError() {
  return lastConfigError;
}

module.exports = {
  CONFIG_NAME,
  getProductionBackendUrl,
  getProductionBackendConfigError,
  getClinicOperatingMode,
  getSafeConfigDiagnostics,
  getCandidateConfigPaths,
  normalizeSupabaseConfig,
  writeUserSupabaseConfig,
  isAuthorizedUserOverride,
  isPlaceholderUrl,
  isPlaceholderSupabaseKey,
  isForbiddenSecretKey,
};
