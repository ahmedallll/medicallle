'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_NAME = 'central-backend-config.json';

const PLACEHOLDER_HOSTNAMES = new Set([
  'your-real-backend-domain',
  'your-actual-server-domain',
  'example-clinic-domain.dz',
  'your-project-ref.supabase.co',
  'your-project.supabase.co',
]);

let lastConfigError = null;

function isPlaceholderUrl(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^\[INSERT/i.test(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return PLACEHOLDER_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isPlaceholderSupabaseKey(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return (
    /^\[?INSERT/i.test(trimmed) ||
    /^YOUR[-_]/i.test(trimmed) ||
    /your[-_]?(supabase|anon|publishable)[-_]?key/i.test(trimmed) ||
    trimmed === 'sb_publishable_...'
  );
}

function isForbiddenSecretKey(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^sb_secret_/i.test(trimmed)) return true;
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const payload = JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
      if (payload && String(payload.role || '').toLowerCase() === 'service_role') {
        return true;
      }
    } catch {}
  }
  return false;
}

function normalizeSupabaseConfig(rawUrl, rawKey) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('URL Supabase manquante.');
  }
  let url;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL Supabase invalide.');
  }
  if (isPlaceholderUrl(url.href)) {
    throw new Error('URL Supabase placeholder non autorisée.');
  }
  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'localhost' &&
    url.hostname !== '127.0.0.1'
  ) {
    throw new Error('HTTPS est requis pour URL Supabase.');
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("URL Supabase ne doit pas contenir d'identifiants, paramètres ou fragments.");
  }

  const key = String(rawKey || '').trim();
  if (isPlaceholderSupabaseKey(key)) {
    throw new Error('Clé publique Supabase manquante ou invalide.');
  }
  if (isForbiddenSecretKey(key)) {
    throw new Error('Clé secrète (service_role) strictement interdite côté client.');
  }

  return {
    supabaseUrl: url.origin,
    supabasePublishableKey: key,
  };
}

