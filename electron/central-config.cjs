'use strict';

const fs = require('fs');
const path = require('path');

const CONFIG_NAME = 'central-backend-config.json';

const PLACEHOLDER_HOSTNAMES = new Set([
  'your-real-backend-domain',
  'your-actual-server-domain',
  'example-clinic-domain.dz',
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

function normalizeBackendUrl(value) {
  if (!value || typeof value !== 'string') {
    throw new Error('Central backend URL is missing.');
  }

  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Central backend URL is invalid.');
  }

  if (PLACEHOLDER_HOSTNAMES.has(url.hostname.toLowerCase()) || /^\[INSERT/i.test(value.trim())) {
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
      provider: 'express',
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

  if (config?.provider === 'supabase' && isPlaceholderUrl(config?.backendUrl)) {
    return {
      exists: true,
      status: 'legacy_supabase',
      provider: 'express',
      locationKind,
      configPath,
      isAuthorizedOverride: authorizedOverride,
      overrideReason,
      configError:
        'Le fournisseur Supabase a été retiré. Configurez provider: "express" et backendUrl dans central-backend-config.json.',
    };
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
      (entry.status === 'express' || entry.status === 'intentional_local')
  );
}

function describeEntryTarget(entry) {
  if (!entry) return 'inconnue';
  if (entry.status === 'express') {
    return `Express (${entry.backendHostname || extractHostname(entry.backendUrl) || entry.backendUrl})`;
  }
  if (entry.status === 'intentional_local') return 'Mode Local hors-ligne';
  return entry.status || 'inconnue';
}

function areEntriesEquivalent(a, b) {
  if (!a || !b || a.status !== b.status) return false;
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

  return {
    mode: 'remote',
    isRemote: true,
    provider: 'express',
    backendUrl: entry.backendUrl,
    backendHostname: entry.backendHostname || extractHostname(entry.backendUrl) || null,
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
    'Central backend is not configured. Configure central-backend-config.json.';
  throw new Error(lastConfigError);
}

/**
 * Determines whether MediFlow should run in REMOTE CLINIC MODE (Express Central Backend)
 * or LOCAL MODE (offline local SQLite).
 *
 * Precedence:
 *  1. Explicit environment variable (MEDIFLOW_CENTRAL_BACKEND_URL)
 *  2. Explicit authorized userData override created by MediFlow config workflow
 *     (requires userOverride === true && overrideAuthorizedBy === 'mediflow-dz' && overrideReason)
 *  3. Authoritative packaged configuration in process.resourcesPath/central-backend-config.json
 *     - If an unmarked userData Express configuration exists with a DIFFERENT URL, fail closed
 *       with an explicit configuration conflict error rather than silently choosing one.
 *     - Legacy Supabase-only userData files are ignored when a valid packaged/dev Express config exists.
 *  4. Development root central-backend-config.json (only when not packaged)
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

  // Corrupted JSON or invalid Express URLs always fail closed
  for (const entry of [packagedEntry, userEntry, devEntry]) {
    if (entry.status === 'invalid') {
      const sourceLabel =
        entry.locationKind === 'user'
          ? entry.isAuthorizedOverride
            ? 'user_override'
            : 'user'
          : entry.locationKind;
      return buildErrorResult({
        provider: 'express',
        configSource: sourceLabel,
        isExplicitOverride: Boolean(entry.locationKind === 'user' && entry.isAuthorizedOverride),
        overrideReason: entry.overrideReason || null,
        configError: entry.configError,
      });
    }
  }

  // Packaged or development config must never be legacy Supabase-only
  if (packagedEntry.status === 'legacy_supabase') {
    return buildErrorResult({
      provider: 'express',
      configSource: 'packaged',
      configError: packagedEntry.configError,
    });
  }
  if (!isPackagedApp && devEntry.status === 'legacy_supabase') {
    return buildErrorResult({
      provider: 'express',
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
        provider: 'express',
        configSource: 'conflict',
        isExplicitOverride: false,
        configError: `Conflit de configuration dans central-backend-config.json : la configuration empaquetée pointe vers ${describeEntryTarget(
          packagedEntry
        )}, tandis qu'une ancienne configuration utilisateur dans userData pointe vers ${describeEntryTarget(
          userEntry
        )} sans autorisation explicite de remplacement. Utilisez le workflow de configuration MediFlow ou supprimez l'ancien fichier userData/central-backend-config.json.`,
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
        provider: 'express',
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
      provider: 'express',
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

  if (userEntry.status === 'legacy_supabase') {
    return buildErrorResult({
      provider: 'express',
      configSource: 'user',
      configError: userEntry.configError,
    });
  }

  if (
    process.env.USE_REMOTE_BACKEND === '1' ||
    process.env.USE_REMOTE_BACKEND === 'true'
  ) {
    return buildErrorResult({
      provider: 'express',
      configSource: 'missing',
      configError: "Le backend central Express de la clinique n'est pas configuré.",
    });
  }

  const allowLocalOverride = process.env.MEDIFLOW_ALLOW_LOCAL_MODE === '1';
  if (isPackagedApp && !allowLocalOverride) {
    return buildErrorResult({
      provider: 'express',
      configSource: 'missing',
      configError:
        "Configuration du serveur central Express manquante dans l'installateur de production. Empaquetez avec central-backend-config.json ou MEDIFLOW_CENTRAL_BACKEND_URL (scripts/prepare-central-config.cjs).",
    });
  }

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

function writeUserCentralConfig(
  appInstance,
  { backendUrl, overrideReason = 'mediflow_central_config_workflow' }
) {
  const normalizedUrl = normalizeBackendUrl(backendUrl);
  if (!appInstance || typeof appInstance.getPath !== 'function') {
    throw new Error(
      'Répertoire userData indisponible pour écrire la configuration du serveur central.'
    );
  }
  const targetDir = appInstance.getPath('userData');
  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const cleanReason =
    typeof overrideReason === 'string' && overrideReason.trim()
      ? overrideReason.trim()
      : 'mediflow_central_config_workflow';
  const targetPath = path.join(targetDir, CONFIG_NAME);
  const payload = {
    provider: 'express',
    backendUrl: normalizedUrl,
    userOverride: true,
    overrideAuthorizedBy: 'mediflow-dz',
    overrideReason: cleanReason,
    configuredAt: new Date().toISOString(),
  };
  fs.writeFileSync(targetPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return {
    configPath: targetPath,
    provider: 'express',
    backendUrl: normalizedUrl,
    backendHostname: extractHostname(normalizedUrl),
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
  normalizeBackendUrl,
  writeUserCentralConfig,
  isAuthorizedUserOverride,
  isPlaceholderUrl,
};
