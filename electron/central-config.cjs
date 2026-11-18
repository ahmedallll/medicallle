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

const PLACEHOLDER_KEYS = new Set([
  'your_supabase_publishable_key',
  'your-supabase-publishable-key',
  '[insert your supabase publishable key]',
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
  if (/^\[INSERT/i.test(trimmed)) return true;
  return PLACEHOLDER_KEYS.has(trimmed.toLowerCase());
}

function isForbiddenSecretKey(key) {
  if (!key || typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (/^sb_secret_/i.test(trimmed)) return true;
  if (/service_role/i.test(trimmed)) return true;
  const parts = trimmed.split('.');
  if (parts.length === 3) {
    try {
      const payloadJson = Buffer.from(
        parts[1].replace(/-/g, '+').replace(/_/g, '/'),
        'base64'
      ).toString('utf8');
      const payload = JSON.parse(payloadJson);
      if (payload && payload.role === 'service_role') {
        return true;
      }
    } catch {}
  }
  return false;
}

function normalizeBackendUrl(value) {
  if (!value || typeof value !== 'string') {
    throw new Error('Central backend URL is missing.');
  }

  const url = new URL(value.trim());

  if (PLACEHOLDER_HOSTNAMES.has(url.hostname.toLowerCase())) {
    throw new Error(
      'Central backend is not configured. Configure central-backend-config.json.'
    );
  }

  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'localhost' &&
    url.hostname !== '127.0.0.1'
  ) {
    throw new Error('HTTPS is required for the central backend.');
  }

  if (url.username || url.password) {
    throw new Error('Credentials cannot be included in the backend URL.');
  }

  if (url.search || url.hash) {
    throw new Error('Backend URL cannot contain query parameters or fragments.');
  }

  const pathname = url.pathname.replace(/\/+$/, '');

  if (pathname !== '/api/central') {
    throw new Error('Backend URL must end with /api/central.');
  }

  return url.origin + pathname;
}

function normalizeSupabaseConfig(supabaseUrl, publishableKey) {
  if (!supabaseUrl || typeof supabaseUrl !== 'string') {
    throw new Error('URL du projet Supabase manquante.');
  }

  let url;
  try {
    url = new URL(supabaseUrl.trim());
  } catch {
    throw new Error('URL du projet Supabase invalide.');
  }

  if (PLACEHOLDER_HOSTNAMES.has(url.hostname.toLowerCase()) || /^\[INSERT/i.test(supabaseUrl.trim())) {
    throw new Error('URL du projet Supabase non configurée.');
  }

  if (
    url.protocol !== 'https:' &&
    url.hostname !== 'localhost' &&
    url.hostname !== '127.0.0.1'
  ) {
    throw new Error('HTTPS est requis pour URL du projet Supabase.');
  }

  if (url.username || url.password || url.search || url.hash) {
    throw new Error('URL Supabase invalide (paramètres ou identifiants interdits).');
  }

  if (!publishableKey || typeof publishableKey !== 'string' || isPlaceholderSupabaseKey(publishableKey)) {
    throw new Error('Clé publique Supabase (Publishable Key) manquante.');
  }

  const cleanKey = publishableKey.trim();
  if (isForbiddenSecretKey(cleanKey)) {
    throw new Error(
      'Sécurité : clé secrète / service_role interdite dans l’application client. Utilisez uniquement la clé publique (Publishable Key).'
    );
  }

  return {
    supabaseUrl: url.origin,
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
    userPath: userPath && packagedPath && path.resolve(userPath) === path.resolve(packagedPath)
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

  if (
    isForbiddenSecretKey(config?.supabasePublishableKey) ||
    isForbiddenSecretKey(config?.supabaseAnonKey) ||
    config?.supabaseServiceRoleKey ||
    config?.serviceRoleKey ||
    config?.supabaseSecretKey
  ) {
    return {
      exists: true,
      status: 'security_error',
      provider: 'supabase',
      locationKind,
      configPath,
      configError:
        'Sécurité : clé secrète Supabase (service_role) détectée dans central-backend-config.json. Supprimez-la immédiatement.',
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

  const hasSupaUrl = Boolean(config?.supabaseUrl && !isPlaceholderUrl(config.supabaseUrl));
  const hasSupaKey = Boolean(
    (config?.supabasePublishableKey && !isPlaceholderSupabaseKey(config.supabasePublishableKey)) ||
      (config?.supabaseAnonKey && !isPlaceholderSupabaseKey(config.supabaseAnonKey))
  );

  if (hasSupaUrl || hasSupaKey) {
    try {
      const normalized = normalizeSupabaseConfig(
        config?.supabaseUrl,
        config?.supabasePublishableKey || config?.supabaseAnonKey
      );
      return {
        exists: true,
        status: 'supabase',
        provider: 'supabase',
        backendUrl: `${normalized.supabaseUrl}/functions/v1`,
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

  if (!isPlaceholderUrl(config?.backendUrl)) {
    try {
      const normalized = normalizeBackendUrl(config.backendUrl);
      return {
        exists: true,
        status: 'express',
        provider: 'express',
        backendUrl: normalized,
        supabaseHostname: null,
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
      (entry.status === 'supabase' ||
        entry.status === 'express' ||
        entry.status === 'intentional_local')
  );
}

function describeEntryTarget(entry) {
  if (!entry) return 'inconnue';
  if (entry.status === 'supabase') return `Supabase (${entry.supabaseHostname || entry.supabaseUrl})`;
  if (entry.status === 'express') return `Express (${extractHostname(entry.backendUrl) || entry.backendUrl})`;
  if (entry.status === 'intentional_local') return 'Mode Local hors-ligne';
  return entry.status || 'inconnue';
}

function areEntriesEquivalent(a, b) {
  if (!a || !b || a.status !== b.status) return false;
  if (a.status === 'supabase') {
    return a.supabaseUrl === b.supabaseUrl;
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
      supabaseUrl: null,
      supabasePublishableKey: null,
      supabaseHostname: null,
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
      backendUrl: entry.backendUrl,
      supabaseUrl: entry.supabaseUrl,
      supabasePublishableKey: entry.supabasePublishableKey,
      supabaseHostname: entry.supabaseHostname,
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
    supabaseUrl: null,
    supabasePublishableKey: null,
    supabaseHostname: null,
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
    backendUrl: null,
    supabaseUrl: null,
    supabasePublishableKey: null,
    supabaseHostname: null,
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
  if (modeInfo.isRemote && modeInfo.provider === 'supabase' && modeInfo.supabaseUrl) {
    return `${modeInfo.supabaseUrl}/functions/v1`;
  }
  if (modeInfo.isRemote && modeInfo.backendUrl) {
    return modeInfo.backendUrl;
  }
  lastConfigError =
    'Central backend is not configured. Configure central-backend-config.json.';
  throw new Error(lastConfigError);
}

/**
 * Determines whether MediFlow should run in LOCAL MODE or REMOTE CLINIC MODE
 * (supporting both Supabase Cloud provider and legacy Express CentralBackend).
 *
 * Precedence:
 *  1. Explicit environment variables (MEDIFLOW_SUPABASE_URL / MEDIFLOW_CENTRAL_BACKEND_URL)
 *  2. Explicit authorized userData override created by MediFlow migration/config workflow
 *     (requires userOverride === true && overrideAuthorizedBy === 'mediflow-dz' && overrideReason)
 *  3. Authoritative packaged configuration in process.resourcesPath/central-backend-config.json
 *     - If an unmarked userData configuration exists with a DIFFERENT target/URL, fail closed
 *       with an explicit configuration conflict error rather than silently choosing one.
 *  4. Development root central-backend-config.json (only when not packaged)
 */
function getClinicOperatingMode(appInstance = null) {
  lastConfigError = null;

  // 1. Explicit Supabase environment variables
  const envSupaUrl = process.env.MEDIFLOW_SUPABASE_URL;
  const envSupaKey =
    process.env.MEDIFLOW_SUPABASE_PUBLISHABLE_KEY || process.env.MEDIFLOW_SUPABASE_ANON_KEY;
  if (envSupaUrl && envSupaUrl.trim() && !isPlaceholderUrl(envSupaUrl)) {
    try {
      const normalized = normalizeSupabaseConfig(envSupaUrl, envSupaKey);
      return {
        mode: 'remote',
        isRemote: true,
        provider: 'supabase',
        backendUrl: `${normalized.supabaseUrl}/functions/v1`,
        supabaseUrl: normalized.supabaseUrl,
        supabasePublishableKey: normalized.supabasePublishableKey,
        supabaseHostname: extractHostname(normalized.supabaseUrl),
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

  // 2. Explicit Express central backend env variable
  const envUrl = process.env.MEDIFLOW_CENTRAL_BACKEND_URL;
  if (envUrl && envUrl.trim()) {
    try {
      const normalized = normalizeBackendUrl(envUrl);
      return {
        mode: 'remote',
        isRemote: true,
        provider: 'express',
        backendUrl: normalized,
        supabaseUrl: null,
        supabasePublishableKey: null,
        supabaseHostname: null,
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

  // Security errors & corrupted JSON files always fail closed
  for (const entry of [packagedEntry, userEntry, devEntry]) {
    if (entry.status === 'security_error' || entry.status === 'invalid') {
      const sourceLabel =
        entry.locationKind === 'user'
          ? entry.isAuthorizedOverride
            ? 'user_override'
            : 'user'
          : entry.locationKind;
      return buildErrorResult({
        provider: entry.provider || 'supabase',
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

  // 3. Packaged configuration exists (authoritative default for packaged production)
  if (packagedConfigured) {
    if (userConfigured) {
      if (userEntry.isAuthorizedOverride) {
        return buildResultFromEntry(userEntry, 'user_override', true);
      }
      if (areEntriesEquivalent(packagedEntry, userEntry)) {
        return buildResultFromEntry(packagedEntry, 'packaged', false);
      }
      return buildErrorResult({
        provider: packagedEntry.provider || userEntry.provider || 'supabase',
        configSource: 'conflict',
        isExplicitOverride: false,
        configError: `Conflit de configuration dans central-backend-config.json : la configuration empaquetée pointe vers ${describeEntryTarget(
          packagedEntry
        )}, tandis qu'une ancienne configuration utilisateur dans userData pointe vers ${describeEntryTarget(
          userEntry
        )} sans autorisation explicite de remplacement. Utilisez le workflow de configuration/migration MediFlow ou supprimez l'ancien fichier userData/central-backend-config.json.`,
      });
    }

    return buildResultFromEntry(packagedEntry, 'packaged', false);
  }

  // 4. No configured packaged resources file: check userData & development configs
  if (userConfigured) {
    if (userEntry.isAuthorizedOverride) {
      return buildResultFromEntry(userEntry, 'user_override', true);
    }

    if (devConfigured && !areEntriesEquivalent(devEntry, userEntry)) {
      return buildErrorResult({
        provider: devEntry.provider || userEntry.provider || 'supabase',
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
      provider: userEntry.provider || 'supabase',
      configSource: 'user_unverified',
      isExplicitOverride: false,
      configError: `Configuration utilisateur non autorisée détectée dans userData/central-backend-config.json (${describeEntryTarget(
        userEntry
      )}) sans marqueur de remplacement explicite MediFlow (userOverride). Reconfigurez via le workflow de migration MediFlow ou utilisez un installateur empaqueté valide.`,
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
      provider: 'supabase',
      configSource: 'missing',
      configError: "Le backend central de la clinique n'est pas configuré.",
    });
  }

  const allowLocalOverride = process.env.MEDIFLOW_ALLOW_LOCAL_MODE === '1';
  if (isPackagedApp && !allowLocalOverride) {
    return buildErrorResult({
      provider: 'supabase',
      configSource: 'missing',
      configError:
        "Configuration Supabase manquante dans l'installateur de production. Empaquetez avec MEDIFLOW_SUPABASE_URL et MEDIFLOW_SUPABASE_PUBLISHABLE_KEY (scripts/prepare-supabase-config.cjs).",
    });
  }

  return {
    mode: 'local',
    isRemote: false,
    provider: 'local',
    backendUrl: null,
    supabaseUrl: null,
    supabasePublishableKey: null,
    supabaseHostname: null,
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
    supabaseHostname:
      modeInfo.supabaseHostname || extractHostname(modeInfo.supabaseUrl) || null,
    configSource: modeInfo.configSource || (modeInfo.isRemote ? 'unknown' : 'local'),
    isExplicitOverride: Boolean(modeInfo.isExplicitOverride),
    overrideReason: modeInfo.overrideReason || null,
    configError: modeInfo.configError || null,
  };
}

function writeUserSupabaseConfig(
  appInstance,
  { supabaseUrl, supabasePublishableKey, overrideReason = 'mediflow_migration_workflow' }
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
      : 'mediflow_migration_workflow';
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
  fs.writeFileSync(targetPath, JSON.stringify(payload, null, 2), 'utf8');
  return {
    configPath: targetPath,
    userOverride: true,
    overrideAuthorizedBy: 'mediflow-dz',
    overrideReason: cleanReason,
    ...normalized,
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
  normalizeSupabaseConfig,
  writeUserSupabaseConfig,
  isAuthorizedUserOverride,
  isPlaceholderUrl,
  isPlaceholderSupabaseKey,
  isForbiddenSecretKey,
};