function normalizeBackendUrl(value) {
  if (!value || typeof value !== 'string') {
    throw new Error('URL du serveur central manquante.');
  }

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('URL du serveur central invalide.');
  }

  if (PLACEHOLDER_HOSTNAMES.has(url.hostname.toLowerCase()) || /^\[INSERT/i.test(value.trim())) {
    throw new Error(
      "Le serveur central n'est pas configuré. Configurez central-backend-config.json ou utilisez le mode local."
    );
  }

  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'localhost' &&
    url.hostname !== '127.0.0.1'
  ) {
    throw new Error('HTTPS est requis pour le serveur central (sauf localhost / 127.0.0.1).');
  }

  if (url.username || url.password) {
    throw new Error("Les identifiants ne peuvent pas être inclus dans l'URL du serveur.");
  }

  if (url.search || url.hash) {
    throw new Error("L'URL du serveur central ne peut pas contenir de paramètres ou de fragments.");
  }

  const pathname = url.pathname.replace(/\/+$/, '');

  if (pathname !== '/api/central') {
    throw new Error("L'URL du serveur central doit se terminer par /api/central.");
  }

  return url.origin + pathname;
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
      provider: 'local',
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

  if (config?.provider === 'supabase' || config?.supabaseUrl) {
    try {
      const normalized = normalizeSupabaseConfig(config.supabaseUrl, config.supabasePublishableKey);
      return {
        exists: true,
        status: 'supabase',
        provider: 'supabase',
        supabaseUrl: normalized.supabaseUrl,
        supabasePublishableKey: normalized.supabasePublishableKey,
        backendHostname: extractHostname(normalized.supabaseUrl),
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

  if (config?.backendUrl && !isPlaceholderUrl(config.backendUrl)) {
    try {
      const normalized = normalizeBackendUrl(config.backendUrl);
      return {
        exists: true,
        status: 'express',
        provider: 'express',
        backendUrl: normalized,
        backendHostname: extractHostname(normalized),
        isAuthorizedOverride: authorizedOverride,
        overrideReason,
        locationKind,
        configPath,
      };
    } catch (err) {
      return {
        exists: true,
        status: 'invalid',
        provider: 'express',
        locationKind,
        configPath,
        isAuthorizedOverride: authorizedOverride,
        overrideReason,
        configError: err.message,
      };
    }
  }

  // Legacy Supabase configs or placeholder templates resolve cleanly as unconfigured (Local Mode)
  return {
    exists: true,
    status: 'unconfigured',
    locationKind,
    configPath,
    isAuthorizedOverride: authorizedOverride,
    overrideReason,
  };
}

function isConfiguredEntry(entry) {
  return Boolean(
    entry &&
      entry.exists &&
      (entry.status === 'express' || entry.status === 'supabase' || entry.status === 'intentional_local')
  );
}

function describeEntryTarget(entry) {
  if (!entry) return 'inconnue';
  if (entry.status === 'supabase') {
    return `Supabase (${entry.backendHostname || entry.supabaseUrl})`;
  }
  if (entry.status === 'express') {
    return `Express (${extractHostname(entry.backendUrl) || entry.backendUrl})`;
  }
  if (entry.status === 'intentional_local') return 'Mode Local hors-ligne';
  return entry.status || 'inconnue';
}

function areEntriesEquivalent(a, b) {
  if (!a || !b || a.status !== b.status) return false;
  if (a.status === 'supabase') {
    return a.supabaseUrl === b.supabaseUrl && a.supabasePublishableKey === b.supabasePublishableKey;
  }
  if (a.status === 'express') {
    return a.backendUrl === b.backendUrl;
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
      backendUrl: null,
      backendHostname: null,
      configSource,
      isExplicitOverride: Boolean(isExplicitOverride),
      overrideReason: isExplicitOverride ? entry.overrideReason || null : null,
      configError: null,
    };
  }
  if (entry.status === 'supabase') {
    return {
      mode: 'remote',
      isRemote: true,
      provider: 'supabase',
      supabaseUrl: entry.supabaseUrl,
      supabasePublishableKey: entry.supabasePublishableKey,
      backendUrl: entry.supabaseUrl,
      backendHostname: entry.backendHostname || extractHostname(entry.supabaseUrl),
      configSource,
      isExplicitOverride: Boolean(isExplicitOverride),
      overrideReason: isExplicitOverride ? entry.overrideReason || null : null,
      configError: null,
    };
  }
  return {
    mode: 'remote',
    isRemote: true,
    provider: 'express',
    backendUrl: entry.backendUrl,
    backendHostname: entry.backendHostname || extractHostname(entry.backendUrl),
    configSource,
    isExplicitOverride: Boolean(isExplicitOverride),
    overrideReason: isExplicitOverride ? entry.overrideReason || null : null,
    configError: null,
  };
}

function buildErrorResult({
  provider = 'express',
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
  if (modeInfo.isRemote && modeInfo.backendUrl) {
    return modeInfo.backendUrl;
  }
  lastConfigError =
    "Le serveur central de la clinique n'est pas configuré dans central-backend-config.json.";
  throw new Error(lastConfigError);
}

/**
 * Determines whether MediFlow should run in LOCAL MODE (SQLite standalone)
 * or REMOTE CLINIC MODE (Express CentralBackend).
 *
 * Precedence:
 *  1. Explicit environment variable (MEDIFLOW_CENTRAL_BACKEND_URL)
 *  2. Authorized userData override (created by MediFlow migration/config workflow)
 *  3. Packaged resources central-backend-config.json (authoritative for packaged installs)
 *  4. Development root central-backend-config.json (only when not packaged)
 *  5. Default: clean LOCAL MODE (even in packaged builds when no remote Express URL is set)
 */
function getClinicOperatingMode(appInstance = null) {
  lastConfigError = null;

  // 1. Explicit Express central backend env variable
  const envUrl = process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
  if (envUrl && envUrl.trim()) {
    try {
      const normalized = normalizeBackendUrl(envUrl);
      return {
        mode: 'remote',
        isRemote: true,
        provider: 'express',
        backendUrl: normalized,
        backendHostname: extractHostname(normalized),
        configSource: 'environment',
        isExplicitOverride: false,
        overrideReason: null,
        configError: null,
      };
    } catch (err) {
      return buildErrorResult({
        provider: 'express',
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

  // Corrupted JSON or invalid Express URLs fail closed
  for (const entry of [packagedEntry, userEntry, devEntry]) {
    if (entry.status === 'invalid') {
      const sourceLabel =
        entry.locationKind === 'user'
          ? entry.isAuthorizedOverride
            ? 'user_override'
            : 'user'
          : entry.locationKind;
      return buildErrorResult({
        provider: entry.provider || 'express',
        configSource: sourceLabel,
        isExplicitOverride: Boolean(entry.locationKind === 'user' && entry.isAuthorizedOverride),
        overrideReason: entry.overrideReason || null,
        configError: entry.configError,
      });
    }
  }

  const packagedConfigured = isConfiguredEntry(packagedEntry);
  const userConfigured = isConfiguredEntry(userEntry);
  const devConfigured = !isPackagedApp && isConfiguredEntry(devEntry);

  // 2. Packaged configuration exists
  if (packagedConfigured) {
    if (userConfigured) {
      if (userEntry.isAuthorizedOverride) {
        return buildResultFromEntry(userEntry, 'user_override', true);
      }
      if (areEntriesEquivalent(packagedEntry, userEntry)) {
        return buildResultFromEntry(packagedEntry, 'packaged', false);
      }
      return buildErrorResult({
        provider: packagedEntry.provider || userEntry.provider || 'express',
        configSource: 'conflict',
        isExplicitOverride: false,
        configError: `Conflit de configuration dans central-backend-config.json : la configuration empaquetée pointe vers ${describeEntryTarget(
          packagedEntry
        )}, tandis qu'une configuration utilisateur dans userData pointe vers ${describeEntryTarget(
          userEntry
        )} sans autorisation explicite de remplacement. Utilisez le workflow de configuration/migration MediFlow ou supprimez l'ancien fichier userData/central-backend-config.json.`,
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
        provider: devEntry.provider || userEntry.provider || 'express',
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
      provider: userEntry.provider || 'express',
      configSource: 'user_unverified',
      isExplicitOverride: false,
      configError: `Configuration utilisateur non autorisée détectée dans userData/central-backend-config.json (${describeEntryTarget(
        userEntry
      )}) sans marqueur de remplacement explicite MediFlow (userOverride). Reconfigurez via le workflow de migration MediFlow.`,
    });
  }

  if (devConfigured) {
    const devSource = devEntry.status === 'intentional_local' ? 'local' : 'development';
    return buildResultFromEntry(devEntry, devSource, false);
  }

  if (
    process.env.USE_REMOTE_BACKEND === '1' ||
    process.env.USE_REMOTE_BACKEND === 'true'
  ) {
    return buildErrorResult({
      provider: 'express',
      configSource: 'missing',
      configError: "Le backend central de la clinique n'est pas configuré.",
    });
  }

  // 4. Default cleanly to LOCAL MODE (both development and packaged builds without a remote server)
  return {
    mode: 'local',
    isRemote: false,
    provider: 'local',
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
    backendUrl: modeInfo.backendUrl || null,
    backendHostname:
      modeInfo.backendHostname || extractHostname(modeInfo.backendUrl) || null,
    configSource: modeInfo.configSource || (modeInfo.isRemote ? 'unknown' : 'local'),
    isExplicitOverride: Boolean(modeInfo.isExplicitOverride),
    overrideReason: modeInfo.overrideReason || null,
    configError: modeInfo.configError || null,
  };
}

function writeUserExpressConfig(
  appInstance,
  { backendUrl, overrideReason = 'mediflow_migration_workflow' }
) {
  const normalizedUrl = normalizeBackendUrl(backendUrl);
  if (!appInstance || typeof appInstance.getPath !== 'function') {
    throw new Error("Répertoire userData indisponible pour écrire la configuration du serveur central.");
  }
  const targetDir = appInstance.getPath('userData');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const cleanReason =
    typeof overrideReason === 'string' && overrideReason.trim()
      ? overrideReason.trim()
      : 'mediflow_migration_workflow';
  const targetPath = path.join(targetDir, CONFIG_NAME);
  const payload = {
    provider: 'express',
    mode: 'remote',
    backendUrl: normalizedUrl,
    userOverride: true,
    overrideAuthorizedBy: 'mediflow-dz',
    overrideReason: cleanReason,
    configuredAt: new Date().toISOString(),
  };
  fs.writeFileSync(targetPath, JSON.stringify(payload, null, 2), 'utf8');
  return {
    configPath: targetPath,
    userOverride: true,
    overrideAuthorizedBy: 'mediflow-dz',
    overrideReason: cleanReason,
    backendUrl: normalizedUrl,
    backendHostname: extractHostname(normalizedUrl),
  };
}

function writeUserSupabaseConfig(
  appInstance,
  { supabaseUrl, supabasePublishableKey, overrideReason = 'mediflow_supabase_migration' }
) {
  const normalized = normalizeSupabaseConfig(supabaseUrl, supabasePublishableKey);
  if (!appInstance || typeof appInstance.getPath !== 'function') {
    throw new Error("Répertoire userData indisponible pour écrire la configuration Supabase.");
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
    mode: 'remote',
    supabaseUrl: normalized.supabaseUrl,
    supabasePublishableKey: normalized.supabasePublishableKey,
    userOverride: true,
    overrideAuthorizedBy: 'mediflow-dz',
    overrideReason: cleanReason,
    configuredAt: new Date().toISOString(),
  };
  fs.writeFileSync(targetPath, JSON.stringify(payload, null, 2), 'utf8');
  return {
    configPath: targetPath,
    userOverride: true,
    overrideAuthorizedBy: 'mediflow-dz',
    overrideReason: cleanReason,
    supabaseUrl: normalized.supabaseUrl,
    supabasePublishableKey: normalized.supabasePublishableKey,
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
  normalizeBackendUrl,
  writeUserExpressConfig,
  writeUserSupabaseConfig,
  isAuthorizedUserOverride,
  isPlaceholderUrl,
  isPlaceholderSupabaseKey,
  isForbiddenSecretKey,
  normalizeSupabaseConfig,
  extractHostname,
};
