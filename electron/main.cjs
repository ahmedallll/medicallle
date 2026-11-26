/**
 * TechDesk DZ — Electron Main Process
 * Secure desktop window shell, lifecycle management, and SQLite IPC router.
 */

const { app, BrowserWindow, ipcMain, shell, dialog, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Ensure Electron app instance is globally available to scanner services
global.electronApp = app;
process.electronApp = app;

// Ensure USER_DATA_DIR points to Electron's user data directory
try {
  const userDataDir = app.getPath('userData');
  process.env.USER_DATA_DIR = userDataDir;

  // Preserve & safely migrate identity file from fallback directory if needed
  const fallbackIdentityFile = path.join(process.cwd(), 'user-data', 'usb-scanner-identity.json');
  const targetIdentityFile = path.join(userDataDir, 'usb-scanner-identity.json');
  if (fs.existsSync(fallbackIdentityFile) && !fs.existsSync(targetIdentityFile)) {
    try {
      if (!fs.existsSync(userDataDir)) {
        fs.mkdirSync(userDataDir, { recursive: true });
      }
      fs.copyFileSync(fallbackIdentityFile, targetIdentityFile);
      console.log(`[Identity] Safely migrated usb-scanner-identity.json to ${targetIdentityFile}`);
    } catch (migErr) {
      console.warn('[Identity] Warning during identity file migration:', migErr);
    }
  }
} catch (e) {
  console.warn('[Electron] Could not resolve app.getPath(userData) on startup:', e);
}

const database = require('./database.cjs');
const courier = require('./courier.cjs');
const auth = require('./auth.cjs');
const backup = require('./backup.cjs');
const { autoUpdater } = require('electron-updater');
const updateConfig = require('./update-config.cjs');
const centralConfig = require('./central-config.cjs');
const { executeSetupCabinet } = require('./setupCabinetCoordinator.cjs');
const rbac = require('./rbac.cjs');
const offlineAuth = require('./offlineAuth.cjs');

let mainWindow = null;

// Auto-updater state tracking
let updateState = {
  status: 'idle',
  currentVersion: app.getVersion(),
  availableVersion: null,
  releaseDate: null,
  releaseNotes: null,
  progress: null,
  error: null,
  lastCheckedAt: null,
};

let isCheckingForUpdate = false;
let isDownloadingUpdate = false;
let isUpdateDownloaded = false;
let updaterInitialized = false;
let updateCheckTimer = null;
let updateIntervalTimer = null;

function sendUpdateEvent(channel, data) {
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    try {
      mainWindow.webContents.send(channel, data);
    } catch (err) {
      console.warn('[AutoUpdater] Failed to send update event to renderer:', err);
    }
  }
}

function setupAutoUpdater() {
  if (updaterInitialized) return;
  updaterInitialized = true;

  if (!app.isPackaged || !updateConfig.enabled) {
    console.log('[AutoUpdater] Auto-updater disabled (dev mode or disabled in update-config).');
    return;
  }

  // Prevent automatic downloading: user must explicitly consent
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    isCheckingForUpdate = true;
    updateState.status = 'checking';
    updateState.error = null;
    sendUpdateEvent('updater:status', { ...updateState });
  });

  autoUpdater.on('update-available', (info) => {
    isCheckingForUpdate = false;
    updateState.status = 'available';
    updateState.availableVersion = info.version;
    updateState.releaseDate = info.releaseDate;
    updateState.releaseNotes =
      typeof info.releaseNotes === 'string'
        ? info.releaseNotes
        : Array.isArray(info.releaseNotes)
        ? info.releaseNotes.map((n) => (typeof n === 'string' ? n : n?.note || '')).join('\n')
        : null;
    updateState.error = null;
    updateState.lastCheckedAt = new Date().toISOString();
    sendUpdateEvent('updater:status', { ...updateState });
  });

  autoUpdater.on('update-not-available', (info) => {
    isCheckingForUpdate = false;
    updateState.status = 'not-available';
    updateState.availableVersion = null;
    updateState.error = null;
    updateState.lastCheckedAt = new Date().toISOString();
    sendUpdateEvent('updater:status', { ...updateState });
  });

  autoUpdater.on('error', (err) => {
    isCheckingForUpdate = false;
    isDownloadingUpdate = false;
    const ar = isArabicClinicMode();
    const errorMsg = err?.message || (ar ? 'خطأ أثناء التحقق من التحديثات.' : 'Erreur lors de la vérification de mise à jour.');
    console.warn('[AutoUpdater] Error encountered:', errorMsg);
    updateState.status = 'error';
    updateState.error = errorMsg;
    sendUpdateEvent('updater:status', { ...updateState });
  });

  autoUpdater.on('download-progress', (progressObj) => {
    isDownloadingUpdate = true;
    const progressData = {
      percent: Math.round(progressObj.percent || 0),
      bytesPerSecond: progressObj.bytesPerSecond || 0,
      transferred: progressObj.transferred || 0,
      total: progressObj.total || 0,
    };
    updateState.status = 'downloading';
    updateState.progress = progressData;
    sendUpdateEvent('updater:progress', progressData);
  });

  autoUpdater.on('update-downloaded', (info) => {
    isDownloadingUpdate = false;
    isUpdateDownloaded = true;
    updateState.status = 'downloaded';
    updateState.availableVersion = info.version;
    updateState.releaseDate = info.releaseDate;
    sendUpdateEvent('updater:status', { ...updateState });
  });
}

function isArabicClinicMode() {
  return typeof database.getClinicLanguage === 'function' && database.getClinicLanguage() === 'ar';
}

async function checkForUpdatesSafely(isManual = false) {
  if (!app.isPackaged || !updateConfig.enabled) {
    if (isManual) {
      const ar = isArabicClinicMode();
      return {
        success: true,
        status: 'dev-mode',
        message: ar ? 'التحديثات التلقائية معطلة في وضع التطوير.' : 'Mises à jour automatiques désactivées en mode développement.',
        currentVersion: app.getVersion(),
      };
    }
    return { success: false, reason: 'dev-mode' };
  }

  // Prevent duplicate concurrent actions
  if (isCheckingForUpdate) {
    return { success: true, status: 'checking', inProgress: true };
  }
  if (isDownloadingUpdate) {
    return { success: true, status: 'downloading', inProgress: true };
  }
  if (isUpdateDownloaded) {
    return { success: true, status: 'downloaded', version: updateState.availableVersion };
  }

  try {
    isCheckingForUpdate = true;
    autoUpdater.checkForUpdates();
    return { success: true, status: 'checking' };
  } catch (err) {
    isCheckingForUpdate = false;
    console.warn('[AutoUpdater] Exception during checkForUpdates:', err);
    return { success: false, error: err?.message || String(err) };
  }
}

const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

function getDatabasePath() {
  const paths = database.getDatabasePaths(app);
  if (!paths.isDev) {
    const migRes = database.handleFirstRunMigration(paths);
    if (migRes && !migRes.success) {
      throw new Error(`Échec critique de migration de la base de données: ${migRes.error || 'Erreur inconnue'}`);
    }
  } else {
    if (!fs.existsSync(paths.devDir)) {
      fs.mkdirSync(paths.devDir, { recursive: true });
    }
  }
  return paths.activePath;
}

function getApplicationIconPath() {
  const candidatePaths = [
    path.join(__dirname, '../public/logoo.ico'),
    path.join(app.getAppPath(), 'public/logoo.ico'),
    path.join(process.resourcesPath, 'public/logoo.ico'),
    path.join(process.resourcesPath, 'logoo.ico'),
    path.join(process.cwd(), 'public/logoo.ico'),
  ];

  for (const candidatePath of candidatePaths) {
    if (fs.existsSync(candidatePath)) {
      return candidatePath;
    }
  }

  return path.join(__dirname, '../public/logoo.ico');
}

function createWindow() {
  const iconPath = getApplicationIconPath();

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 868,
    minWidth: 1024,
    minHeight: 700,
    title: isArabicClinicMode() ? 'MediFlow DZ — الإدارة الطبية ببساطة.' : 'MediFlow DZ — La gestion médicale, simplement.',
    icon: iconPath,
    backgroundColor: '#0f172a',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Restrict navigation to local app; open external links safely in default browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http:') || url.startsWith('https:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isAppLocal =
      url.startsWith('http://localhost') ||
      url.startsWith('http://127.0.0.1') ||
      url.startsWith('file://');

    if (!isAppLocal) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:3000';

  if (isDev && !process.env.ELECTRON_PROD_TEST) {
    mainWindow.loadURL(devServerUrl).catch((err) => {
      console.warn('Could not load dev server, attempting dist fallback:', err.message);
      const distIndex = path.join(__dirname, '../dist/index.html');
      if (fs.existsSync(distIndex)) {
        mainWindow.loadFile(distIndex);
      }
    });
  } else {
    const distIndex = path.join(__dirname, '../dist/index.html');
    mainWindow.loadFile(distIndex);
  }

  mainWindow.webContents.once('did-finish-load', () => {
    setupAutoUpdater();
    if (app.isPackaged && updateConfig.enabled) {
      if (updateCheckTimer) clearTimeout(updateCheckTimer);
      updateCheckTimer = setTimeout(() => {
        checkForUpdatesSafely(false);
      }, updateConfig.initialCheckDelayMs);

      if (!updateIntervalTimer) {
        updateIntervalTimer = setInterval(() => {
          checkForUpdatesSafely(false);
        }, updateConfig.checkIntervalMs);
      }
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Register IPC handlers
function registerIpcHandlers() {
  // Auto-updater handlers
  ipcMain.handle('updater:check', async () => {
    return checkForUpdatesSafely(true);
  });

  ipcMain.handle('updater:download', async () => {
    const ar = isArabicClinicMode();
    if (!app.isPackaged || !updateConfig.enabled) {
      return { success: false, error: ar ? 'التنزيل غير متاح في وضع التطوير.' : 'Téléchargement indisponible en mode développement.' };
    }
    if (isUpdateDownloaded) {
      return { success: true, alreadyDownloaded: true };
    }
    if (isDownloadingUpdate) {
      return { success: true, alreadyDownloading: true };
    }
    try {
      isDownloadingUpdate = true;
      updateState.status = 'downloading';
      sendUpdateEvent('updater:status', { ...updateState });
      autoUpdater.downloadUpdate();
      return { success: true };
    } catch (err) {
      isDownloadingUpdate = false;
      console.warn('[AutoUpdater] Failed to start download:', err);
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('updater:install', async () => {
    const ar = isArabicClinicMode();
    if (!isUpdateDownloaded) {
      return { success: false, error: ar ? 'لا يوجد أي تحديث محمّل جاهز للتثبيت.' : 'Aucune mise à jour téléchargée prête à installer.' };
    }
    try {
      console.log('[AutoUpdater] Quitting and installing update...');
      autoUpdater.quitAndInstall(false, true);
      return { success: true };
    } catch (err) {
      console.warn('[AutoUpdater] Failed to quit and install:', err);
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('updater:get-state', () => {
    return {
      success: true,
      state: {
        ...updateState,
        currentVersion: app.getVersion(),
        isPackaged: app.isPackaged,
        updaterEnabled: Boolean(updateConfig.enabled),
      },
    };
  });

  ipcMain.handle('courier:save-credentials', (_event, { provider, credentials }) => {
    if (!['yalidine', 'zr_express'].includes(provider)) {
      return { success: false, error: isArabicClinicMode() ? 'شركة توصيل غير مدعومة.' : 'Transporteur non supporté.' };
    }
    return courier.saveEncryptedCredentials(app, provider, credentials);
  });
  ipcMain.handle('courier:get-credential-status', (_event, provider) => {
    return courier.getCredentialStatus(app, provider);
  });
  ipcMain.handle('courier:remove-credentials', (_event, provider) => {
    if (!['yalidine', 'zr_express'].includes(provider)) {
      return { success: false, error: isArabicClinicMode() ? 'شركة توصيل غير مدعومة.' : 'Transporteur non supporté.' };
    }
    return courier.removeCredentials(app, provider);
  });
  ipcMain.handle('courier:test-connection', async (_event, { provider }) => {
    const ar = isArabicClinicMode();
    if (provider === 'yalidine') {
      const creds = courier.getDecryptedCredentials(app, 'yalidine');
      if (!creds || !creds.apiId || !creds.apiToken) {
        return { success: false, error: ar ? 'بيانات اعتماد ياليدين غير مضبوطة في التخزين الآمن.' : 'Identifiants Yalidine non configurés dans le stockage sécurisé.' };
      }
      return courier.testYalidineConnection(creds.apiId, creds.apiToken);
    } else if (provider === 'zr_express') {
      const creds = courier.getDecryptedCredentials(app, 'zr_express');
      if (!creds || !creds.tenantId || !creds.apiKey) {
        return { success: false, error: ar ? 'بيانات اعتماد ZR Express غير مضبوطة في التخزين الآمن.' : 'Identifiants ZR Express non configurés dans le stockage sécurisé.' };
      }
      return courier.testZRExpressConnection(creds.tenantId, creds.apiKey);
    }
    return { success: false, error: ar ? 'شركة توصيل غير معروفة.' : 'Transporteur inconnu.' };
  });
  ipcMain.handle('courier:sync-tracking', async (_event, { provider, trackingNumber }) => {
    const ar = isArabicClinicMode();
    if (provider === 'yalidine') {
      const creds = courier.getDecryptedCredentials(app, 'yalidine');
      if (!creds || !creds.apiId || !creds.apiToken) {
        return { success: false, error: ar ? 'بيانات اعتماد ياليدين غير مضبوطة في التخزين الآمن.' : 'Identifiants Yalidine non configurés dans le stockage sécurisé.' };
      }
      return courier.fetchYalidineTracking(creds.apiId, creds.apiToken, trackingNumber);
    } else if (provider === 'zr_express') {
      const creds = courier.getDecryptedCredentials(app, 'zr_express');
      if (!creds || !creds.tenantId || !creds.apiKey) {
        return { success: false, error: ar ? 'بيانات اعتماد ZR Express غير مضبوطة في التخزين الآمن.' : 'Identifiants ZR Express non configurés dans le stockage sécurisé.' };
      }
      return courier.fetchZRExpressTracking(creds.tenantId, creds.apiKey, trackingNumber);
    }
    return { success: false, error: ar ? 'شركة توصيل غير معروفة.' : 'Transporteur inconnu.' };
  });
  ipcMain.handle('courier:create-shipment', async (_event, { provider, payload }) => {
    const ar = isArabicClinicMode();
    if (provider === 'yalidine') {
      const creds = courier.getDecryptedCredentials(app, 'yalidine');
      if (!creds || !creds.apiId || !creds.apiToken) {
        return { success: false, error: ar ? 'بيانات اعتماد ياليدين غير مضبوطة في التخزين الآمن.' : 'Identifiants Yalidine non configurés dans le stockage sécurisé.' };
      }
      return courier.createYalidineShipment(creds.apiId, creds.apiToken, payload);
    } else if (provider === 'zr_express') {
      const creds = courier.getDecryptedCredentials(app, 'zr_express');
      if (!creds || !creds.tenantId || !creds.apiKey) {
        return { success: false, error: ar ? 'بيانات اعتماد ZR Express غير مضبوطة في التخزين الآمن.' : 'Identifiants ZR Express non configurés dans le stockage sécurisé.' };
      }
      return courier.createZRExpressShipment(creds.tenantId, creds.apiKey, payload);
    }
    return { success: false, error: ar ? 'إنشاء الشحنة غير مدعوم لشركة التوصيل هذه.' : 'Création d’expédition non supportée pour ce transporteur.' };
  });
  ipcMain.handle('courier:fetch-centers', async (_event, { wilayaId }) => {
    const ar = isArabicClinicMode();
    const creds = courier.getDecryptedCredentials(app, 'yalidine');
    if (!creds || !creds.apiId || !creds.apiToken) {
      return { success: false, error: ar ? 'بيانات اعتماد ياليدين غير مضبوطة في التخزين الآمن.' : 'Identifiants Yalidine non configurés dans le stockage sécurisé.' };
    }
    return courier.fetchYalidineCenters(creds.apiId, creds.apiToken, wilayaId);
  });
  ipcMain.handle(
    'courier:fetch-zr-territories',
    async (_event, options = {}) => {
      const ar = isArabicClinicMode();
      const creds = courier.getDecryptedCredentials(app, 'zr_express');
      if (!creds || !creds.tenantId || !creds.apiKey) {
        return { success: false, error: ar ? 'بيانات اعتماد ZR Express غير مضبوطة في التخزين الآمن.' : 'Identifiants ZR Express non configurés dans le stockage sécurisé.' };
      }
      return courier.fetchZRExpressTerritories(creds.tenantId, creds.apiKey, options);
    }
  );
  ipcMain.handle('courier:fetch-zr-hubs', async () => {
    const ar = isArabicClinicMode();
    const creds = courier.getDecryptedCredentials(app, 'zr_express');
    if (!creds || !creds.tenantId || !creds.apiKey) {
      return { success: false, error: ar ? 'بيانات اعتماد ZR Express غير مضبوطة في التخزين الآمن.' : 'Identifiants ZR Express non configurés dans le stockage sécurisé.' };
    }
    return courier.fetchZRExpressHubs(creds.tenantId, creds.apiKey);
  });

  // Centralized Clinic Backend & Synchronization Engine
  const { ClinicSyncClient } = require('./clinicSyncClient.cjs');
  const deviceReset = require('./deviceReset.cjs');

  let activeClientSessionToken = null;
  let activeOfflineSession = null;
  let activeSessionActor = null;
  let appSyncClient = null;
  let lastConfiguredBackendUrl = undefined;
  let lastConfiguredProvider = undefined;
  let remotePollTimer = null;
  let lastKnownSyncedVersion = null;
  let syncRuntimeState = {
    status: 'online',
    online: true,
    isSyncing: false,
    pendingCount: 0,
    rejectedCount: 0,
    hasForeignPending: false,
    rejectedItems: [],
    lastSyncAt: null,
    lastError: null,
    isRevoked: false,
    reauthRequired: false,
    authMode: 'online',
    isOfflineSession: false,
    offlineExpiresAt: null,
    reauthRequiredForSync: false,
  };

  function isRemoteToken(token) {
    if (!token) return false;
    const s = String(token);
    return s.startsWith('sess_cen_') || s.split('.').length === 3;
  }

  function isOfflineAuthenticated() {
    return Boolean(
      !activeClientSessionToken &&
        activeOfflineSession &&
        activeOfflineSession.isOfflineSession === true &&
        activeOfflineSession.offlineSessionId &&
        !isRemoteToken(activeOfflineSession.offlineSessionId) &&
        activeSessionActor &&
        activeSessionActor.id
    );
  }

  function hasAuthorizedSession() {
    return Boolean((activeClientSessionToken || isOfflineAuthenticated()) && activeSessionActor);
  }

  function getOperatingModeInfo() {
    return centralConfig.getClinicOperatingMode(app);
  }

  function resolveCurrentAuthMode() {
    const modeInfo = getOperatingModeInfo();
    if (!modeInfo.isRemote) return 'local';
    if (isOfflineAuthenticated()) return 'offline';
    if (activeClientSessionToken) return 'online';
    return syncRuntimeState.online === false ? 'offline' : 'online';
  }

  function isConnectivityFailureForOfflineFallback(err, client = null) {
    if (!err) return false;
    if (client && typeof client.isConnectivityError === 'function' && client.isConnectivityError(err)) {
      return true;
    }
    const status = Number(err.statusCode || err.status || 0);
    if (status === 502 || status === 503 || status === 504) return true;
    if (status >= 400 && status < 500) return false;
    const name = String(err.name || '');
    const code = String(err.code || err.cause?.code || '');
    const msg = String(err.message || err || '');
    if (name === 'AbortError' || name === 'TimeoutError' || name === 'TypeError') return true;
    if (/ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/i.test(code)) {
      return true;
    }
    if (/Erreur serveur Supabase \(50[234]\)/i.test(msg)) return true;
    return /fetch failed|network|failed to fetch|timed out|timeout|socket|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN/i.test(msg);
  }

  function resolveClinicIdForOffline(explicitClinicId = null) {
    if (explicitClinicId) return String(explicitClinicId).trim();
    if (activeOfflineSession?.clinicId) return String(activeOfflineSession.clinicId).trim();
    if (activeSessionActor?.clinicId) return String(activeSessionActor.clinicId).trim();
    try {
      const stored = readStoredLicenseConfig();
      const hydrated = database.getHydratedLocalClinic?.(stored?.licenseKey || null, null);
      if (hydrated?.id) return String(hydrated.id).trim();
    } catch {}
    return null;
  }

  function reconcileOfflineCredentialsSafe(dbData = null, explicitClinicId = null) {
    try {
      const users =
        Array.isArray(dbData?.users)
          ? dbData.users
          : (() => {
              const res = database.getDatabase?.();
              return Array.isArray(res?.data?.users) ? res.data.users : null;
            })();
      const clinicId = resolveClinicIdForOffline(explicitClinicId);
      if (!clinicId || !Array.isArray(users)) return;
      offlineAuth.reconcileOfflineCredentialsFromUsers({
        clinicId,
        deviceId: getOrCreateDeviceId(),
        users,
        database,
        safeStorage,
      });
    } catch {}
  }

  function formatCentralServerError(err, fallbackMsg) {
    const ar = isArabicClinicMode();
    const rawMsg = err?.message || String(err || fallbackMsg || (ar ? 'خطأ في الشبكة' : 'Erreur réseau'));
    return ar
      ? `تعذر الاتصال بالخادم المركزي للعيادة: ${rawMsg}`
      : `Serveur central de la clinique indisponible : ${rawMsg}`;
  }

  function buildActorFromMeta(meta = {}) {
    const u = meta?.user || meta?.session || null;
    const clinic = meta?.clinic || null;
    if (!u && !activeSessionActor) return null;
    const base = activeSessionActor || {};
    const role = rbac.normalizeUserRole(u?.role || base.role || 'SECRETARY');
    const customPermissions =
      u?.customPermissions !== undefined ? u.customPermissions : base.customPermissions ?? null;
    const permissions = rbac.resolvePermissions(role, u?.permissions ?? customPermissions);
    return {
      id: u?.id || u?.userId || base.id || null,
      userId: u?.userId || u?.id || base.userId || null,
      username: u?.username || base.username || null,
      displayName: u?.displayName || base.displayName || null,
      role,
      customPermissions,
      permissions,
      clinicId: clinic?.id || u?.clinicId || base.clinicId || null,
      licenseKey: clinic?.licenseKey || meta?.licenseKey || base.licenseKey || null,
      isLocked: u?.isLocked !== undefined ? Boolean(u.isLocked) : Boolean(base.isLocked),
    };
  }

  function refreshActiveActorFromLocalDb() {
    try {
      const dbRes = database.getDatabase();
      if (!dbRes?.success || !Array.isArray(dbRes.data?.users)) return;
      reconcileOfflineCredentialsSafe(dbRes.data, activeSessionActor?.clinicId);
      if (!activeSessionActor?.id) return;
      const match = dbRes.data.users.find((u) => u && u.id === activeSessionActor.id);
      if (!match) {
        offlineAuth.invalidateOfflineCredential({
          clinicId: resolveClinicIdForOffline(),
          memberId: activeSessionActor.id,
          database,
        });
        clearAuthenticatedSession({
          isRevoked: true,
          reauthRequired: true,
          error: isArabicClinicMode()
            ? 'تم حذف حسابك من قِبل مدير العيادة.'
            : 'Votre compte a été supprimé par l’administrateur.',
        });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('clinic:remote-sync-update', {
            type: 'device_revoked',
            error: syncRuntimeState.lastError,
          });
        }
        return;
      }
      if (match.isActive === false) {
        clearAuthenticatedSession({
          isRevoked: true,
          reauthRequired: true,
          error: isArabicClinicMode()
            ? 'تم تعطيل حسابك من قِبل مدير العيادة.'
            : 'Votre compte a été désactivé par l’administrateur.',
        });
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('clinic:remote-sync-update', {
            type: 'device_revoked',
            error: syncRuntimeState.lastError,
          });
        }
        return;
      }
      activeSessionActor = buildActorFromMeta({ user: match });
    } catch {}
  }

  function buildSyncStatusSnapshot(overrides = {}) {
    const modeInfo = getOperatingModeInfo();
    const safeDiag = centralConfig.getSafeConfigDiagnostics(app);
    const summary =
      typeof database.getPendingSyncSummary === 'function'
        ? database.getPendingSyncSummary(activeSessionActor?.clinicId, activeSessionActor?.id)
        : (() => {
            const queue =
              typeof database.getPendingSyncQueue === 'function' ? database.getPendingSyncQueue() : [];
            return {
              pendingCount: queue.length,
              rejectedCount: 0,
              hasForeignPending: false,
              pendingItems: queue,
              rejectedItems: [],
            };
          })();

    const offlineSessionActive =
      overrides.isOfflineSession !== undefined
        ? Boolean(overrides.isOfflineSession)
        : isOfflineAuthenticated();
    const authMode = overrides.authMode || resolveCurrentAuthMode();
    const offlineExpiresAt =
      overrides.offlineExpiresAt !== undefined
        ? overrides.offlineExpiresAt
        : activeOfflineSession?.offlineExpiresAt || null;

    const online = overrides.online !== undefined ? Boolean(overrides.online) : syncRuntimeState.online;
    const isSyncing =
      overrides.isSyncing !== undefined ? Boolean(overrides.isSyncing) : syncRuntimeState.isSyncing;
    const isRevoked =
      overrides.isRevoked !== undefined ? Boolean(overrides.isRevoked) : syncRuntimeState.isRevoked;
    const reauthRequired =
      overrides.reauthRequired !== undefined
        ? Boolean(overrides.reauthRequired)
        : syncRuntimeState.reauthRequired;
    const reauthRequiredForSync =
      overrides.reauthRequiredForSync !== undefined
        ? Boolean(overrides.reauthRequiredForSync)
        : Boolean(offlineSessionActive && reauthRequired);

    let status = overrides.status;
    if (!status) {
      if (!modeInfo.isRemote) status = 'local';
      else if (isRevoked) status = 'revoked';
      else if (reauthRequired) status = 'reauth_required';
      else if (isSyncing) status = 'syncing';
      else if (!online) status = 'offline';
      else if (summary.hasForeignPending) status = 'cross_employee_pending';
      else if (summary.rejectedCount > 0) status = 'partial_rejection';
      else if (summary.pendingCount > 0) status = 'pending';
      else status = 'online';
    }

    syncRuntimeState = {
      status,
      online,
      isSyncing,
      pendingCount: summary.pendingCount,
      rejectedCount: summary.rejectedCount,
      hasForeignPending: summary.hasForeignPending,
      rejectedItems: summary.rejectedItems.map((q) => ({
        id: q.id,
        action: q.action,
        tableName: q.tableName,
        recordId: q.recordId,
        reason: q.rejectedReason || q.lastError || null,
        createdAt: q.createdAt,
      })),
      lastSyncAt: overrides.lastSyncAt !== undefined ? overrides.lastSyncAt : syncRuntimeState.lastSyncAt,
      lastError: overrides.lastError !== undefined ? overrides.lastError : syncRuntimeState.lastError,
      isRevoked,
      reauthRequired,
      authMode,
      isOfflineSession: offlineSessionActive,
      offlineExpiresAt,
      reauthRequiredForSync,
      offlineStorageAvailable: offlineAuth.isSafeStorageAvailable(safeStorage),
    };

    return {
      success: true,
      mode: modeInfo.mode,
      provider: safeDiag.provider || (modeInfo.isRemote ? 'express' : 'local'),
      isRemote: modeInfo.isRemote,
      backendUrl: modeInfo.backendUrl || null,
      supabaseUrl: modeInfo.supabaseUrl || null,
      backendHostname: safeDiag.backendHostname || null,
      configSource: safeDiag.configSource || null,
      isExplicitOverride: Boolean(safeDiag.isExplicitOverride),
      overrideReason: safeDiag.overrideReason || null,
      configError: safeDiag.configError || null,
      ...syncRuntimeState,
      items: summary.pendingItems.map((q) => ({
        id: q.id,
        action: q.action,
        tableName: q.tableName,
        recordId: q.recordId,
        attempts: q.attempts,
        lastError: q.lastError,
        createdAt: q.createdAt,
        status: q.status || 'pending',
        actorMemberId: q.actorMemberId || null,
        clinicId: q.clinicId || null,
      })),
    };
  }

  function emitSyncStatus(overrides = {}) {
    const snap = buildSyncStatusSnapshot(overrides);
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.send('clinic:sync-status-updated', snap);
      } catch {}
    }
    return snap;
  }

  function setAuthenticatedSession(token, meta = {}) {
    activeOfflineSession = null;
    activeClientSessionToken = token || null;
    activeSessionActor = buildActorFromMeta(meta);
    if (token) {
      syncRuntimeState.isRevoked = false;
      syncRuntimeState.reauthRequired = false;
      syncRuntimeState.reauthRequiredForSync = false;
      syncRuntimeState.online = true;
      syncRuntimeState.authMode = 'online';
      syncRuntimeState.isOfflineSession = false;
      syncRuntimeState.offlineExpiresAt = null;
      syncRuntimeState.lastError = null;
      startRemotePollingIfNeeded();
    }
    emitSyncStatus();
  }

  function setOfflineAuthenticatedSession(offlineRes) {
    activeClientSessionToken = null;
    stopRemotePolling();
    try {
      if (appSyncClient && typeof appSyncClient.stopRealtimeSync === 'function') {
        appSyncClient.stopRealtimeSync().catch(() => {});
      }
      if (appSyncClient) {
        appSyncClient.currentSession = null;
      }
    } catch {}

    activeOfflineSession = {
      offlineSessionId: offlineRes.offlineSessionId,
      isOfflineSession: true,
      authMode: 'offline',
      offlineExpiresAt: offlineRes.offlineExpiresAt,
      lastOnlineAuthAt: offlineRes.lastOnlineAuthAt || null,
      clinicId: offlineRes.clinic?.id || offlineRes.session?.clinicId || null,
      memberId: offlineRes.user?.id || offlineRes.session?.userId || null,
    };

    activeSessionActor = buildActorFromMeta({
      user: { ...(offlineRes.user || offlineRes.session), isLocked: false },
      clinic: offlineRes.clinic,
      licenseKey: offlineRes.clinic?.licenseKey || null,
    });

    emitSyncStatus({
      online: false,
      status: 'offline',
      authMode: 'offline',
      isOfflineSession: true,
      offlineExpiresAt: offlineRes.offlineExpiresAt,
      reauthRequired: false,
      reauthRequiredForSync: false,
      isRevoked: false,
      lastError: null,
    });
  }

  function clearAuthenticatedSession({ isRevoked = false, reauthRequired = false, error = null } = {}) {
    activeClientSessionToken = null;
    activeOfflineSession = null;
    activeSessionActor = null;
    stopRemotePolling();
    try {
      if (appSyncClient && typeof appSyncClient.stopRealtimeSync === 'function') {
        appSyncClient.stopRealtimeSync().catch(() => {});
      }
    } catch {}
    emitSyncStatus({
      isRevoked,
      reauthRequired,
      reauthRequiredForSync: false,
      isOfflineSession: false,
      offlineExpiresAt: null,
      isSyncing: false,
      lastError: error || null,
    });
  }

  async function verifyRemoteLicenseForSync() {
    const stored = readStoredLicenseConfig();
    if (!stored || stored.licenseCleared === true || !stored.licenseKey) {
      return { valid: false, error: 'Aucune licence active enregistrée.' };
    }
    const client = getAppSyncClient();
    const res = await client.verifyLicense(stored.licenseKey, stored.lastVerifiedAt);
    if (res && res.valid && res.licenseData) {
      saveLicenseConfig({
        ...stored,
        ...res.licenseData,
      });
    }
    return res;
  }

  async function runReconnectAndSync() {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return emitSyncStatus({ online: true, status: 'local', authMode: 'local', isSyncing: false });
    }
    if (isOfflineAuthenticated()) {
      // Explicit offline session NEVER auto-flushes queued changes without online re-authentication.
      try {
        const client = getAppSyncClient();
        const health = client ? await client.checkHealth() : null;
        if (health && (health.status === 'ok' || health.success)) {
          const msg = isArabicClinicMode()
            ? 'تم استعادة الاتصال بالإنترنت: يلزم إعادة تسجيل الدخول للمزامنة.'
            : 'Reconnexion requise pour synchroniser';
          const snap = emitSyncStatus({
            online: true,
            isSyncing: false,
            authMode: 'offline',
            isOfflineSession: true,
            reauthRequired: true,
            reauthRequiredForSync: true,
            status: 'reauth_required',
            lastError: msg,
          });
          return { ...snap, success: false, error: msg };
        }
      } catch {}
      const offlineSnap = emitSyncStatus({
        online: false,
        isSyncing: false,
        authMode: 'offline',
        isOfflineSession: true,
        reauthRequired: false,
        reauthRequiredForSync: false,
        status: 'offline',
        lastError: null,
      });
      return { ...offlineSnap, success: false };
    }
    if (!activeClientSessionToken) {
      return emitSyncStatus({
        online: true,
        isSyncing: false,
        reauthRequired: true,
        status: 'reauth_required',
        lastError: 'Session requise pour synchroniser.',
      });
    }

    emitSyncStatus({ isSyncing: true, status: 'syncing' });
    try {
      const client = getAppSyncClient();
      let res;
      if (typeof client.reconnectAndSync === 'function') {
        res = await client.reconnectAndSync(activeClientSessionToken, {
          verifyLicenseFn: verifyRemoteLicenseForSync,
        });
      } else {
        const health = await client.checkHealth();
        if (!health || (health.status !== 'ok' && !health.success)) {
          res = { success: false, online: false, status: 'offline', error: 'Serveur inaccessible.' };
        } else {
          res = await client.syncDown(activeClientSessionToken);
        }
      }

      if (res && (res.isRevoked || res.authExpired)) {
        const revMsg = res.error || (isArabicClinicMode() ? 'تم إلغاء صلاحية الجلسة أو الجهاز.' : 'Session expirée ou poste révoqué.');
        clearAuthenticatedSession({
          isRevoked: Boolean(res.isRevoked),
          reauthRequired: true,
          error: revMsg,
        });
        if (res.isRevoked && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('clinic:remote-sync-update', {
            type: 'device_revoked',
            error: revMsg,
          });
        }
        return { ...syncRuntimeState, success: false, isRevoked: Boolean(res.isRevoked), authExpired: true, error: revMsg };
      }

      if (res && res.online === false) {
        const snap = emitSyncStatus({
          online: false,
          isSyncing: false,
          status: 'offline',
          lastError: res.error || null,
        });
        return { ...res, ...snap, success: false };
      }

      refreshActiveActorFromLocalDb();
      if (Number.isInteger(res?.version)) {
        const versionChanged = res.version !== lastKnownSyncedVersion;
        lastKnownSyncedVersion = res.version;
        if ((versionChanged || (res.flushedCount || 0) > 0) && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('clinic:remote-sync-update', {
            type: 'clinic_data',
            version: res.version,
          });
        }
      }

      const snap = emitSyncStatus({
        online: true,
        isSyncing: false,
        isRevoked: false,
        reauthRequired: false,
        lastSyncAt: new Date().toISOString(),
        lastError: res?.error || null,
      });
      return { ...res, ...snap, success: Boolean(res?.success) };
    } catch (err) {
      const isConn =
        typeof appSyncClient?.isConnectivityError === 'function'
          ? appSyncClient.isConnectivityError(err)
          : /network|fetch failed|ECONN|ETIMEDOUT|ENOTFOUND/i.test(String(err?.message || ''));
      const snap = emitSyncStatus({
        online: !isConn,
        isSyncing: false,
        status: isConn ? 'offline' : undefined,
        lastError: err?.message || formatCentralServerError(err),
      });
      return { ...snap, success: false, isNetworkError: isConn, error: err?.message || formatCentralServerError(err) };
    }
  }

  function stopRemotePolling() {
    if (remotePollTimer) {
      clearInterval(remotePollTimer);
      remotePollTimer = null;
    }
    lastKnownSyncedVersion = null;
  }

  function startRemotePollingIfNeeded() {
    const modeInfo = getOperatingModeInfo();
    if (!modeInfo.isRemote || !activeClientSessionToken) {
      stopRemotePolling();
      return;
    }
    if (remotePollTimer) return;
    remotePollTimer = setInterval(async () => {
      try {
        const currentMode = getOperatingModeInfo();
        if (!currentMode.isRemote || !activeClientSessionToken) {
          stopRemotePolling();
          return;
        }
        const client = getAppSyncClient();
        if (!client) return;

        const pendingSummary =
          typeof database.getPendingSyncSummary === 'function'
            ? database.getPendingSyncSummary(activeSessionActor?.clinicId, activeSessionActor?.id)
            : { pendingCount: 0 };

        if (!syncRuntimeState.online || pendingSummary.pendingCount > 0) {
          await runReconnectAndSync();
          return;
        }

        const res = await client.syncDown(activeClientSessionToken);
        if (res?.isRevoked || res?.authExpired) {
          const revMsg = res?.error || 'Session expirée ou poste révoqué.';
          clearAuthenticatedSession({
            isRevoked: Boolean(res?.isRevoked),
            reauthRequired: true,
            error: revMsg,
          });
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('clinic:remote-sync-update', {
              type: 'device_revoked',
              error: revMsg,
            });
          }
          return;
        }
        refreshActiveActorFromLocalDb();
        if (res?.success) {
          emitSyncStatus({ online: true, isSyncing: false, lastSyncAt: new Date().toISOString(), lastError: null });
        }
        if (res?.success && Number.isInteger(res.version) && res.version !== lastKnownSyncedVersion) {
          lastKnownSyncedVersion = res.version;
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('clinic:remote-sync-update', {
              type: 'clinic_data',
              version: res.version,
            });
          }
        }
      } catch (err) {
        const isConn =
          typeof appSyncClient?.isConnectivityError === 'function'
            ? appSyncClient.isConnectivityError(err)
            : /network|fetch failed|ECONN|ETIMEDOUT|ENOTFOUND/i.test(String(err?.message || ''));
        if (isConn) {
          emitSyncStatus({ online: false, isSyncing: false, status: 'offline', lastError: err?.message || null });
        }
      }
    }, 20000);
    if (typeof remotePollTimer.unref === 'function') {
      remotePollTimer.unref();
    }
  }

  function getAppSyncClient() {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      throw new Error(modeInfo.configError);
    }

    // Strict Dual-Mode Separation: Local Mode never uses remote clients
    if (!modeInfo.isRemote) {
      stopRemotePolling();
      appSyncClient = null;
      lastConfiguredBackendUrl = null;
      lastConfiguredProvider = 'local';
      return null;
    }

    const desiredProvider = modeInfo.provider || 'express';
    const desiredUrl = desiredProvider === 'supabase' ? modeInfo.supabaseUrl : modeInfo.backendUrl;
    if (
      !appSyncClient ||
      lastConfiguredBackendUrl !== desiredUrl ||
      lastConfiguredProvider !== desiredProvider
    ) {
      const devId = getOrCreateDeviceId();
      if (desiredProvider === 'supabase') {
        const { SupabaseSyncClient } = require('./supabaseSyncClient.cjs');
        appSyncClient = new SupabaseSyncClient({
          supabaseUrl: modeInfo.supabaseUrl,
          supabasePublishableKey: modeInfo.supabasePublishableKey,
          localDatabase: database,
          appInstance: app,
          deviceId: devId,
          onRemoteChange: (evt) => {
            if (evt?.type === 'device_revoked') {
              const revMsg = evt?.error || (isArabicClinicMode()
                ? 'تم إلغاء صلاحية هذا الجهاز من قِبل مدير العيادة.'
                : "Cet appareil a été révoqué par l'administrateur de la clinique.");
              clearAuthenticatedSession({
                isRevoked: true,
                reauthRequired: true,
                error: revMsg,
              });
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('clinic:remote-sync-update', {
                  type: 'device_revoked',
                  deviceId: evt?.deviceId,
                  error: revMsg,
                });
              }
            } else if (evt?.type === 'clinic_data' && mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('clinic:remote-sync-update', evt);
            }
          },
        });
      } else {
        appSyncClient = new ClinicSyncClient({
          backendUrl: desiredUrl,
          inProcessBackend: null,
          localDatabase: database,
          appInstance: app,
          deviceId: devId,
        });
      }
      lastConfiguredBackendUrl = desiredUrl;
      lastConfiguredProvider = desiredProvider;
    } else if (appSyncClient) {
      appSyncClient.deviceId = getOrCreateDeviceId();
    }
    return appSyncClient;
  }

  ipcMain.handle('clinic:get-connection-status', async () => {
    const modeInfo = getOperatingModeInfo();
    const safeDiag = centralConfig.getSafeConfigDiagnostics(app);
    if (modeInfo.configError) {
      return {
        connected: false,
        mode: 'remote',
        provider: safeDiag.provider || 'express',
        backendHostname: safeDiag.backendHostname || null,
        configSource: safeDiag.configSource || 'conflict',
        isExplicitOverride: Boolean(safeDiag.isExplicitOverride),
        overrideReason: safeDiag.overrideReason || null,
        backendUrl: null,
        error: modeInfo.configError,
      };
    }
    if (!modeInfo.isRemote) {
      return {
        connected: true,
        mode: 'local',
        provider: 'local',
        backendHostname: null,
        configSource: safeDiag.configSource || 'local',
        isExplicitOverride: Boolean(safeDiag.isExplicitOverride),
        overrideReason: safeDiag.overrideReason || null,
        backendUrl: null,
        status: 'ok',
      };
    }
    try {
      const client = getAppSyncClient();
      const health = await client.checkHealth();
      return {
        connected: Boolean(health && (health.status === 'ok' || health.success)),
        mode: 'remote',
        provider: modeInfo.provider || 'express',
        backendUrl: modeInfo.backendUrl || modeInfo.supabaseUrl,
        supabaseUrl: modeInfo.supabaseUrl || null,
        backendHostname: safeDiag.backendHostname || null,
        configSource: safeDiag.configSource || null,
        isExplicitOverride: Boolean(safeDiag.isExplicitOverride),
        overrideReason: safeDiag.overrideReason || null,
        status: health?.status || 'ok',
      };
    } catch (err) {
      return {
        connected: false,
        mode: 'remote',
        provider: modeInfo.provider || 'express',
        backendUrl: modeInfo.backendUrl || modeInfo.supabaseUrl,
        supabaseUrl: modeInfo.supabaseUrl || null,
        backendHostname: safeDiag.backendHostname || null,
        configSource: safeDiag.configSource || null,
        isExplicitOverride: Boolean(safeDiag.isExplicitOverride),
        overrideReason: safeDiag.overrideReason || null,
        error: formatCentralServerError(err),
      };
    }
  });

  ipcMain.handle('db:init', async () => {
    try {
      const dbPath = getDatabasePath();
      return database.initDatabase(dbPath);
    } catch (err) {
      console.error('db:init migration or initialization failure:', err);
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('db:get', async () => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }

    let syncWarning = null;
    if (modeInfo.isRemote && activeClientSessionToken) {
      try {
        const client = getAppSyncClient();
        const syncRes = await client.syncDown(activeClientSessionToken);
        if (syncRes && !syncRes.success) {
          if (syncRes.isRevoked || syncRes.authExpired || /révoqu|revoked|session invalide|invalid session|expir/i.test(syncRes.error || '')) {
            const revMsg = syncRes.error || (isArabicClinicMode() ? 'تم إلغاء صلاحية الجلسة أو الجهاز.' : 'Session invalide ou poste révoqué.');
            clearAuthenticatedSession({
              isRevoked: Boolean(syncRes.isRevoked),
              reauthRequired: true,
              error: revMsg,
            });
            return {
              success: false,
              isRevoked: Boolean(syncRes.isRevoked),
              authExpired: true,
              error: revMsg,
            };
          }
          syncWarning = syncRes.error;
          emitSyncStatus({ online: !syncRes.isNetworkError, lastError: syncRes.error || null });
        } else if (syncRes && Number.isInteger(syncRes.version)) {
          lastKnownSyncedVersion = syncRes.version;
          refreshActiveActorFromLocalDb();
          emitSyncStatus({ online: true, lastSyncAt: new Date().toISOString(), lastError: null });
        }
      } catch (err) {
        syncWarning = formatCentralServerError(err);
        emitSyncStatus({ online: false, status: 'offline', lastError: err?.message || syncWarning });
      }
    }

    const dbRes = database.getDatabase();
    if (syncWarning && dbRes && dbRes.success) {
      return { ...dbRes, syncWarning };
    }
    return dbRes;
  });

  ipcMain.handle('db:save', async (_event, payload) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }

    const existing = database.getDatabase();
    const currentDb = existing.success && existing.data ? existing.data : null;
    const hasSetupUsers = Boolean(currentDb && Array.isArray(currentDb.users) && currentDb.users.length > 0);

    // Preserve canonical user list and clinical records from current DB if missing from payload
    if (currentDb) {
      if (!payload.users || payload.users.length === 0) {
        payload.users = currentDb.users;
      }
      if (!payload.consultations || payload.consultations.length === 0) {
        if (currentDb.consultations && currentDb.consultations.length > 0) {
          payload.consultations = currentDb.consultations;
        }
      }
      if (!payload.prescriptions || payload.prescriptions.length === 0) {
        if (currentDb.prescriptions && currentDb.prescriptions.length > 0) {
          payload.prescriptions = currentDb.prescriptions;
        }
      }
      if (!payload.medicalDocuments || payload.medicalDocuments.length === 0) {
        if (currentDb.medicalDocuments && currentDb.medicalDocuments.length > 0) {
          payload.medicalDocuments = currentDb.medicalDocuments;
        }
      }
    }

    // Fail closed against unauthenticated writes once clinic users exist,
    // and enforce Electron main-process RBAC using activeSessionActor (never renderer role).
    if (modeInfo.isRemote && hasSetupUsers && (!activeClientSessionToken || !activeSessionActor)) {
      if (!isOfflineAuthenticated()) {
        return {
          success: false,
          authExpired: true,
          error: isArabicClinicMode()
            ? 'المصادقة مطلوبة لحفظ التعديلات.'
            : 'Authentification requise pour enregistrer des modifications.',
        };
      }
    }

    if (activeSessionActor) {
      const rbacCheck = rbac.validateSyncRbac(activeSessionActor, currentDb, payload);
      if (!rbacCheck.allowed) {
        return {
          success: false,
          error: rbacCheck.error || 'Autorisation insuffisante.',
        };
      }
    }

    const saveRes = database.saveDatabase(payload);
    if (!saveRes.success) {
      return saveRes;
    }

    if (modeInfo.isRemote && isOfflineAuthenticated()) {
      if (typeof database.enqueuePendingSync === 'function') {
        database.enqueuePendingSync({
          action: 'sync_up',
          payload: database.getDatabase().data || payload,
          clinicId: activeSessionActor?.clinicId || null,
          actorMemberId: activeSessionActor?.id || null,
          actorRole: activeSessionActor?.role || null,
          lastError: isArabicClinicMode()
            ? 'الوضع غير المتصل نشط — بانتظار إعادة تسجيل الدخول عبر الإنترنت.'
            : 'Mode hors ligne actif — en attente de reconnexion en ligne.',
        });
      }
      emitSyncStatus({
        online: false,
        status: 'offline',
        authMode: 'offline',
        isOfflineSession: true,
        lastError: null,
      });
      return {
        ...saveRes,
        synced: false,
        pendingSync: true,
        isOfflineSession: true,
      };
    }

    if (modeInfo.isRemote && activeClientSessionToken) {
      try {
        const client = getAppSyncClient();
        const syncRes = await client.syncUpReliable(activeClientSessionToken);
        if (syncRes && syncRes.rejected) {
          if (syncRes.isRevoked || syncRes.authExpired) {
            clearAuthenticatedSession({
              isRevoked: Boolean(syncRes.isRevoked),
              reauthRequired: true,
              error: syncRes.error,
            });
          } else {
            emitSyncStatus({ online: true, lastError: syncRes.error || null });
          }
          return {
            success: false,
            isRevoked: Boolean(syncRes.isRevoked),
            authExpired: Boolean(syncRes.authExpired),
            error: syncRes.error,
          };
        }
        if (syncRes && syncRes.pendingSync) {
          emitSyncStatus({
            online: false,
            status: 'offline',
            lastError: syncRes.syncError || null,
          });
          return {
            ...saveRes,
            synced: false,
            pendingSync: true,
            syncError: syncRes.syncError,
          };
        }
        if (Number.isInteger(syncRes?.version)) {
          lastKnownSyncedVersion = syncRes.version;
        }
        emitSyncStatus({
          online: true,
          isSyncing: false,
          lastSyncAt: new Date().toISOString(),
          lastError: null,
        });
        return {
          ...saveRes,
          synced: true,
          pendingSync: false,
          version: syncRes?.version,
        };
      } catch (e) {
        console.warn('[SyncUp] Sync error:', e.message);
        if (typeof database.enqueuePendingSync === 'function') {
          database.enqueuePendingSync({
            action: 'sync_up',
            payload: database.getDatabase().data || payload,
            clinicId: activeSessionActor?.clinicId || null,
            actorMemberId: activeSessionActor?.id || null,
            actorRole: activeSessionActor?.role || null,
            lastError: e.message,
          });
        }
        emitSyncStatus({
          online: false,
          status: 'offline',
          lastError: e.message,
        });
        return {
          ...saveRes,
          synced: false,
          pendingSync: true,
          syncError: e.message,
        };
      }
    }

    return saveRes;
  });

  // Auth IPC Handlers
  ipcMain.handle('auth:check-setup', async () => {
    return auth.checkSetupStatus();
  });

  ipcMain.handle('auth:setup-cabinet', async (_event, payload) => {
    const modeInfo = getOperatingModeInfo();
    const setupRes = await executeSetupCabinet(payload, {
      modeInfo,
      getAppSyncClient,
      database,
      auth,
      readStoredLicenseConfig,
      saveLicenseConfig,
      getOrCreateDeviceId,
      formatCentralServerError,
      onSessionToken: (token, sessionMeta = {}) => {
        setAuthenticatedSession(token, {
          user: sessionMeta?.user || {
            id: payload?.admin?.id || 'usr-admin-1',
            username: payload?.admin?.username || 'admin',
            displayName: payload?.admin?.displayName || payload?.clinic?.doctorName || 'Administrateur',
            role: 'ADMIN',
          },
          clinic: sessionMeta?.clinic || null,
          licenseKey: payload?.licenseKey || payload?.clinic?.licenseKey || null,
        });
      },
    });
    if (setupRes?.success && modeInfo.isRemote && payload?.admin?.password && setupRes.sessionToken) {
      const savedLic = readStoredLicenseConfig();
      const hydrated = database.getHydratedLocalClinic?.();
      offlineAuth.saveOfflineCredentialOnOnlineLogin({
        clinicId: setupRes.clinic?.id || activeSessionActor?.clinicId || hydrated?.id,
        memberId: setupRes.user?.id || activeSessionActor?.id,
        username: setupRes.user?.username || payload?.admin?.username,
        displayName:
          setupRes.user?.displayName ||
          payload?.admin?.fullName ||
          payload?.admin?.displayName ||
          payload?.admin?.username,
        role: setupRes.user?.role || 'ADMIN',
        permissions: setupRes.user?.permissions,
        customPermissions: setupRes.user?.customPermissions ?? null,
        isActive: true,
        mustChangePassword: false,
        password: payload.admin.password,
        deviceId: getOrCreateDeviceId(),
        licenseData: setupRes.licenseData || savedLic,
        database,
        safeStorage,
      });
    }
    return setupRes;
  });

  ipcMain.handle('auth:login', async (_event, { username, password }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }

    // Strict Dual-Mode Separation: Local Mode uses local SQLite auth only
    if (!modeInfo.isRemote) {
      clearAuthenticatedSession();
      const localRes = auth.loginUser(username, password);
      if (localRes?.success && !localRes.mustChangePassword) {
        activeSessionActor = buildActorFromMeta({
          user: localRes.user || localRes.session,
        });
      }
      return localRes;
    }

    // Remote Clinic Mode: Authenticate online first; fall back ONLY on connectivity loss for previously authenticated employees
    const stored = readStoredLicenseConfig();
    let licenseKey = stored?.licenseKey || null;
    if (!licenseKey && !stored?.licenseCleared) {
      try {
        const dbInst = database.getDbInstance();
        if (dbInst) {
          const row = dbInst.prepare('SELECT license_key FROM clinics LIMIT 1').get();
          if (row && row.license_key) licenseKey = row.license_key;
        }
      } catch {}
    }
    if (!licenseKey) {
      return {
        success: false,
        error: isArabicClinicMode()
          ? 'لا يوجد ترخيص عيادة نشط مسجل على هذا الجهاز.'
          : 'Aucune licence de clinique active enregistrée sur cet appareil.',
      };
    }

    const devId = getOrCreateDeviceId();
    let client = null;
    try {
      client = getAppSyncClient();
      const res = await client.authorizeDevice({
        licenseKey,
        deviceId: devId,
        username,
        password,
      });

      if (res.success) {
        const mustChange = Boolean(res.mustChangePassword || res.user?.mustChangePassword);
        if (res.licenseData) {
          saveLicenseConfig({
            ...res.licenseData,
            pendingSetupToken: null,
          });
        }
        const effectiveLicense = res.licenseData || readStoredLicenseConfig() || stored;
        const resolvedClinicId =
          res.clinic?.id || res.session?.clinicId || res.user?.clinicId || resolveClinicIdForOffline(licenseKey);

        reconcileOfflineCredentialsSafe(res.databaseData || database.getDatabase()?.data, resolvedClinicId);

        if (mustChange) {
          offlineAuth.invalidateOfflineCredential({
            clinicId: resolvedClinicId,
            memberId: res.user?.id || res.session?.userId || null,
            username,
            database,
          });
        } else if (res.token) {
          setAuthenticatedSession(res.token, {
            user: res.user || res.session,
            clinic: res.clinic,
            licenseKey,
          });
          offlineAuth.saveOfflineCredentialOnOnlineLogin({
            clinicId: resolvedClinicId,
            memberId: res.user?.id || res.session?.userId || activeSessionActor?.id,
            username: res.user?.username || res.session?.username || username,
            displayName: res.user?.displayName || res.session?.displayName || username,
            role: res.user?.role || res.session?.role || activeSessionActor?.role,
            permissions: res.user?.permissions || res.session?.permissions,
            customPermissions: res.user?.customPermissions ?? res.session?.customPermissions ?? null,
            isActive: res.user?.isActive !== false,
            mustChangePassword: false,
            password,
            deviceId: devId,
            licenseData: effectiveLicense,
            database,
            safeStorage,
          });

          try {
            const pendingSummary = database.getPendingSyncSummary?.(
              resolvedClinicId,
              res.user?.id || res.session?.userId || null
            );
            if (pendingSummary && pendingSummary.pendingCount > 0) {
              setImmediate(() => {
                runReconnectAndSync().catch(() => {});
              });
            }
          } catch {}
        }

        return {
          success: true,
          authMode: 'online',
          isOfflineSession: false,
          token: res.token,
          temporaryToken: res.temporaryToken || (mustChange ? res.token : undefined),
          mustChangePassword: mustChange,
          message: res.message,
          session: res.session ? { ...res.session, authMode: 'online', isOfflineSession: false } : res.session,
          user: res.user,
          clinic: res.clinic,
          licenseData: res.licenseData,
          databaseData: res.databaseData,
        };
      }

      // Explicit server rejection (401/403/404/revoked/disabled/mustChangePassword): NEVER fall back to offline login
      const clinicIdForRevoke = resolveClinicIdForOffline(licenseKey);
      if (res.isRevoked) {
        if (/appareil|device|poste|جهاز/i.test(String(res.error || ''))) {
          offlineAuth.invalidateAllOfflineCredentials({ clinicId: clinicIdForRevoke, database });
        } else {
          offlineAuth.invalidateOfflineCredential({
            clinicId: clinicIdForRevoke,
            username,
            database,
          });
        }
        clearAuthenticatedSession({
          isRevoked: true,
          reauthRequired: true,
          error: res.error,
        });
        return { success: false, isRevoked: true, error: res.error };
      }

      if ([401, 403, 404].includes(Number(res.statusCode)) || res.mustChangePassword) {
        offlineAuth.invalidateOfflineCredential({
          clinicId: clinicIdForRevoke,
          username,
          database,
        });
      }

      return {
        success: false,
        error: res.error || (isArabicClinicMode() ? 'اسم المستخدم أو كلمة المرور غير صحيحة.' : 'Identifiant ou mot de passe incorrect.'),
      };
    } catch (err) {
      if (isConnectivityFailureForOfflineFallback(err, client)) {
        const offRes = offlineAuth.verifyOfflineLogin({
          username,
          password,
          clinicId: null,
          licenseKey,
          deviceId: devId,
          licenseConfig: stored,
          database,
          safeStorage,
          isArabic: isArabicClinicMode,
        });

        if (offRes.success) {
          setOfflineAuthenticatedSession(offRes);
          return {
            success: true,
            authMode: 'offline',
            isOfflineSession: true,
            offlineSessionId: offRes.offlineSessionId,
            offlineExpiresAt: offRes.offlineExpiresAt,
            lastOnlineAuthAt: offRes.lastOnlineAuthAt,
            session: offRes.session,
            user: offRes.user,
            clinic: offRes.clinic,
            databaseData: offRes.databaseData,
          };
        }

        if (offRes.isRevoked) {
          clearAuthenticatedSession({
            isRevoked: true,
            reauthRequired: true,
            error: offRes.error,
          });
        }
        return offRes;
      }

      return { success: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('auth:validate-session', async (_event, token) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { valid: false, error: modeInfo.configError };
    }

    if (!modeInfo.isRemote) {
      const localVal = auth.validateSession(token);
      if (localVal?.valid && localVal.session) {
        activeSessionActor = buildActorFromMeta({ user: localVal.session });
      }
      return localVal;
    }

    if (isOfflineAuthenticated()) {
      const devId = getOrCreateDeviceId();
      const stored = readStoredLicenseConfig();
      const licCheck = offlineAuth.validateLicenseForOfflineAccess(stored, Date.now(), isArabicClinicMode());
      const clinicId = activeOfflineSession?.clinicId || activeSessionActor?.clinicId || null;
      const leaseMs = offlineAuth.parseExpiryTimestamp(activeOfflineSession?.offlineExpiresAt);

      if (
        !licCheck.valid ||
        (typeof database.isDeviceRevoked === 'function' && database.isDeviceRevoked(devId, clinicId)) ||
        leaseMs === null ||
        Date.now() > leaseMs
      ) {
        const errMsg = !licCheck.valid
          ? licCheck.error
          : 'Session hors ligne expirée ou poste révoqué. Connexion Internet requise.';
        clearAuthenticatedSession({
          isRevoked: Boolean(licCheck.isRevoked),
          reauthRequired: true,
          error: errMsg,
        });
        return { valid: false, isRevoked: Boolean(licCheck.isRevoked), offlineExpired: true, error: errMsg };
      }

      refreshActiveActorFromLocalDb();
      if (!activeSessionActor) {
        return { valid: false, error: 'Session employé introuvable ou désactivée.' };
      }

      return {
        valid: true,
        authMode: 'offline',
        isOfflineSession: true,
        offlineSessionId: activeOfflineSession.offlineSessionId,
        offlineExpiresAt: activeOfflineSession.offlineExpiresAt,
        session: {
          token: activeOfflineSession.offlineSessionId,
          offlineSessionId: activeOfflineSession.offlineSessionId,
          authMode: 'offline',
          isOfflineSession: true,
          offlineExpiresAt: activeOfflineSession.offlineExpiresAt,
          lastOnlineAuthAt: activeOfflineSession.lastOnlineAuthAt,
          userId: activeSessionActor.id,
          username: activeSessionActor.username,
          displayName: activeSessionActor.displayName,
          role: activeSessionActor.role,
          customPermissions: activeSessionActor.customPermissions,
          permissions: activeSessionActor.permissions,
          clinicId: activeSessionActor.clinicId,
          isLocked: Boolean(activeSessionActor.isLocked),
        },
        user: activeSessionActor,
      };
    }

    try {
      const client = getAppSyncClient();
      const effectiveToken = token || activeClientSessionToken;
      if (!effectiveToken) return { valid: false };

      const res = await client.validateSession(effectiveToken);
      if (res && res.valid) {
        setAuthenticatedSession(effectiveToken, {
          user: res.user || res.session,
          clinic: res.clinic || res.session?.clinic,
        });
        reconcileOfflineCredentialsSafe(
          res.databaseData || database.getDatabase()?.data,
          res.clinic?.id || res.session?.clinicId || activeSessionActor?.clinicId
        );
        client.syncDown(effectiveToken).catch(() => {});
        return res;
      }
      if (res?.isRevoked || [401, 403, 404].includes(Number(res?.statusCode))) {
        const targetClinicId = activeSessionActor?.clinicId || resolveClinicIdForOffline();
        if (res?.isRevoked && /appareil|device|poste|جهاز/i.test(String(res?.error || ''))) {
          offlineAuth.invalidateAllOfflineCredentials({ clinicId: targetClinicId, database });
        } else if (activeSessionActor?.id || activeSessionActor?.username) {
          offlineAuth.invalidateOfflineCredential({
            clinicId: targetClinicId,
            memberId: activeSessionActor.id,
            username: activeSessionActor.username,
            database,
          });
        }
        if (res?.isRevoked) {
          clearAuthenticatedSession({
            isRevoked: true,
            reauthRequired: true,
            error: res.error,
          });
        }
      }
      return {
        valid: false,
        isRevoked: Boolean(res?.isRevoked),
        mustChangePassword: Boolean(res?.mustChangePassword),
        error: res?.error,
      };
    } catch (err) {
      return { valid: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('auth:logout', async (_event, token) => {
    const modeInfo = getOperatingModeInfo();
    const effectiveToken = token || activeClientSessionToken;
    clearAuthenticatedSession();
    if (modeInfo.isRemote && effectiveToken && !String(effectiveToken).startsWith('offline-')) {
      try {
        const client = getAppSyncClient();
        await client?.logout(effectiveToken).catch(() => {});
      } catch {}
    }
    return auth.logoutSession(token);
  });

  ipcMain.handle('auth:lock', async (_event, token) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      const res = auth.lockSession(token);
      if (res?.success && activeSessionActor) {
        activeSessionActor.isLocked = true;
      }
      return res;
    }
    if (!hasAuthorizedSession() || !activeSessionActor) {
      return { success: false, error: 'Aucune session active à verrouiller.' };
    }
    activeSessionActor = {
      ...activeSessionActor,
      isLocked: true,
    };
    return { success: true };
  });

  ipcMain.handle('auth:unlock', async (_event, { token, password }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      const res = auth.unlockSession(token, password);
      if (res?.success && activeSessionActor) {
        activeSessionActor.isLocked = false;
      }
      return res;
    }

    if (!hasAuthorizedSession() || !activeSessionActor || !activeSessionActor.username) {
      return {
        success: false,
        error: isArabicClinicMode() ? 'لا توجد جلسة نشطة لفتح قفلها.' : 'Aucune session active à déverrouiller.',
      };
    }
    if (!password || !String(password)) {
      return {
        success: false,
        error: isArabicClinicMode() ? 'يرجى إدخال كلمة المرور.' : 'Veuillez saisir votre mot de passe.',
      };
    }

    const stored = readStoredLicenseConfig();
    let licenseKey = activeSessionActor.licenseKey || stored?.licenseKey || null;
    if (!licenseKey && !stored?.licenseCleared) {
      try {
        const dbInst = database.getDbInstance();
        if (dbInst) {
          const row = dbInst.prepare('SELECT license_key FROM clinics LIMIT 1').get();
          if (row && row.license_key) licenseKey = row.license_key;
        }
      } catch {}
    }
    if (!licenseKey) {
      return {
        success: false,
        error: isArabicClinicMode()
          ? 'لا يوجد ترخيص عيادة نشط مسجل على هذا الجهاز.'
          : 'Aucune licence de clinique active enregistrée sur cet appareil.',
      };
    }

    const devId = getOrCreateDeviceId();
    let client = null;
    try {
      client = getAppSyncClient();
      const res = await client.authorizeDevice({
        licenseKey,
        deviceId: devId,
        username: activeSessionActor.username,
        password,
      });

      if (res && res.success) {
        if (res.licenseData) {
          saveLicenseConfig({
            ...res.licenseData,
            pendingSetupToken: null,
          });
        }
        const effectiveLicense = res.licenseData || readStoredLicenseConfig() || stored;
        const resolvedClinicId =
          res.clinic?.id || res.session?.clinicId || activeSessionActor.clinicId || resolveClinicIdForOffline(licenseKey);

        reconcileOfflineCredentialsSafe(res.databaseData || database.getDatabase()?.data, resolvedClinicId);

        if (res.token && !res.mustChangePassword) {
          setAuthenticatedSession(res.token, {
            user: { ...(res.user || res.session || activeSessionActor), isLocked: false },
            clinic: res.clinic,
            licenseKey,
          });
          offlineAuth.saveOfflineCredentialOnOnlineLogin({
            clinicId: resolvedClinicId,
            memberId: res.user?.id || res.session?.userId || activeSessionActor.id,
            username: res.user?.username || res.session?.username || activeSessionActor.username,
            displayName: res.user?.displayName || res.session?.displayName || activeSessionActor.displayName,
            role: res.user?.role || res.session?.role || activeSessionActor.role,
            permissions: res.user?.permissions || res.session?.permissions,
            customPermissions: res.user?.customPermissions ?? res.session?.customPermissions ?? null,
            isActive: res.user?.isActive !== false,
            mustChangePassword: false,
            password,
            deviceId: devId,
            licenseData: effectiveLicense,
            database,
            safeStorage,
          });
        } else {
          activeSessionActor = { ...activeSessionActor, isLocked: false };
        }
        return {
          success: true,
          authMode: 'online',
          isOfflineSession: false,
          token: res.token,
          session: res.session ? { ...res.session, authMode: 'online', isOfflineSession: false } : res.session,
          user: res.user,
        };
      }

      const clinicIdForRevoke = activeSessionActor.clinicId || resolveClinicIdForOffline(licenseKey);
      if (res?.isRevoked) {
        if (/appareil|device|poste|جهاز/i.test(String(res.error || ''))) {
          offlineAuth.invalidateAllOfflineCredentials({ clinicId: clinicIdForRevoke, database });
        } else {
          offlineAuth.invalidateOfflineCredential({
            clinicId: clinicIdForRevoke,
            memberId: activeSessionActor.id,
            username: activeSessionActor.username,
            database,
          });
        }
        clearAuthenticatedSession({
          isRevoked: true,
          reauthRequired: true,
          error: res.error,
        });
        return { success: false, isRevoked: true, error: res.error };
      }

      if ([401, 403, 404].includes(Number(res?.statusCode)) || res?.mustChangePassword) {
        offlineAuth.invalidateOfflineCredential({
          clinicId: clinicIdForRevoke,
          memberId: activeSessionActor.id,
          username: activeSessionActor.username,
          database,
        });
      }

      return {
        success: false,
        error:
          res?.error ||
          (isArabicClinicMode() ? 'كلمة المرور غير صحيحة.' : 'Mot de passe incorrect.'),
      };
    } catch (err) {
      if (isConnectivityFailureForOfflineFallback(err, client)) {
        const offRes = offlineAuth.verifyOfflineUnlock({
          actor: activeSessionActor,
          password,
          clinicId: activeSessionActor.clinicId || null,
          licenseKey,
          deviceId: devId,
          licenseConfig: stored,
          database,
          safeStorage,
          isArabic: isArabicClinicMode,
        });

        if (offRes.success) {
          const wasOffline = isOfflineAuthenticated();
          activeSessionActor = {
            ...activeSessionActor,
            ...buildActorFromMeta({
              user: { ...(offRes.user || activeSessionActor), isLocked: false },
              clinic: offRes.clinic,
              licenseKey,
            }),
            isLocked: false,
          };
          if (wasOffline) {
            activeOfflineSession = {
              ...activeOfflineSession,
              offlineSessionId: offRes.offlineSessionId,
              offlineExpiresAt: offRes.offlineExpiresAt,
              authMode: 'offline',
              isOfflineSession: true,
            };
          }
          return {
            success: true,
            authMode: wasOffline ? 'offline' : 'online',
            isOfflineSession: wasOffline,
            offlineSessionId: wasOffline ? offRes.offlineSessionId : undefined,
            offlineExpiresAt: offRes.offlineExpiresAt,
            token: activeClientSessionToken || offRes.offlineSessionId,
            session: {
              ...(offRes.session || {}),
              token: activeClientSessionToken || offRes.offlineSessionId,
              authMode: wasOffline ? 'offline' : 'online',
              isOfflineSession: wasOffline,
              isLocked: false,
            },
            user: offRes.user,
          };
        }

        if (offRes.isRevoked) {
          clearAuthenticatedSession({
            isRevoked: true,
            reauthRequired: true,
            error: offRes.error,
          });
        }
        return {
          ...offRes,
          isOffline: true,
        };
      }

      return {
        success: false,
        error: formatCentralServerError(err),
      };
    }
  });

  ipcMain.handle('auth:create-user', async (_event, { token, user, password }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return auth.createUserAccount(token, user, password);
    }
    try {
      const client = getAppSyncClient();
      const effectiveToken = token || activeClientSessionToken;
      return await client.createUser(effectiveToken, user, password);
    } catch (err) {
      return { success: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('auth:change-password', async (_event, payload) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return auth.changeUserPassword(payload.token, payload);
    }
    if (!activeClientSessionToken) {
      return {
        success: false,
        reauthRequired: true,
        error: isArabicClinicMode()
          ? 'يلزم الاتصال بالإنترنت وإعادة تسجيل الدخول لتغيير كلمة المرور.'
          : 'Connexion Internet requise pour modifier le mot de passe.',
      };
    }
    try {
      const client = getAppSyncClient();
      const effectiveToken = activeClientSessionToken;
      const res = await client.changePassword(effectiveToken, payload);
      if (res?.success) {
        const targetId = payload?.userId || activeSessionActor?.id || null;
        const targetClinicId = activeSessionActor?.clinicId || resolveClinicIdForOffline();
        if (
          targetId &&
          activeSessionActor?.id &&
          targetId === activeSessionActor.id &&
          payload?.newPassword
        ) {
          offlineAuth.saveOfflineCredentialOnOnlineLogin({
            clinicId: targetClinicId,
            memberId: activeSessionActor.id,
            username: activeSessionActor.username,
            displayName: activeSessionActor.displayName,
            role: activeSessionActor.role,
            permissions: activeSessionActor.permissions,
            customPermissions: activeSessionActor.customPermissions,
            isActive: true,
            mustChangePassword: false,
            password: payload.newPassword,
            deviceId: getOrCreateDeviceId(),
            licenseData: readStoredLicenseConfig(),
            database,
            safeStorage,
          });
        } else if (targetId) {
          offlineAuth.invalidateOfflineCredential({
            clinicId: targetClinicId,
            memberId: targetId,
            database,
          });
        }
      }
      return res;
    } catch (err) {
      return { success: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('auth:delete-user', async (_event, { token, userId }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return auth.deleteUserAccount(token, userId);
    }
    if (!activeClientSessionToken) {
      return {
        success: false,
        reauthRequired: true,
        error: isArabicClinicMode()
          ? 'يلزم الاتصال بالإنترنت لحذف حساب الموظف.'
          : 'Connexion Internet requise pour supprimer un compte.',
      };
    }
    try {
      const client = getAppSyncClient();
      const effectiveToken = activeClientSessionToken;
      const res = await client.deleteUser(effectiveToken, userId);
      if (res?.success && userId) {
        offlineAuth.invalidateOfflineCredential({
          clinicId: activeSessionActor?.clinicId || resolveClinicIdForOffline(),
          memberId: userId,
          database,
        });
      }
      return res;
    } catch (err) {
      return { success: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('auth:toggle-user-active', async (_event, { token, userId, isActive }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return auth.toggleUserActiveStatus(token, userId, isActive);
    }
    if (!activeClientSessionToken) {
      return {
        success: false,
        reauthRequired: true,
        error: isArabicClinicMode()
          ? 'يلزم الاتصال بالإنترنت لتغيير حالة الحساب.'
          : 'Connexion Internet requise pour modifier le statut du compte.',
      };
    }
    try {
      const client = getAppSyncClient();
      const effectiveToken = activeClientSessionToken;
      const res = await client.toggleUserActive(effectiveToken, userId, isActive);
      if (res?.success && userId) {
        const clinicId = activeSessionActor?.clinicId || resolveClinicIdForOffline();
        if (isActive === false) {
          offlineAuth.invalidateOfflineCredential({ clinicId, memberId: userId, database });
        } else {
          reconcileOfflineCredentialsSafe(database.getDatabase()?.data, clinicId);
        }
      }
      return res;
    } catch (err) {
      return { success: false, error: formatCentralServerError(err) };
    }
  });

  // Password Recovery & Audit IPC Handlers
  ipcMain.handle('auth:admin-reset-password', async (_event, { token, employeeUserId, adminPassword }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return auth.adminResetEmployeePassword(token, { employeeUserId, adminPassword });
    }
    if (!activeClientSessionToken) {
      return {
        success: false,
        reauthRequired: true,
        error: isArabicClinicMode()
          ? 'يلزم الاتصال بالإنترنت لإعادة تعيين كلمة مرور الموظف.'
          : 'Connexion Internet requise pour réinitialiser le mot de passe d’un employé.',
      };
    }
    try {
      const client = getAppSyncClient();
      const effectiveToken = activeClientSessionToken;
      const res = await client.adminResetPassword(effectiveToken, { employeeUserId, adminPassword });
      if (res?.success && employeeUserId) {
        offlineAuth.invalidateOfflineCredential({
          clinicId: activeSessionActor?.clinicId || resolveClinicIdForOffline(),
          memberId: employeeUserId,
          database,
        });
      }
      return res;
    } catch (err) {
      return { success: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('auth:complete-forced-password-change', async (_event, payload) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return auth.completeForcedPasswordChange(payload);
    }
    try {
      const client = getAppSyncClient();
      const effectiveToken = payload?.temporaryToken || payload?.token || activeClientSessionToken;
      const res = await client.completeForcedPasswordChange({
        ...payload,
        temporaryToken: effectiveToken,
      });
      if (res.success && res.token) {
        setAuthenticatedSession(res.token, {
          user: res.user || res.session,
          clinic: res.clinic,
        });
        const resolvedClinicId =
          res.clinic?.id || res.session?.clinicId || res.user?.clinicId || resolveClinicIdForOffline();
        if (payload?.newPassword) {
          offlineAuth.saveOfflineCredentialOnOnlineLogin({
            clinicId: resolvedClinicId,
            memberId: res.user?.id || res.session?.userId || activeSessionActor?.id,
            username: res.user?.username || res.session?.username || activeSessionActor?.username,
            displayName: res.user?.displayName || res.session?.displayName || activeSessionActor?.displayName,
            role: res.user?.role || res.session?.role || activeSessionActor?.role,
            permissions: res.user?.permissions || res.session?.permissions,
            customPermissions: res.user?.customPermissions ?? res.session?.customPermissions ?? null,
            isActive: true,
            mustChangePassword: false,
            password: payload.newPassword,
            deviceId: getOrCreateDeviceId(),
            licenseData: res.licenseData || readStoredLicenseConfig(),
            database,
            safeStorage,
          });
        }
      }
      return res;
    } catch (err) {
      return { success: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('auth:emergency-recover-admin', async (_event, payload) => {
    return auth.emergencyRecoverAdminAccount(payload);
  });

  ipcMain.handle('auth:generate-first-recovery-code', async (_event, { token, adminPassword }) => {
    return auth.adminGenerateFirstRecoveryCode(token, adminPassword);
  });

  ipcMain.handle('auth:get-recovery-code-status', async (_event, token) => {
    return auth.adminGetRecoveryCodeStatus(token);
  });

  ipcMain.handle('auth:is-email-configured', async () => {
    return auth.isEmailRecoveryConfigured();
  });

  ipcMain.handle('auth:request-email-recovery', async (_event, email) => {
    return auth.requestEmailPasswordRecovery(email);
  });

  ipcMain.handle('auth:verify-email-recovery', async (_event, payload) => {
    return auth.verifyEmailRecoveryCodeAndReset(payload);
  });

  ipcMain.handle('auth:get-audit-logs', async (_event, { token, limit }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError, logs: [] };
    }
    if (modeInfo.isRemote) {
      try {
        const client = getAppSyncClient();
        const effectiveToken = token || activeClientSessionToken;
        const res = await client.getAuditLogs(effectiveToken, limit || 50);
        if (res?.success && Array.isArray(res.logs)) {
          return {
            success: true,
            logs: res.logs.slice(0, limit || 50).map((l) => ({
              id: l.id,
              event_type: l.eventType || l.event_type,
              user_id: l.userId || l.user_id || null,
              details: l.details,
              created_at: l.createdAt || l.created_at,
            })),
          };
        }
        return { success: false, error: res?.error || 'Impossible de récupérer le journal d’audit central.', logs: [] };
      } catch (err) {
        return { success: false, error: formatCentralServerError(err), logs: [] };
      }
    }
    return auth.getSecurityAuditLogs(token, limit);
  });

  // Encrypted Backup IPC Handlers
  ipcMain.handle('db:export-backup-encrypted', async (_event, password) => {
    return backup.exportEncryptedBackup(mainWindow, password);
  });

  ipcMain.handle('db:restore-backup-encrypted', async (_event, { jsonString, password }) => {
    return backup.restoreEncryptedBackup(app, jsonString, password);
  });

  ipcMain.handle('db:export-backup', async () => {
    return database.exportBackup();
  });

  ipcMain.handle('db:restore-backup', async (_event, jsonString) => {
    if (typeof jsonString !== 'string') {
      return { success: false, error: isArabicClinicMode() ? 'تنسيق JSON غير صالح.' : 'Format JSON invalide.' };
    }
    return database.restoreBackup(jsonString);
  });

  ipcMain.handle('db:health', async () => {
    return database.getDatabaseHealth();
  });

  ipcMain.handle('db:export-raw-recovery', async () => {
    return database.exportRawRecovery();
  });

  ipcMain.handle('db:discard-raw-recovery', async () => {
    return database.discardRawRecovery();
  });

  // Universal Archive and Restore IPC Handlers
  ipcMain.handle('db:archive-record', async (_event, { module, id, userId, reason }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }

    if (modeInfo.isRemote && (!activeClientSessionToken || !activeSessionActor)) {
      if (!isOfflineAuthenticated()) {
        return {
          success: false,
          authExpired: true,
          error: isArabicClinicMode() ? 'المصادقة مطلوبة للأرشفة.' : 'Authentification requise pour archiver.',
        };
      }
    }

    if (activeSessionActor && !rbac.canActorArchiveModule(activeSessionActor, module)) {
      return {
        success: false,
        error: isArabicClinicMode()
          ? 'تم رفض الصلاحية: لا تملك الإذن لأرشفة هذا السجل.'
          : "Autorisation refusée : droits insuffisants pour archiver cet enregistrement.",
      };
    }

    const authoritativeActorId = activeSessionActor?.id || userId || 'admin';
    const res = database.archiveRecord(module, id, authoritativeActorId, reason);
    if (res.success && modeInfo.isRemote && isOfflineAuthenticated()) {
      if (typeof database.enqueuePendingSync === 'function') {
        const snapshot = database.getDatabase().data;
        if (snapshot) {
          database.enqueuePendingSync({
            action: 'sync_up',
            payload: snapshot,
            clinicId: activeSessionActor?.clinicId || null,
            actorMemberId: activeSessionActor?.id || null,
            actorRole: activeSessionActor?.role || null,
            lastError: isArabicClinicMode()
              ? 'الوضع غير المتصل نشط — بانتظار إعادة تسجيل الدخول عبر الإنترنت.'
              : 'Mode hors ligne actif — en attente de reconnexion en ligne.',
          });
        }
      }
      emitSyncStatus({
        online: false,
        status: 'offline',
        authMode: 'offline',
        isOfflineSession: true,
        lastError: null,
      });
      return {
        ...res,
        synced: false,
        pendingSync: true,
        isOfflineSession: true,
      };
    }
    if (res.success && modeInfo.isRemote && activeClientSessionToken) {
      try {
        const client = getAppSyncClient();
        const syncRes = await client.syncUpReliable(activeClientSessionToken);
        if (syncRes && syncRes.rejected) {
          if (syncRes.isRevoked || syncRes.authExpired) {
            clearAuthenticatedSession({
              isRevoked: Boolean(syncRes.isRevoked),
              reauthRequired: true,
              error: syncRes.error,
            });
          } else {
            emitSyncStatus({ online: true, lastError: syncRes.error || null });
          }
          return {
            success: false,
            isRevoked: Boolean(syncRes.isRevoked),
            authExpired: Boolean(syncRes.authExpired),
            error: syncRes.error,
          };
        }
        if (syncRes && syncRes.pendingSync) {
          emitSyncStatus({ online: false, status: 'offline', lastError: syncRes.syncError || null });
          return {
            ...res,
            synced: false,
            pendingSync: true,
            syncError: syncRes.syncError,
          };
        }
        if (Number.isInteger(syncRes?.version)) {
          lastKnownSyncedVersion = syncRes.version;
        }
        emitSyncStatus({ online: true, lastSyncAt: new Date().toISOString(), lastError: null });
        return {
          ...res,
          synced: true,
          pendingSync: false,
          version: syncRes?.version,
        };
      } catch (e) {
        console.warn('[ArchiveRecord] Sync error:', e.message);
        if (typeof database.enqueuePendingSync === 'function') {
          const snapshot = database.getDatabase().data;
          if (snapshot) {
            database.enqueuePendingSync({
              action: 'sync_up',
              payload: snapshot,
              clinicId: activeSessionActor?.clinicId || null,
              actorMemberId: activeSessionActor?.id || null,
              actorRole: activeSessionActor?.role || null,
              lastError: e.message,
            });
          }
        }
        emitSyncStatus({ online: false, status: 'offline', lastError: e.message });
        return {
          ...res,
          synced: false,
          pendingSync: true,
          syncError: e.message,
        };
      }
    }
    return res;
  });

  ipcMain.handle('db:restore-record', async (_event, { module, id, userId }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }

    if (modeInfo.isRemote && (!activeClientSessionToken || !activeSessionActor)) {
      if (!isOfflineAuthenticated()) {
        return {
          success: false,
          authExpired: true,
          error: isArabicClinicMode() ? 'المصادقة مطلوبة للاسترجاع.' : 'Authentification requise pour restaurer.',
        };
      }
    }

    if (activeSessionActor && !rbac.canActorRestoreModule(activeSessionActor)) {
      return {
        success: false,
        error: isArabicClinicMode()
          ? 'تم رفض الصلاحية: لا تملك الإذن لاسترجاع السجلات المؤرشفة.'
          : 'Autorisation refusée : droits insuffisants pour restaurer cet enregistrement.',
      };
    }

    const authoritativeActorId = activeSessionActor?.id || userId || 'admin';
    const res = database.restoreRecord(module, id, authoritativeActorId);
    if (res.success && modeInfo.isRemote && isOfflineAuthenticated()) {
      if (typeof database.enqueuePendingSync === 'function') {
        const snapshot = database.getDatabase().data;
        if (snapshot) {
          database.enqueuePendingSync({
            action: 'sync_up',
            payload: snapshot,
            clinicId: activeSessionActor?.clinicId || null,
            actorMemberId: activeSessionActor?.id || null,
            actorRole: activeSessionActor?.role || null,
            lastError: isArabicClinicMode()
              ? 'الوضع غير المتصل نشط — بانتظار إعادة تسجيل الدخول عبر الإنترنت.'
              : 'Mode hors ligne actif — en attente de reconnexion en ligne.',
          });
        }
      }
      emitSyncStatus({
        online: false,
        status: 'offline',
        authMode: 'offline',
        isOfflineSession: true,
        lastError: null,
      });
      return {
        ...res,
        synced: false,
        pendingSync: true,
        isOfflineSession: true,
      };
    }
    if (res.success && modeInfo.isRemote && activeClientSessionToken) {
      try {
        const client = getAppSyncClient();
        const syncRes = await client.syncUpReliable(activeClientSessionToken);
        if (syncRes && syncRes.rejected) {
          if (syncRes.isRevoked || syncRes.authExpired) {
            clearAuthenticatedSession({
              isRevoked: Boolean(syncRes.isRevoked),
              reauthRequired: true,
              error: syncRes.error,
            });
          } else {
            emitSyncStatus({ online: true, lastError: syncRes.error || null });
          }
          return {
            success: false,
            isRevoked: Boolean(syncRes.isRevoked),
            authExpired: Boolean(syncRes.authExpired),
            error: syncRes.error,
          };
        }
        if (syncRes && syncRes.pendingSync) {
          emitSyncStatus({ online: false, status: 'offline', lastError: syncRes.syncError || null });
          return {
            ...res,
            synced: false,
            pendingSync: true,
            syncError: syncRes.syncError,
          };
        }
        if (Number.isInteger(syncRes?.version)) {
          lastKnownSyncedVersion = syncRes.version;
        }
        emitSyncStatus({ online: true, lastSyncAt: new Date().toISOString(), lastError: null });
        return {
          ...res,
          synced: true,
          pendingSync: false,
          version: syncRes?.version,
        };
      } catch (e) {
        console.warn('[RestoreRecord] Sync error:', e.message);
        if (typeof database.enqueuePendingSync === 'function') {
          const snapshot = database.getDatabase().data;
          if (snapshot) {
            database.enqueuePendingSync({
              action: 'sync_up',
              payload: snapshot,
              clinicId: activeSessionActor?.clinicId || null,
              actorMemberId: activeSessionActor?.id || null,
              actorRole: activeSessionActor?.role || null,
              lastError: e.message,
            });
          }
        }
        emitSyncStatus({ online: false, status: 'offline', lastError: e.message });
        return {
          ...res,
          synced: false,
          pendingSync: true,
          syncError: e.message,
        };
      }
    }
    return res;
  });

  ipcMain.handle('db:permanent-delete-record', async (_event, { module, id, userRole }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }

    if (modeInfo.isRemote && (!hasAuthorizedSession() || !activeSessionActor)) {
      return {
        success: false,
        authExpired: true,
        error: isArabicClinicMode() ? 'المصادقة مطلوبة للحذف النهائي.' : 'Authentification requise pour supprimer définitivement.',
      };
    }

    const effectiveActor = activeSessionActor || { role: userRole || 'ADMIN' };
    if (!rbac.canActorDeleteTable(effectiveActor, module)) {
      return {
        success: false,
        error: isArabicClinicMode()
          ? 'تم رفض الصلاحية: لا تملك الإذن لحذف هذا السجل نهائياً.'
          : 'Autorisation refusée : droits insuffisants pour supprimer définitivement cet enregistrement.',
      };
    }

    const check = database.canPermanentlyDeleteRecord(module, id);
    if (!check.canDelete) {
      return { success: false, error: check.reason };
    }

    if (modeInfo.isRemote && isOfflineAuthenticated()) {
      const localRes = database.permanentlyDeleteRecord(module, id, effectiveActor);
      if (localRes.success && typeof database.enqueuePendingSync === 'function') {
        database.enqueuePendingSync({
          action: 'delete_record',
          tableName: module,
          recordId: id,
          clinicId: activeSessionActor?.clinicId || null,
          actorMemberId: activeSessionActor?.id || null,
          actorRole: activeSessionActor?.role || null,
          lastError: isArabicClinicMode()
            ? 'الوضع غير المتصل نشط — بانتظار إعادة تسجيل الدخول عبر الإنترنت.'
            : 'Mode hors ligne actif — en attente de reconnexion en ligne.',
        });
      }
      emitSyncStatus({
        online: false,
        status: 'offline',
        authMode: 'offline',
        isOfflineSession: true,
        lastError: null,
      });
      return {
        ...localRes,
        synced: false,
        pendingSync: true,
        isOfflineSession: true,
      };
    }

    if (modeInfo.isRemote && activeClientSessionToken) {
      try {
        const client = getAppSyncClient();
        const centralRes = await client.deleteRecord(activeClientSessionToken, module, id);
        if (!centralRes || !centralRes.success) {
          const isRevoked = Boolean(centralRes?.isRevoked);
          const isAuth = isRevoked || /session|révoqu|invalide|expir/i.test(String(centralRes?.error || ''));
          if (isAuth) {
            clearAuthenticatedSession({
              isRevoked,
              reauthRequired: true,
              error: centralRes?.error,
            });
          }
          return {
            success: false,
            isRevoked,
            authExpired: isAuth,
            error: centralRes?.error || 'Suppression refusée par le serveur central.',
          };
        }
        database.permanentlyDeleteRecord(module, id, effectiveActor);
        if (Number.isInteger(centralRes?.version)) {
          lastKnownSyncedVersion = centralRes.version;
        }
        emitSyncStatus({ online: true, lastSyncAt: new Date().toISOString(), lastError: null });
        return { success: true, synced: true, version: centralRes.version };
      } catch (err) {
        const localRes = database.permanentlyDeleteRecord(module, id, effectiveActor);
        if (localRes.success && typeof database.enqueuePendingSync === 'function') {
          database.enqueuePendingSync({
            action: 'delete_record',
            tableName: module,
            recordId: id,
            clinicId: activeSessionActor?.clinicId || null,
            actorMemberId: activeSessionActor?.id || null,
            actorRole: activeSessionActor?.role || null,
            lastError: err?.message || String(err),
          });
        }
        emitSyncStatus({ online: false, status: 'offline', lastError: err?.message || String(err) });
        return {
          ...localRes,
          synced: false,
          pendingSync: true,
          syncError: err?.message || String(err),
        };
      }
    }

    return database.permanentlyDeleteRecord(module, id, effectiveActor);
  });

  ipcMain.handle('db:can-delete-record', async (_event, { module, id }) => {
    return database.canPermanentlyDeleteRecord(module, id);
  });

  ipcMain.handle('db:get-archived-records', async (_event, moduleName) => {
    return database.getArchivedRecords(moduleName);
  });

  // National Medicine Reference Catalogue IPC Handlers
  ipcMain.handle('medicine-catalogue:search', async (_event, { query, limit }) => {
    return database.searchMedicineCatalogue(query, limit);
  });

  ipcMain.handle('medicine-catalogue:get-stats', async () => {
    return database.getMedicineCatalogueStats();
  });

  ipcMain.handle('medicine-catalogue:import', async (_event, { items, edition }) => {
    return database.importCustomMedicineCatalogue(items, edition);
  });

  ipcMain.handle('medicine-catalogue:reimport-default', async () => {
    const success = database.importNationalCatalogueFromDisk(database.getDbInstance(), true);
    if (!success) {
      return {
        success: false,
        error: isArabicClinicMode() ? 'فشل إعادة استيراد دليل الأدوية.' : 'Échec de la réimportation du catalogue.',
      };
    }
    return database.getMedicineCatalogueStats();
  });

  function getPageSizeForDimension(labelDimension) {
    if (
      labelDimension === 'A4' ||
      labelDimension === 'A4_24' ||
      labelDimension === 'A4_14'
    ) {
      return 'A4';
    } else if (labelDimension === '50x30') {
      return { width: 50000, height: 30000 };
    } else if (labelDimension === '58x40') {
      return { width: 58000, height: 40000 };
    } else if (labelDimension === '100x50') {
      return { width: 100000, height: 50000 };
    } else if (labelDimension === '88mm') {
      return { width: 88000, height: 220000 };
    } else if (labelDimension === '80mm') {
      return { width: 80000, height: 220000 };
    } else {
      // 70x40 standard
      return { width: 70000, height: 40000 };
    }
  }

  async function createIsolatedLabelWindow(htmlContent, labelDimension, windowOptions = {}) {
    let width = 700;
    let height = 400;
    if (
      labelDimension === 'A4' ||
      labelDimension === 'A4_24' ||
      labelDimension === 'A4_14'
    ) {
      width = 794;
      height = 1123;
    } else if (labelDimension === '70x40') {
      width = 700;
      height = 400;
    } else if (labelDimension === '50x30') {
      width = 500;
      height = 300;
    } else if (labelDimension === '58x40') {
      width = 580;
      height = 400;
    } else if (labelDimension === '100x50') {
      width = 1000;
      height = 500;
    } else if (labelDimension === '88mm' || labelDimension === '80mm') {
      width = 380;
      height = 800;
    }

    const printWindow = new BrowserWindow({
      show: windowOptions.show !== undefined ? windowOptions.show : false,
      width,
      height,
      title: windowOptions.title || 'TechDesk DZ',
      parent: (mainWindow && !mainWindow.isDestroyed()) ? mainWindow : undefined,
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });

    try {
      const base64Html = Buffer.from(htmlContent, 'utf8').toString('base64');
      await printWindow.loadURL(`data:text/html;charset=utf-8;base64,${base64Html}`);

      await new Promise((resolve) => {
        if (printWindow.webContents.isLoading()) {
          printWindow.webContents.once('did-finish-load', resolve);
        } else {
          resolve();
        }
      });

      // Brief pause ensuring fonts, styles and SVG paths are fully computed and laid out
      await new Promise((resolve) => setTimeout(resolve, 250));

      return printWindow;
    } catch (loadErr) {
      if (!printWindow.isDestroyed()) {
        printWindow.destroy();
      }
      throw loadErr;
    }
  }

  ipcMain.handle('app:print-labels', async (event, payload = {}) => {
    const ar = isArabicClinicMode();
    const html = payload && typeof payload === 'object' ? payload.html : null;
    const labelDimension = (payload && payload.labelDimension) || '70x40';
    const options = (payload && payload.options) || {};
    console.log('[Print IPC] app:print-labels handler invoked with isolated window for dimension:', labelDimension);

    if (!html || typeof html !== 'string') {
      console.error('[Print IPC] Missing or invalid HTML content in payload');
      return {
        success: false,
        error: ar ? 'محتوى HTML الخاص بالملصقات مفقود أو غير صالح.' : 'Contenu HTML des étiquettes manquant ou invalide.',
      };
    }

    let printWindow = null;
    try {
      const printTitle = ar ? 'طباعة الملصقات — MediFlow DZ' : 'Impression des étiquettes — MediFlow DZ';
      printWindow = await createIsolatedLabelWindow(html, labelDimension, {
        title: printTitle,
      });
      const pageSize = getPageSizeForDimension(labelDimension);

      return await new Promise((resolve) => {
        let isSettled = false;

        const safeResolve = (result) => {
          if (!isSettled) {
            isSettled = true;
            console.log('[Print IPC] Resolving structured result:', result);

            if (printWindow && !printWindow.isDestroyed()) {
              printWindow.destroy();
              printWindow = null;
            }

            resolve(result);
          }
        };

        printWindow.on('closed', () => {
          safeResolve({
            success: false,
            cancelled: true,
          });
        });

        try {
          console.log('[Print IPC] Showing and focusing isolated label window before native print dialog...');
          printWindow.setTitle(printTitle);
          printWindow.show();
          printWindow.focus();

          console.log('[Print IPC] Calling webContents.print on isolated label window with silent: false...');
          printWindow.webContents.print(
            {
              silent: false,
              printBackground: true,
              pageSize,
              ...(options || {}),
            },
            (success, failureReason) => {
              console.log('[Print IPC] webContents.print callback received:', { success, failureReason });
              if (success) {
                safeResolve({ success: true, cancelled: false });
              } else {
                const reasonStr = failureReason ? String(failureReason) : '';
                const isCancelled = Boolean(
                  reasonStr &&
                  (reasonStr.toLowerCase().includes('cancel') ||
                   reasonStr.toLowerCase().includes('abort') ||
                   reasonStr.toLowerCase().includes('dismiss'))
                );
                safeResolve({
                  success: false,
                  cancelled: isCancelled,
                  error: isCancelled
                    ? undefined
                    : (reasonStr || (ar ? 'تعذرت الطباعة عبر مشغّل الطابعة.' : "Impression non effectuée par le pilote d'impression.")),
                });
              }
            }
          );
        } catch (printErr) {
          console.error('[Print IPC] Exception during webContents.print:', printErr);
          safeResolve({ success: false, cancelled: false, error: printErr?.message || String(printErr) });
        }
      });
    } catch (err) {
      console.error('[Print IPC] Fatal exception in app:print-labels:', err);
      if (printWindow && !printWindow.isDestroyed()) {
        printWindow.destroy();
      }
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('app:export-labels-pdf', async (event, payload = {}) => {
    const ar = isArabicClinicMode();
    const html = payload && typeof payload === 'object' ? payload.html : null;
    const labelDimension = (payload && payload.labelDimension) || '70x40';
    const defaultFilename = payload && payload.defaultFilename;
    console.log('[PDF Export IPC] app:export-labels-pdf with isolated window for dimension:', labelDimension);

    if (!html || typeof html !== 'string') {
      console.error('[PDF Export IPC] Missing or invalid HTML content in payload');
      return {
        success: false,
        error: ar ? 'محتوى HTML الخاص بالملصقات مفقود أو غير صالح.' : 'Contenu HTML des étiquettes manquant ou invalide.',
      };
    }

    let printWindow = null;
    try {
      printWindow = await createIsolatedLabelWindow(html, labelDimension);

      const pageSize = getPageSizeForDimension(labelDimension);
      const isA4 = labelDimension === 'A4_24' || labelDimension === 'A4_14';

      console.log(`[PDF Export IPC] Calling printToPDF on isolated window with pageSize:`, pageSize);

      const pdfBuffer = await printWindow.webContents.printToPDF({
        printBackground: true,
        displayHeaderFooter: false,
        preferCSSPageSize: true,
        landscape: false,
        pageSize,
        margins: {
          marginType: isA4 ? 'printableArea' : 'none',
          top: 0,
          bottom: 0,
          left: 0,
          right: 0,
        },
      });

      console.log(`[PDF Export IPC] PDF buffer successfully generated (${pdfBuffer.length} bytes). Opening Save As dialog...`);

      const parentWindow = BrowserWindow.fromWebContents(event.sender) || mainWindow;
      const dateStr = new Date().toISOString().slice(0, 10);
      const filename = defaultFilename || `etiquettes-mediflow-${labelDimension}-${dateStr}.pdf`;
      const defaultDir = app.getPath('documents') || app.getPath('downloads') || app.getPath('desktop');
      const defaultPath = path.join(defaultDir, filename);

      const saveResult = await dialog.showSaveDialog(parentWindow, {
        title: ar ? 'حفظ الملصقات بصيغة PDF' : 'Enregistrer les étiquettes en PDF',
        defaultPath,
        filters: [
          { name: ar ? 'مستند PDF (*.pdf)' : 'Document PDF (*.pdf)', extensions: ['pdf'] },
          { name: ar ? 'جميع الملفات (*.*)' : 'Tous les fichiers (*.*)', extensions: ['*'] },
        ],
      });

      if (saveResult.canceled || !saveResult.filePath) {
        console.log('[PDF Export IPC] Save As dialog was canceled by user.');
        return { success: false, cancelled: true };
      }

      const destinationPath = saveResult.filePath;
      await fs.promises.writeFile(destinationPath, pdfBuffer);
      console.log(`[PDF Export IPC] PDF written to disk at: ${destinationPath}`);

      // Open the resulting file for preview using the operating system's default PDF viewer
      try {
        console.log('[PDF Export IPC] Launching default OS viewer via shell.openPath...');
        await shell.openPath(destinationPath);
      } catch (openErr) {
        console.warn('[PDF Export IPC] Non-blocking warning while opening default viewer:', openErr);
      }

      return {
        success: true,
        filePath: destinationPath,
      };
    } catch (err) {
      console.error('[PDF Export IPC] Exception in app:export-labels-pdf:', err);
      return { success: false, error: err?.message || String(err) };
    } finally {
      if (printWindow && !printWindow.isDestroyed()) {
        printWindow.destroy();
        printWindow = null;
      }
    }
  });

  ipcMain.handle('app:get-printers', async () => {
    try {
      const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
      if (!win) return { success: true, printers: [] };
      const printers = await win.webContents.getPrintersAsync();
      return { success: true, printers };
    } catch (err) {
      return { success: false, error: err?.message || String(err), printers: [] };
    }
  });

  function detectDirectReceiptFormat(printer) {
    if (!printer) return null;

    const options = printer.options || {};

    // Prefer actual paper-width metadata when the printer driver exposes it.
    const widthCandidates = [
      options.mediaSize?.width,
      options.mediaSize?.width_microns,
      options.mediaSize?.widthMicrons,
      options.paperSize?.width,
      options.media_width,
      options.paper_width,
    ]
      .map(Number)
      .filter((width) => Number.isFinite(width) && width > 0);

    for (const width of widthCandidates) {
      const widthMm = width > 1000 ? width / 1000 : width;

      // Only recognize the supported widths.
      if (widthMm >= 75 && widthMm <= 85) {
        return '80mm';
      }

      // Never silently treat 58 mm or 88 mm paper as 80 mm.
      if (
        (widthMm >= 55 && widthMm <= 65) ||
        (widthMm >= 86 && widthMm <= 95)
      ) {
        return null;
      }

      if (widthMm >= 190 && widthMm <= 220) {
        return 'A4';
      }
    }

    const descriptor = [
      printer.name,
      printer.displayName,
      printer.description,
      typeof options === 'string' ? options : JSON.stringify(options),
    ]
      .filter(Boolean)
      .join(' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

    // Explicit narrow-roll identifiers must not be misclassified as 80 mm.
    if (
      /\b58\s?mm\b|\b58\s?x\s?\d+\b|\b88\s?mm\b|\b88\s?x\s?\d+\b/.test(
        descriptor
      )
    ) {
      return null;
    }

    // Explicit paper width.
    if (
      /\b80\s?mm\b|\b80\s?x\s?\d+\b/.test(descriptor)
    ) {
      return '80mm';
    }

    // Recognized 80 mm model families; do not classify an entire brand.
    if (
      /\b(xp[-\s]?80|xp[-\s]?q200|rp[-\s]?80|zj[-\s]?80|tm[-\s]?t20|tm[-\s]?t88|srp[-\s]?350|srp[-\s]?330)\b/.test(
        descriptor
      )
    ) {
      return '80mm';
    }

    // Recognize clear A4/office-printer identifiers.
    if (
      /\ba4\b|210\s?x\s?297|iso[_\s-]?a4|laserjet|deskjet|officejet|pixma|imageclass|workcentre|bizhub|kyocera|ecotank|workforce|inkjet|laser printer|office printer/.test(
        descriptor
      )
    ) {
      return 'A4';
    }

    // Unknown printer or unknown paper width: let the existing preview
    // ask the user to choose A4 or 80 mm instead of guessing.
    return null;
  }

  ipcMain.handle('app:print-receipt-direct', async (event, payload = {}) => {
    const html80mm =
      payload && typeof payload === 'object'
        ? payload.html80mm || payload.html
        : null;

    const htmlA4 =
      payload && typeof payload === 'object'
        ? payload.htmlA4
        : null;

    const requestedPrinter =
      payload && typeof payload === 'object'
        ? payload.printerName
        : null;

    if (
      typeof html80mm !== 'string' ||
      !html80mm.trim() ||
      typeof htmlA4 !== 'string' ||
      !htmlA4.trim()
    ) {
      return {
        success: false,
        error: 'Les documents A4 et 80 mm sont nécessaires pour choisir le bon format.',
      };
    }

    let printWindow = null;

    try {
      const win =
        mainWindow && !mainWindow.isDestroyed()
          ? mainWindow
          : null;

      if (!win) {
        return {
          success: false,
          error: 'La fenêtre principale est indisponible.',
        };
      }

      const printers = await win.webContents.getPrintersAsync();

      const virtualNames = [
        'microsoft print to pdf',
        'onenote',
        'fax',
        'pdf creator',
        'adobe pdf',
        'xps document writer',
      ];

      const physicalPrinters = printers.filter(
        (printer) =>
          !virtualNames.some((name) =>
            String(printer.name || '').toLowerCase().includes(name)
          )
      );

      let targetPrinter = null;

      if (requestedPrinter) {
        targetPrinter =
          physicalPrinters.find(
            (printer) =>
              String(printer.name || '').toLowerCase() ===
              String(requestedPrinter).toLowerCase()
          ) || null;

        if (!targetPrinter) {
          return {
            success: false,
            error: 'L’imprimante sélectionnée est introuvable ou indisponible.',
          };
        }
      } else {
        // Respect the Windows default physical printer first.
        targetPrinter =
          physicalPrinters.find((printer) => printer.isDefault) || null;

        if (!targetPrinter && physicalPrinters.length === 1) {
          targetPrinter = physicalPrinters[0];
        }

        if (!targetPrinter) {
          const thermalCandidates = physicalPrinters.filter(
            (printer) => detectDirectReceiptFormat(printer) === '80mm'
          );

          if (thermalCandidates.length === 1) {
            targetPrinter = thermalCandidates[0];
          }
        }

        if (!targetPrinter) {
          return {
            success: false,
            formatUnknown: true,
            error:
              'Impossible de déterminer quelle imprimante physique utiliser. Définissez votre imprimante dans Windows ou sélectionnez le format dans l’aperçu.',
          };
        }
      }

      const format = detectDirectReceiptFormat(targetPrinter);

      if (!format) {
        return {
          success: false,
          formatUnknown: true,
          printerName: targetPrinter.name,
          error:
            'Le type de papier de cette imprimante n’est pas identifiable. Choisissez A4 ou 80 mm dans l’aperçu.',
        };
      }

      const selectedHtml = format === 'A4' ? htmlA4 : html80mm;

      printWindow = await createIsolatedLabelWindow(
        selectedHtml,
        format === 'A4' ? 'A4' : '80mm'
      );

      let thermalPageHeightMicrons = null;

      if (format === '80mm') {
        const contentHeightPx =
          await printWindow.webContents.executeJavaScript(`
            (() => {
              const body = document.body;
              if (!body) return 250;

              return Math.max(
                body.scrollHeight || 0,
                Math.ceil(body.getBoundingClientRect().height) || 0,
                250
              );
            })()
          `);

        // CSS pixels to microns: 25,400 / 96.
        // Add a small allowance for receipt bottom spacing.
        thermalPageHeightMicrons = Math.min(
          1000000,
          Math.max(
            60000,
            Math.ceil(contentHeightPx * (25400 / 96) + 3000)
          )
        );
      }

      console.log(
        `[Direct Print] Printer="${targetPrinter.name}", format="${format}"`
      );

      return await new Promise((resolve) => {
        let settled = false;

        const timeout = setTimeout(() => {
          if (settled) return;
          settled = true;

          if (printWindow && !printWindow.isDestroyed()) {
            printWindow.destroy();
          }

          resolve({
            success: false,
            error: 'Délai d’attente dépassé pendant l’impression.',
            printerName: targetPrinter.name,
            format,
          });
        }, 15000);

        const finish = (result) => {
          if (settled) return;

          settled = true;
          clearTimeout(timeout);

          if (printWindow && !printWindow.isDestroyed()) {
            printWindow.destroy();
          }

          resolve(result);
        };

        try {
          printWindow.webContents.print(
            {
              silent: true,
              printBackground: true,
              deviceName: targetPrinter.name,
              margins: { marginType: 'none' },
              pageSize:
                format === 'A4'
                  ? 'A4'
                  : {
                      width: 80000,
                      height: thermalPageHeightMicrons,
                    },
            },
            (success, failureReason) => {
              if (!success) {
                finish({
                  success: false,
                  printerName: targetPrinter.name,
                  format,
                  error:
                    failureReason ||
                    `Échec de l’impression sur "${targetPrinter.name}".`,
                });
                return;
              }

              finish({
                success: true,
                printerName: targetPrinter.name,
                format,
              });
            }
          );
        } catch (error) {
          finish({
            success: false,
            printerName: targetPrinter.name,
            format,
            error: error?.message || String(error),
          });
        }
      });
    } catch (error) {
      console.error('[Direct Print IPC] Error:', error);

      if (printWindow && !printWindow.isDestroyed()) {
        printWindow.destroy();
      }

      return {
        success: false,
        error: error?.message || String(error),
      };
    }
  });

  ipcMain.handle('scanner:status', async () => {
    try {
      const isPackaged = Boolean(app.isPackaged);
      const isRunning = Boolean(scannerServer && scannerServer.listening);
      return {
        success: true,
        isElectron: true,
        isPackaged,
        isRunning,
        port: activeScannerPort,
      };
    } catch (err) {
      return {
        success: false,
        isElectron: true,
        isPackaged: Boolean(app.isPackaged),
        isRunning: false,
        error: err?.message || String(err),
      };
    }
  });

  ipcMain.handle('usb-scanner:status', async () => {
    try {
      let scannerApi = null;
      try {
        scannerApi = require('./scanner-api.cjs');
      } catch (e) {}
      if (scannerApi && typeof scannerApi.getUsbTetherDiagnostics === 'function') {
        const diag = scannerApi.getUsbTetherDiagnostics(activeScannerPort);
        return {
          success: true,
          isElectron: true,
          isPackaged: Boolean(app.isPackaged),
          isRunning: Boolean(scannerServer && scannerServer.listening),
          port: activeScannerPort,
          ...diag,
        };
      }
      return {
        success: false,
        isElectron: true,
        error: 'Scanner API bundle unavailable',
      };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('usb-scanner:pairing-code', async () => {
    try {
      const scannerApi = require('./scanner-api.cjs');
      if (scannerApi && typeof scannerApi.generatePairingCode === 'function') {
        return scannerApi.generatePairingCode();
      }
      return { success: false, error: isArabicClinicMode() ? 'الوحدة غير متوفرة.' : 'Module non disponible' };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('usb-scanner:revoke', async (_event, deviceId) => {
    try {
      const scannerApi = require('./scanner-api.cjs');
      if (scannerApi && typeof scannerApi.revokeDevice === 'function') {
        const ok = scannerApi.revokeDevice(deviceId);
        return { success: ok };
      }
      return { success: false, error: isArabicClinicMode() ? 'الوحدة غير متوفرة.' : 'Module non disponible' };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('usb-scanner:context', async (_event, context) => {
    try {
      const scannerApi = require('./scanner-api.cjs');
      if (scannerApi && typeof scannerApi.setActiveContext === 'function') {
        scannerApi.setActiveContext(context);
        return { success: true, activeContext: scannerApi.getActiveContext() };
      }
      return { success: false, error: isArabicClinicMode() ? 'الوحدة غير متوفرة.' : 'Module non disponible' };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('product-image:save', async (_event, { base64Data, originalName }) => {
    try {
      const userDataDir = app.getPath('userData');
      const imagesDir = path.join(userDataDir, 'product-images');
      if (!fs.existsSync(imagesDir)) {
        fs.mkdirSync(imagesDir, { recursive: true });
      }
      const ext = path.extname(originalName || '.jpg') || '.jpg';
      const filename = `img_${Date.now()}_${Math.floor(Math.random() * 10000)}${ext}`;
      const targetPath = path.join(imagesDir, filename);

      const base64Clean = base64Data.replace(/^data:image\/\w+;base64,/, '');
      const buffer = Buffer.from(base64Clean, 'base64');
      fs.writeFileSync(targetPath, buffer);
      return {
        success: true,
        path: `file://${targetPath.replace(/\\/g, '/')}`,
        relativePath: `product-images/${filename}`,
      };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('product-image:delete', async (_event, imagePath) => {
    try {
      if (!imagePath || imagePath.startsWith('data:')) return { success: true };
      const userDataDir = app.getPath('userData');
      let fullPath = imagePath;
      if (imagePath.startsWith('file://')) {
        fullPath = imagePath.replace('file://', '');
      } else if (!path.isAbsolute(imagePath)) {
        fullPath = path.join(userDataDir, imagePath);
      }
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('cabinet-logo:save', async (_event, { base64Data, originalName }) => {
    try {
      if (!base64Data || typeof base64Data !== 'string') {
        return { success: false, error: isArabicClinicMode() ? 'بيانات الصورة غير صالحة.' : "Données d'image invalides." };
      }
      const userDataDir = app.getPath('userData');
      const brandingDir = path.join(userDataDir, 'branding');
      if (!fs.existsSync(brandingDir)) {
        fs.mkdirSync(brandingDir, { recursive: true });
      }

      // Determine extension securely
      let ext = '.png';
      if (originalName) {
        const rawExt = path.extname(originalName).toLowerCase();
        if (['.png', '.jpg', '.jpeg', '.webp', '.svg'].includes(rawExt)) {
          ext = rawExt;
        }
      }
      if (base64Data.startsWith('data:image/svg+xml')) ext = '.svg';
      else if (base64Data.startsWith('data:image/webp')) ext = '.webp';
      else if (base64Data.startsWith('data:image/jpeg') || base64Data.startsWith('data:image/jpg')) ext = '.jpg';
      else if (base64Data.startsWith('data:image/png')) ext = '.png';

      const filename = `cabinet_logo_${Date.now()}_${Math.floor(Math.random() * 10000)}${ext}`;
      const targetPath = path.join(brandingDir, filename);

      const base64Clean = base64Data.replace(/^data:image\/[\w+.-]+;base64,/, '');
      const buffer = Buffer.from(base64Clean, 'base64');
      fs.writeFileSync(targetPath, buffer);

      const fileUrl = `file://${targetPath.replace(/\\/g, '/')}`;
      return {
        success: true,
        path: fileUrl,
        relativePath: `branding/${filename}`,
      };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('cabinet-logo:delete', async (_event, logoPath) => {
    try {
      if (!logoPath || logoPath.startsWith('data:')) return { success: true };
      const userDataDir = app.getPath('userData');
      let fullPath = logoPath;
      if (logoPath.startsWith('file://')) {
        fullPath = logoPath.replace('file://', '');
      } else if (!path.isAbsolute(logoPath)) {
        fullPath = path.join(userDataDir, logoPath);
      }
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
      return { success: true };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  // Licensing Helpers & IPC Registration
  const WORKER_LICENSE_API =
    process.env.MEDIFLOW_WORKER_API ||
    process.env.WORKER_LICENSE_API ||
    process.env.MEDIFLOW_LICENSE_API_URL ||
    'https://techdesk-license-api.ahmedmeraimi685.workers.dev';
  const OFFLINE_GRACE_MS = 24 * 60 * 60 * 1000; // 24 hours

  function isLocalTestLicenseEnv() {
    if (process.env.MEDIFLOW_FORCE_REMOTE_WORKER_VERIFY === '1') return false;
    return (
      process.env.NODE_ENV === 'test' ||
      Boolean(process.env.VITEST) ||
      process.env.MEDIFLOW_IS_TEST_ENV === '1'
    );
  }

  function isValidLocalTestKeyFormat(licenseKey) {
    const k = String(licenseKey || '').trim().toUpperCase();
    if (!k.startsWith('MEDI-') && !k.startsWith('TEST-')) return false;
    if (
      k.includes('INVALID') ||
      k.includes('FAKE') ||
      k.includes('EXPIRED') ||
      k.includes('REVOKED') ||
      k.includes('BAD')
    ) {
      return false;
    }
    return true;
  }

  // Note: Device identification relies on a persistent installation identifier stored in user-data directory.
  // Copied application data or a modified executable can weaken installation-based device binding;
  // this is an architectural trade-off and not an absolute anti-piracy protection.
  function parseExpiryTimestamp(expiresAt) {
    if (!expiresAt) return null;
    let s = String(expiresAt).trim();
    if (!s) return null;
    if (/^\d{4}-\d{2}-\d{2}[\sT]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
      s = s.replace(' ', 'T') + 'Z';
    } else if (s.includes(' ') && !s.endsWith('Z') && !/[+\-]\d{2}:?\d{2}$/.test(s)) {
      s = s.replace(' ', 'T') + 'Z';
    }
    const ms = Date.parse(s);
    return Number.isNaN(ms) ? null : ms;
  }

  function getLicenseFilePath() {
    const userDataDir = app.getPath('userData');
    if (!fs.existsSync(userDataDir)) {
      fs.mkdirSync(userDataDir, { recursive: true });
    }
    return path.join(userDataDir, 'license-config.json');
  }

  function getOrCreateDeviceId() {
    const licenseFile = getLicenseFilePath();
    let config = {};
    if (fs.existsSync(licenseFile)) {
      try {
        config = JSON.parse(fs.readFileSync(licenseFile, 'utf8'));
      } catch (e) {
        config = {};
      }
    }

    if (
      !config.deviceId ||
      typeof config.deviceId !== 'string' ||
      !config.deviceId.trim() ||
      config.deviceId.trim() === 'DEV-LOCAL-01'
    ) {
      const randomUuid = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(16).toString('hex');
      config.deviceId = `TECHDESK-DZ-${randomUuid}`;
      try {
        fs.writeFileSync(licenseFile, JSON.stringify(config, null, 2), 'utf8');
      } catch (e) {
        console.warn('[License] Could not write new device ID to file:', e);
      }
    }
    return config.deviceId;
  }

  function readStoredLicenseConfig() {
    const licenseFile = getLicenseFilePath();
    if (!fs.existsSync(licenseFile)) return null;
    try {
      const raw = fs.readFileSync(licenseFile, 'utf8');
      const parsed = JSON.parse(raw);

      if (parsed && parsed.licenseCleared === true) {
        return {
          deviceId: parsed.deviceId || getOrCreateDeviceId(),
          licenseCleared: true,
          clearedAt: parsed.clearedAt || null,
        };
      }

      if (parsed.encryptedData && safeStorage && safeStorage.isEncryptionAvailable()) {
        try {
          const decryptedStr = safeStorage.decryptString(Buffer.from(parsed.encryptedData, 'base64'));
          const decryptedObj = JSON.parse(decryptedStr);
          return { ...parsed, ...decryptedObj };
        } catch (decErr) {
          console.warn('[License] Error decrypting stored license via safeStorage:', decErr);
        }
      }
      return parsed;
    } catch (e) {
      console.warn('[License] Error reading stored license config:', e);
      return null;
    }
  }

  function saveLicenseConfig(data) {
    const licenseFile = getLicenseFilePath();
    let existing = {};
    if (fs.existsSync(licenseFile)) {
      try {
        existing = JSON.parse(fs.readFileSync(licenseFile, 'utf8'));
      } catch (e) {}
    }

    const updated = {
      ...existing,
      deviceId: existing.deviceId || getOrCreateDeviceId(),
      licenseKey: data.licenseKey,
      licenseType: data.licenseType,
      status: data.status,
      activatedAt: data.activatedAt,
      expiresAt: data.expiresAt !== undefined ? data.expiresAt : null,
      lastVerifiedAt: data.lastVerifiedAt || Date.now(),
      licenseCleared: false,
    };
    if (data.pendingSetupToken === null) {
      delete updated.pendingSetupToken;
    } else if (typeof data.pendingSetupToken === 'string' && data.pendingSetupToken.trim()) {
      updated.pendingSetupToken = data.pendingSetupToken.trim();
    }
    delete updated.clearedAt;

    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      try {
        const sensitivePayload = JSON.stringify({
          licenseKey: updated.licenseKey,
          licenseType: updated.licenseType,
          status: updated.status,
          activatedAt: updated.activatedAt,
          expiresAt: updated.expiresAt,
          lastVerifiedAt: updated.lastVerifiedAt,
        });
        const encryptedBuf = safeStorage.encryptString(sensitivePayload);
        updated.encryptedData = encryptedBuf.toString('base64');
      } catch (encErr) {
        console.warn('[License] Could not encrypt license payload via safeStorage:', encErr);
      }
    }

    fs.writeFileSync(licenseFile, JSON.stringify(updated, null, 2), 'utf8');
    return updated;
  }

  ipcMain.handle('license:get-device-id', async () => {
    return { success: true, deviceId: getOrCreateDeviceId() };
  });

  ipcMain.handle('license:get-stored', async () => {
    const config = readStoredLicenseConfig();
    if (!config || config.licenseCleared === true || !config.licenseKey) {
      return { success: true, licenseData: null };
    }
    return { success: true, licenseData: config };
  });

  ipcMain.handle('license:save-stored', async (_event, payload) => {
    try {
      const saved = saveLicenseConfig(payload);
      return { success: true, licenseData: saved };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('license:clear-stored', async () => {
    try {
      const deviceId = getOrCreateDeviceId();
      const licenseFile = getLicenseFilePath();
      const clearedState = {
        deviceId,
        licenseCleared: true,
        clearedAt: new Date().toISOString(),
      };
      fs.writeFileSync(licenseFile, JSON.stringify(clearedState, null, 2), 'utf8');
      offlineAuth.invalidateAllOfflineCredentials({ database });
      clearAuthenticatedSession();
      return { success: true, deviceId };
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle('license:activate', async (_event, { licenseKey, deviceName }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { valid: false, error: modeInfo.configError };
    }

    try {
      const ar = isArabicClinicMode();
      const deviceId = getOrCreateDeviceId();
      const cleanKey = String(licenseKey || '').trim().toUpperCase();
      if (!cleanKey) {
        return { valid: false, error: ar ? 'يرجى إدخال مفتاح الترخيص.' : 'Veuillez saisir une clé de licence.' };
      }

      if (database.isDeviceRevoked(deviceId)) {
        return {
          valid: false,
          isRevoked: true,
          error: ar ? 'تم إلغاء صلاحية هذا الجهاز من قِبل مدير العيادة.' : "Cet appareil a été révoqué par l'administrateur de la clinique.",
        };
      }

      // Remote Clinic Mode: activate through central Express server -> Worker
      if (modeInfo.isRemote) {
        const client = getAppSyncClient();
        const res = await client.activateLicense(cleanKey, deviceName);
        if (!res || !res.valid) {
          return {
            valid: false,
            isRevoked: Boolean(res?.isRevoked),
            isUnavailable: Boolean(res?.isUnavailable),
            isOfflineGraceExpired: Boolean(res?.isOfflineGraceExpired),
            isDifferentClinicConflict: Boolean(res?.isDifferentClinicConflict),
            isDeviceLimitReached: Boolean(res?.isDeviceLimitReached),
            maxDevices: res?.maxDevices ?? undefined,
            activeDevices: res?.activeDevices ?? undefined,
            error: res?.error || (ar ? 'فشل التحقق من صلاحية الترخيص.' : 'Échec de validation de la licence.'),
          };
        }

        if (res.licenseData) {
          saveLicenseConfig({
            ...res.licenseData,
            pendingSetupToken: res.setupAuthorizationToken || null,
          });
        }

        return res;
      }

      // Local Mode: validate directly against Cloudflare License Worker (no CentralBackend)
      let json = null;
      let httpStatus = 200;
      if (isLocalTestLicenseEnv()) {
        if (process.env.MEDIFLOW_TEST_WORKER_STATE === 'unavailable') {
          return {
            valid: false,
            isUnavailable: true,
            error: ar ? 'خدمة التحقق من التراخيص غير متاحة مؤقتاً.' : 'Le serveur de validation des licences est temporairement inaccessible.',
          };
        }
        if (isValidLocalTestKeyFormat(cleanKey)) {
          json = { valid: true, licenseType: 'lifetime', status: 'active' };
        } else {
          json = { valid: false, error: ar ? 'مفتاح الترخيص غير صالح أو منتهي.' : 'Clé de licence invalide, expirée ou révoquée.' };
          httpStatus = 403;
        }
      } else {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);
          const res = await fetch(`${WORKER_LICENSE_API}/activate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ licenseKey: cleanKey, deviceId }),
            signal: controller.signal,
          }).finally(() => clearTimeout(timeoutId));
          httpStatus = res.status;
          json = await res.json().catch(() => null);
        } catch {
          return {
            valid: false,
            isUnavailable: true,
            error: ar ? 'خدمة التحقق من التراخيص غير متاحة مؤقتاً.' : 'Le serveur de validation des licences est temporairement inaccessible.',
          };
        }
      }

      if (httpStatus >= 500 || !json || typeof json.valid !== 'boolean') {
        return {
          valid: false,
          isUnavailable: true,
          error: json?.error || (ar ? 'خدمة التحقق من التراخيص غير متاحة مؤقتاً.' : 'Service de licence temporairement inaccessible.'),
        };
      }

      if (json.valid !== true) {
        return {
          valid: false,
          isUnavailable: false,
          isDeviceLimitReached: Boolean(json?.isDeviceLimitReached),
          maxDevices: json?.maxDevices ?? undefined,
          activeDevices: json?.activeDevices ?? undefined,
          error: json?.error || (ar ? 'مفتاح الترخيص غير صالح أو منتهي.' : 'Clé de licence invalide, expirée ou révoquée.'),
        };
      }

      const licenseData = saveLicenseConfig({
        licenseKey: cleanKey,
        licenseType: json.licenseType || json.type || null,
        status: json.status || 'active',
        activatedAt: json.activatedAt || new Date().toISOString(),
        expiresAt: json.expiresAt !== undefined ? json.expiresAt : (json.expiryDate ?? null),
        lastVerifiedAt: Date.now(),
        pendingSetupToken: null,
      });

      const setupStatus = auth.checkSetupStatus();
      return {
        success: true,
        valid: true,
        isNewClinic: !setupStatus.isSetupComplete,
        isExistingClinic: Boolean(setupStatus.isSetupComplete),
        requiresClinicSetup: !setupStatus.isSetupComplete,
        licenseData,
        response: json,
      };
    } catch (err) {
      if (modeInfo.isRemote) {
        return { valid: false, isUnavailable: true, error: formatCentralServerError(err) };
      }
      return {
        valid: false,
        error: err?.message || (isArabicClinicMode() ? 'حدث خطأ أثناء تفعيل الترخيص.' : "Erreur lors de l'activation de la licence."),
      };
    }
  });

  ipcMain.handle('license:verify', async (_event) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { valid: false, error: modeInfo.configError };
    }

    const ar = isArabicClinicMode();
    const deviceId = getOrCreateDeviceId();
    const stored = readStoredLicenseConfig();

    if (!stored || stored.licenseCleared === true || !stored.licenseKey) {
      return {
        valid: false,
        error: ar ? 'لا يوجد ترخيص نشط مسجل على هذا الجهاز.' : 'Aucune licence active enregistrée sur cet appareil.',
      };
    }

    if (database.isDeviceRevoked(deviceId)) {
      return {
        valid: false,
        isRevoked: true,
        error: ar ? 'تم إلغاء صلاحية هذا الجهاز من قِبل مدير العيادة.' : "Cet appareil a été révoqué par l'administrateur de la clinique.",
      };
    }

    // Remote Mode: Verify strictly through Central Backend -> Worker /verify
    if (modeInfo.isRemote) {
      try {
        const client = getAppSyncClient();
        const res = await client.verifyLicense(stored.licenseKey, stored.lastVerifiedAt);

        if (!res || !res.valid) {
          return {
            valid: false,
            isRevoked: Boolean(res?.isRevoked),
            isUnavailable: Boolean(res?.isUnavailable),
            isOfflineGraceExpired: Boolean(res?.isOfflineGraceExpired),
            isDeviceLimitReached: Boolean(res?.isDeviceLimitReached),
            maxDevices: res?.maxDevices ?? undefined,
            activeDevices: res?.activeDevices ?? undefined,
            error: res?.error || (ar ? 'الترخيص غير صالح أو تم إلغاؤه.' : 'Licence invalide ou révoquée.'),
          };
        }

        const updated = res.licenseData
          ? saveLicenseConfig({
              ...stored,
              ...res.licenseData,
              pendingSetupToken: res.requiresClinicSetup
                ? res.setupAuthorizationToken || stored.pendingSetupToken || null
                : null,
            })
          : stored;

        const localClinic = typeof database.getClinicByLicenseKey === 'function'
          ? database.getClinicByLicenseKey(stored.licenseKey)
          : null;
        const setupStatus = auth.checkSetupStatus();
        const isLocalHydrated = Boolean(localClinic && setupStatus.isSetupComplete);

        if (res.isExistingClinic && (res.requiresEmployeeLogin || !isLocalHydrated)) {
          return {
            ...res,
            valid: true,
            isExistingClinic: true,
            isNewClinic: false,
            requiresClinicSetup: false,
            requiresEmployeeLogin: true,
            licenseData: updated,
          };
        }

        return {
          ...res,
          valid: true,
          licenseData: updated,
        };
      } catch (err) {
        // Transient Central Server connection failure: strictly check local device + 24h offline grace (never grant to unhydrated/unregistered device)
        const localClinic = typeof database.getClinicByLicenseKey === 'function'
          ? database.getClinicByLicenseKey(stored.licenseKey)
          : null;
        const setupStatus = auth.checkSetupStatus();
        if (localClinic && setupStatus.isSetupComplete) {
          if (stored.licenseType !== 'lifetime' && stored.expiresAt) {
            const expiryMs = parseExpiryTimestamp(stored.expiresAt);
            if (expiryMs !== null && Date.now() > expiryMs) {
              return { valid: false, error: ar ? 'انتهت صلاحية هذا الترخيص.' : 'Cette licence a expiré.' };
            }
          }
          const elapsed = Date.now() - (stored.lastVerifiedAt || 0);
          if (elapsed <= OFFLINE_GRACE_MS) {
            return {
              valid: true,
              isOfflineGrace: true,
              isExistingClinic: true,
              licenseData: stored,
            };
          }
          return {
            valid: false,
            isOfflineGraceExpired: true,
            error: ar
              ? 'تم تجاوز مهلة العمل دون اتصال (24 ساعة). يرجى الاتصال بالإنترنت للتحقق من الترخيص.'
              : 'Période de grâce hors-ligne (24h) dépassée. Veuillez vous connecter à Internet pour vérifier votre licence.',
          };
        }

        return {
          valid: false,
          isUnavailable: true,
          error: formatCentralServerError(err),
        };
      }
    }

    // Local Mode verification directly against Cloudflare Worker (supports test environment & 24h offline grace)
    try {
      if (isLocalTestLicenseEnv()) {
        if (process.env.MEDIFLOW_TEST_WORKER_STATE === 'unavailable') {
          throw new Error('Simulated Worker unavailable');
        }
        if (!isValidLocalTestKeyFormat(stored.licenseKey)) {
          return {
            valid: false,
            error: ar ? 'الترخيص غير صالح أو تم إلغاؤه.' : 'Licence invalide ou révoquée.',
          };
        }
        const updated = saveLicenseConfig({
          ...stored,
          licenseType: stored.licenseType || 'lifetime',
          status: 'active',
          lastVerifiedAt: Date.now(),
        });
        return { valid: true, licenseData: updated };
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const res = await fetch(`${WORKER_LICENSE_API}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: stored.licenseKey, deviceId }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeoutId));

      const json = await res.json().catch(() => null);

      if (res.ok && json && json.valid === true) {
        const updated = saveLicenseConfig({
          ...stored,
          licenseType: json.licenseType || stored.licenseType,
          status: json.status || stored.status,
          activatedAt: json.activatedAt || stored.activatedAt,
          expiresAt: json.expiresAt !== undefined ? json.expiresAt : (stored.expiresAt || null),
          lastVerifiedAt: Date.now(),
        });
        return { valid: true, licenseData: updated, response: json };
      }

      // Explicit rejection (HTTP 4xx or json.valid === false) MUST NEVER be bypassed
      if ((res.status >= 400 && res.status < 500) || (json && json.valid === false)) {
        return {
          valid: false,
          isDeviceLimitReached: Boolean(json?.isDeviceLimitReached),
          maxDevices: json?.maxDevices ?? undefined,
          activeDevices: json?.activeDevices ?? undefined,
          error: json?.error || (ar ? 'الترخيص غير صالح أو تم إلغاؤه.' : 'Licence invalide ou révoquée.'),
        };
      }

      throw new Error(`HTTP ${res.status}`);
    } catch (netErr) {
      if (stored.licenseType !== 'lifetime' && stored.expiresAt) {
        const expiryMs = parseExpiryTimestamp(stored.expiresAt);
        if (expiryMs !== null && Date.now() > expiryMs) {
          return { valid: false, error: ar ? 'انتهت الفترة التجريبية الخاصة بك.' : "Votre période d'essai a expiré." };
        }
      }

      const elapsed = Date.now() - (stored.lastVerifiedAt || 0);
      if (elapsed <= OFFLINE_GRACE_MS) {
        return { valid: true, isOfflineGrace: true, licenseData: stored };
      } else {
        return {
          valid: false,
          isOfflineGraceExpired: true,
          error: ar
            ? 'تم تجاوز مهلة العمل دون اتصال (24 ساعة). يرجى الاتصال بالإنترنت للتحقق من الترخيص.'
            : 'Période de grâce hors-ligne (24h) dépassée. Veuillez vous connecter à Internet pour vérifier votre licence.',
        };
      }
    }
  });

  // Clinic Multi-Device IPC Handlers
  ipcMain.handle('clinic:authorize-device', async (_event, payload) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }

    const devId = payload.deviceId || getOrCreateDeviceId();
    if (!modeInfo.isRemote) {
      return auth.authorizeClinicDevice({ ...payload, deviceId: devId });
    }

    try {
      const client = getAppSyncClient();
      const res = await client.authorizeDevice({ ...payload, deviceId: devId });
      if (res.success) {
        const mustChange = Boolean(res.mustChangePassword || res.user?.mustChangePassword);
        const resolvedKey = payload.licenseKey || res.clinic?.licenseKey;
        if (resolvedKey) {
          const existingStored = readStoredLicenseConfig() || {};
          saveLicenseConfig({
            licenseKey: resolvedKey,
            licenseType: res.licenseData?.licenseType || existingStored.licenseType || null,
            status: res.licenseData?.status || existingStored.status || 'active',
            activatedAt: res.licenseData?.activatedAt || existingStored.activatedAt || new Date().toISOString(),
            expiresAt: res.licenseData?.expiresAt !== undefined ? res.licenseData.expiresAt : (existingStored.expiresAt || null),
            lastVerifiedAt: Date.now(),
            pendingSetupToken: null,
          });
        }
        const resolvedClinicId =
          res.clinic?.id || res.session?.clinicId || res.user?.clinicId || resolveClinicIdForOffline(resolvedKey);
        reconcileOfflineCredentialsSafe(res.databaseData || database.getDatabase()?.data, resolvedClinicId);

        if (mustChange) {
          offlineAuth.invalidateOfflineCredential({
            clinicId: resolvedClinicId,
            memberId: res.user?.id || res.session?.userId || null,
            username: payload.username,
            database,
          });
        } else if (res.token) {
          setAuthenticatedSession(res.token, {
            user: res.user || res.session,
            clinic: res.clinic,
            licenseKey: resolvedKey || null,
          });
          if (payload.password) {
            offlineAuth.saveOfflineCredentialOnOnlineLogin({
              clinicId: resolvedClinicId,
              memberId: res.user?.id || res.session?.userId || activeSessionActor?.id,
              username: res.user?.username || res.session?.username || payload.username,
              displayName: res.user?.displayName || res.session?.displayName || payload.username,
              role: res.user?.role || res.session?.role || activeSessionActor?.role,
              permissions: res.user?.permissions || res.session?.permissions,
              customPermissions: res.user?.customPermissions ?? res.session?.customPermissions ?? null,
              isActive: res.user?.isActive !== false,
              mustChangePassword: false,
              password: payload.password,
              deviceId: devId,
              licenseData: res.licenseData || readStoredLicenseConfig(),
              database,
              safeStorage,
            });
          }
        }
      } else if (res?.isRevoked || [401, 403, 404].includes(Number(res?.statusCode))) {
        const clinicId = resolveClinicIdForOffline(payload.licenseKey);
        if (res?.isRevoked && /appareil|device|poste|جهاز/i.test(String(res?.error || ''))) {
          offlineAuth.invalidateAllOfflineCredentials({ clinicId, database });
        } else {
          offlineAuth.invalidateOfflineCredential({ clinicId, username: payload.username, database });
        }
      }
      return res;
    } catch (err) {
      return { success: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('clinic:get-devices', async (_event, token) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError, devices: [] };
    }
    if (!modeInfo.isRemote) {
      return auth.getClinicDevices(token);
    }
    try {
      const client = getAppSyncClient();
      const effectiveToken = token || activeClientSessionToken;
      return await client.getDevices(effectiveToken);
    } catch (err) {
      return { success: false, error: formatCentralServerError(err), devices: [] };
    }
  });

  ipcMain.handle('clinic:revoke-device', async (_event, { token, deviceId }) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return auth.revokeClinicDevice(token, deviceId);
    }
    try {
      const client = getAppSyncClient();
      const effectiveToken = token || activeClientSessionToken;
      return await client.revokeDevice(effectiveToken, deviceId);
    } catch (err) {
      return { success: false, error: formatCentralServerError(err) };
    }
  });

  ipcMain.handle('clinic:get-info', async (_event, licenseKey) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, clinic: null, error: modeInfo.configError };
    }

    if (modeInfo.isRemote) {
      try {
        const client = getAppSyncClient();
        return await client.getClinicInfo(licenseKey);
      } catch (err) {
        return { success: false, clinic: null, error: formatCentralServerError(err) };
      }
    }

    const clinic = auth.getClinicByLicenseKey(licenseKey);
    return { success: true, clinic };
  });

  ipcMain.handle('clinic:get-sync-status', async () => {
    return buildSyncStatusSnapshot();
  });

  ipcMain.handle('clinic:flush-pending-sync', async () => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }
    if (!modeInfo.isRemote) {
      return { success: true, flushedCount: 0, remainingCount: 0 };
    }
    if (isOfflineAuthenticated()) {
      const msg = isArabicClinicMode()
        ? 'يلزم إعادة تسجيل الدخول عبر الإنترنت للمزامنة.'
        : 'Reconnexion requise pour synchroniser';
      emitSyncStatus({
        reauthRequired: true,
        reauthRequiredForSync: true,
        isOfflineSession: true,
        authMode: 'offline',
        status: 'reauth_required',
        lastError: msg,
      });
      return {
        success: false,
        authExpired: true,
        reauthRequired: true,
        isOfflineSession: true,
        error: msg,
      };
    }
    if (!activeClientSessionToken) {
      emitSyncStatus({ reauthRequired: true, status: 'reauth_required' });
      return { success: false, authExpired: true, reauthRequired: true, error: 'Session requise pour synchroniser.' };
    }
    try {
      emitSyncStatus({ isSyncing: true, status: 'syncing' });
      const client = getAppSyncClient();
      const res = await client.flushPendingSync(activeClientSessionToken);
      if (res && (res.isRevoked || res.authExpired)) {
        clearAuthenticatedSession({
          isRevoked: Boolean(res.isRevoked),
          reauthRequired: true,
          error: res.error,
        });
      } else if (res?.isNetworkError) {
        emitSyncStatus({ online: false, isSyncing: false, status: 'offline', lastError: res.error || null });
      } else {
        refreshActiveActorFromLocalDb();
        emitSyncStatus({
          online: true,
          isSyncing: false,
          lastSyncAt: res?.flushedCount ? new Date().toISOString() : syncRuntimeState.lastSyncAt,
          lastError: res?.error || null,
        });
      }
      return res;
    } catch (err) {
      emitSyncStatus({ online: false, isSyncing: false, status: 'offline', lastError: err?.message || null });
      return {
        success: false,
        error: formatCentralServerError(err),
      };
    }
  });

  ipcMain.handle('clinic:reconnect-and-sync', async () => {
    return runReconnectAndSync();
  });

  ipcMain.handle('clinic:dismiss-rejected-sync-item', async (_event, id) => {
    if (typeof database.dismissRejectedSyncItem === 'function') {
      const res = database.dismissRejectedSyncItem(id);
      emitSyncStatus();
      return res;
    }
    return { success: false, error: 'Suppression indisponible.' };
  });

  // Medical Attachments IPC Handlers (inline dataUrl stored in SQLite / Express 50MB sync JSON)
  ipcMain.handle('attachments:upload', async () => {
    return { success: true, fallbackLocal: true };
  });

  ipcMain.handle('attachments:get-url', async () => {
    return { success: false, fallbackLocal: true };
  });

  ipcMain.handle('attachments:delete', async () => {
    return { success: true };
  });

  // Local-to-Express Central Server Migration IPC Handlers (Admin Only)
  ipcMain.handle('clinic:preview-central-migration', async (_event, { backendUrl }) => {
    try {
      const stored = readStoredLicenseConfig();
      const normalizedUrl = centralConfig.normalizeBackendUrl(backendUrl);
      const tempClient = new ClinicSyncClient({
        backendUrl: normalizedUrl,
        localDatabase: database,
        deviceId: getOrCreateDeviceId(),
      });
      return await tempClient.previewLocalClinicMigration({
        backendUrl: normalizedUrl,
        licenseKey: stored?.licenseKey,
      });
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle(
    'clinic:migrate-to-central',
    async (
      _event,
      {
        backendUrl,
        adminUsername,
        adminPassword,
        deviceName,
        migrationAuthorizationToken,
      }
    ) => {
      try {
        const stored = readStoredLicenseConfig();
        const normalizedUrl = centralConfig.normalizeBackendUrl(backendUrl);
        const tempClient = new ClinicSyncClient({
          backendUrl: normalizedUrl,
          localDatabase: database,
          deviceId: getOrCreateDeviceId(),
        });
        const res = await tempClient.migrateLocalClinicToCentral({
          backendUrl: normalizedUrl,
          appInstance: app,
          userDataDir: app.getPath('userData'),
          licenseKey: stored?.licenseKey,
          adminUsername,
          adminPassword,
          deviceName: deviceName || 'Poste Administrateur Principal',
          migrationAuthorizationToken: migrationAuthorizationToken || null,
        });

        if (res && res.success) {
          appSyncClient = null;
          lastConfiguredProvider = undefined;
          lastConfiguredBackendUrl = undefined;
          setAuthenticatedSession(res.sessionToken || res.token || null, {
            user: res.user || res.session,
            clinic: res.clinic,
            licenseKey: stored?.licenseKey || res.clinic?.licenseKey || null,
          });
          getAppSyncClient();
          startRemotePollingIfNeeded();
        }
        return res;
      } catch (err) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  // Local-to-Supabase Cloud Migration IPC Handlers (Admin Only)
  ipcMain.handle('clinic:preview-supabase-migration', async (_event, { supabaseUrl, supabasePublishableKey }) => {
    try {
      const stored = readStoredLicenseConfig();
      const normalized = centralConfig.normalizeSupabaseConfig(supabaseUrl, supabasePublishableKey);
      const { SupabaseSyncClient } = require('./supabaseSyncClient.cjs');
      const tempClient = new SupabaseSyncClient({
        supabaseUrl: normalized.supabaseUrl,
        supabasePublishableKey: normalized.supabasePublishableKey,
        localDatabase: database,
        deviceId: getOrCreateDeviceId(),
      });
      return await tempClient.previewLocalClinicMigration({
        supabaseUrl: normalized.supabaseUrl,
        supabasePublishableKey: normalized.supabasePublishableKey,
        licenseKey: stored?.licenseKey,
      });
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  });

  ipcMain.handle(
    'clinic:migrate-to-supabase',
    async (
      _event,
      {
        supabaseUrl,
        supabasePublishableKey,
        adminUsername,
        adminPassword,
        deviceName,
        migrationAuthorizationToken,
      }
    ) => {
      try {
        const stored = readStoredLicenseConfig();
        const normalized = centralConfig.normalizeSupabaseConfig(supabaseUrl, supabasePublishableKey);
        const { SupabaseSyncClient } = require('./supabaseSyncClient.cjs');
        const tempClient = new SupabaseSyncClient({
          supabaseUrl: normalized.supabaseUrl,
          supabasePublishableKey: normalized.supabasePublishableKey,
          localDatabase: database,
          deviceId: getOrCreateDeviceId(),
        });
        const res = await tempClient.migrateLocalClinicToSupabase({
          supabaseUrl: normalized.supabaseUrl,
          supabasePublishableKey: normalized.supabasePublishableKey,
          appInstance: app,
          licenseKey: stored?.licenseKey,
          adminUsername,
          adminPassword,
          deviceName: deviceName || 'Poste Administrateur Principal',
          migrationAuthorizationToken: migrationAuthorizationToken || null,
        });

        if (res && res.success) {
          appSyncClient = null;
          lastConfiguredProvider = undefined;
          lastConfiguredBackendUrl = undefined;
          setAuthenticatedSession(res.sessionToken || res.token || null, {
            user: res.user || res.session,
            clinic: res.clinic,
            licenseKey: stored?.licenseKey || res.clinic?.licenseKey || null,
          });
          getAppSyncClient();
          startRemotePollingIfNeeded();
        }
        return res;
      } catch (err) {
        return { success: false, error: err?.message || String(err) };
      }
    }
  );

  // Trusted Admin-only Current Device Reset (local state only; preserves deviceId and remote clinic)
  ipcMain.handle('device:reset-current', async (_event, payload = {}) => {
    const modeInfo = getOperatingModeInfo();
    if (modeInfo.configError) {
      return { success: false, error: modeInfo.configError };
    }

    let client = null;
    try {
      client = getAppSyncClient();
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }

    return deviceReset.performCurrentDeviceReset(
      {
        modeInfo,
        database,
        client,
        userDataDir: app.getPath('userData'),
        getOrCreateDeviceId,
        getLicenseFilePath,
        getActiveClientSessionToken: () => activeClientSessionToken,
        onClearActiveToken: () => {
          clearAuthenticatedSession();
        },
        isArabic: isArabicClinicMode,
      },
      payload
    );
  });

  ipcMain.handle('device:reset-local-clinic', async (event, payload = {}) => {
    const isTrustedWindow =
      !mainWindow ||
      mainWindow.isDestroyed() ||
      !event?.sender ||
      event.sender === mainWindow.webContents;

    let client = null;
    try {
      client = getAppSyncClient();
    } catch {}

    return deviceReset.performLocalClinicReset(
      {
        database,
        client,
        userDataDir: app.getPath('userData'),
        getOrCreateDeviceId,
        getLicenseFilePath,
        isTrustedWindow,
        onClearActiveToken: () => {
          clearAuthenticatedSession();
        },
        isArabic: isArabicClinicMode,
      },
      payload
    );
  });
}

// App lifecycle
app.setName('MediFlow DZ');
if (process.platform === 'win32') {
  app.setAppUserModelId('dz.mediflow.app');
}

let scannerServer = null;
let activeScannerPort = 3000;

function setupElectronScannerServer(preferredPort = 3000, attempt = 0) {
  try {
    const express = require('express');
    const expressApp = express();
    const http = require('http');
    const path = require('path');

    expressApp.use(express.json());

    // CORS & Options preflight handling for mobile remote requests
    expressApp.use((req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
      }
      next();
    });

    // Helper to get active database instance safely
    const getActiveDb = () => {
      let db = typeof database.getDbInstance === 'function' ? database.getDbInstance() : null;
      if (!db) {
        try {
          const paths = database.getDatabasePaths(app);
          database.initDatabase(paths.activePath);
          db = typeof database.getDbInstance === 'function' ? database.getDbInstance() : null;
        } catch (e) {
          console.warn('[Remote API] Could not auto-init database:', e);
        }
      }
      return db;
    };

    // Remote authentication guard
    const checkRemoteAuth = (req, res, next) => {
      const authHeader = req.headers['authorization'] || req.headers['Authorization'];
      if (!authHeader) {
        return res.status(401).json({ success: false, error: 'Authorization header missing' });
      }
      const token = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (token !== 'local-token') {
        return res.status(401).json({ success: false, error: 'Invalid authentication token' });
      }
      next();
    };

    // Mount Centralized Clinic Backend Router
    try {
      const centralBackend = require('./centralBackend.cjs');
      const centralDbPath = centralBackend.getDefaultCentralDbPath();
      const backendInstance = centralBackend.getCentralBackendInstance(centralDbPath);
      expressApp.use('/api/central', backendInstance.createExpressRouter());
      console.log('[Central Backend] Authoritative clinic API mounted at /api/central');
    } catch (cbErr) {
      console.warn('[Central Backend] Could not mount central backend router:', cbErr?.message || cbErr);
    }

    // --- MOBILE REMOTE ENDPOINTS ---

    // a. POST /api/mobile/remote/pair (PUBLIC - NO AUTH REQUIRED)
    expressApp.post('/api/mobile/remote/pair', async (req, res) => {
      console.log('[Remote Mobile Pair Endpoint] Incoming request body:', JSON.stringify(req.body || {}));
      try {
        const { installationReference, pairingCode, deviceName } = req.body || {};

        const refInput = String(installationReference || '').trim().toUpperCase();
        const codeInput = String(pairingCode || '').trim();
        const devName = String(deviceName || 'Mobile Device').trim();

        if (!refInput || !codeInput) {
          const err = 'installationReference et pairingCode sont obligatoires.';
          console.warn('[Remote Mobile Pair Warning]', err, 'Received:', req.body);
          return res.status(400).json({ success: false, error: err });
        }

        let isVerified = false;
        let failReason = '';
        let scannerApi = null;

        try {
          scannerApi = require('./scanner-api.cjs');
        } catch (e) {
          console.warn('[Remote Mobile Pair] Could not require ./scanner-api.cjs:', e?.message || e);
        }

        if (scannerApi) {
          // Attempt standard pairDevice workflow first
          if (typeof scannerApi.pairDevice === 'function') {
            const pairRes = scannerApi.pairDevice({
              installationReference: refInput,
              pairingCode: codeInput,
              deviceName: devName,
            });
            console.log('[Remote Mobile Pair] scannerApi.pairDevice result:', JSON.stringify(pairRes));
            if (pairRes && pairRes.success) {
              isVerified = true;
            } else if (pairRes && pairRes.error) {
              failReason = pairRes.error;
            }
          }

          // Fallback direct check against installation identity & active pairing code
          if (!isVerified && typeof scannerApi.getOrCreateInstallationIdentity === 'function') {
            const identity = scannerApi.getOrCreateInstallationIdentity();
            const desktopRef = identity && identity.installationReference ? String(identity.installationReference).trim().toUpperCase() : '';

            const diagnostics = typeof scannerApi.getUsbTetherDiagnostics === 'function' ? scannerApi.getUsbTetherDiagnostics(activeScannerPort) : null;
            const activeCode = diagnostics?.activePairingCode?.code ? String(diagnostics.activePairingCode.code).trim() : null;

            console.log(`[Remote Mobile Pair Debug] Ref input: "${refInput}" vs Desktop Ref: "${desktopRef}" | Code input: "${codeInput}" vs Active Code: "${activeCode}"`);

            const refMatches = desktopRef && refInput === desktopRef;
            const codeMatches = activeCode && codeInput === activeCode;

            if (refMatches && codeMatches) {
              isVerified = true;
            } else if (!refMatches) {
              failReason = `La référence d'installation "${refInput}" ne correspond pas au PC ("${desktopRef}").`;
            } else if (!codeMatches) {
              failReason = activeCode ? `Le code d'association "${codeInput}" est incorrect.` : 'Aucun code d’association actif sur le PC. Veuillez cliquer sur "Associer Appareil" sur l’ordinateur.';
            }
          }
        }

        if (!isVerified) {
          const finalError = failReason || 'Référence d’installation ou code d’association invalide.';
          console.error('[Remote Mobile Pair 401 Error]', finalError);
          return res.status(401).json({ success: false, error: finalError });
        }

        // Retrieve shopName from settings in SQLite
        let storeName = 'TechDesk DZ Store';
        const db = getActiveDb();
        if (db) {
          try {
            const row = db.prepare("SELECT value FROM settings WHERE key = 'shop_settings'").get();
            if (row && row.value) {
              const parsed = JSON.parse(row.value);
              if (parsed.shopName && parsed.shopName.trim()) {
                storeName = parsed.shopName.trim();
              }
            }
          } catch (e) {
            console.warn('[Remote Mobile Pair] Could not read shopName from settings:', e);
          }
        }

        console.log(`[Remote Mobile Pair SUCCESS] Paired device "${devName}" for store "${storeName}"`);
        return res.status(200).json({
          token: 'local-token',
          storeName: storeName,
        });
      } catch (err) {
        console.error('[Remote Mobile Pair 500 Error]:', err);
        return res.status(500).json({ success: false, error: err?.message || 'Erreur interne lors de l’association.' });
      }
    });

    // b. GET /api/mobile/remote/dashboard
    expressApp.get('/api/mobile/remote/dashboard', checkRemoteAuth, async (req, res) => {
      try {
        const db = getActiveDb();
        if (!db) {
          return res.status(500).json({ success: false, error: 'Base de données non disponible.' });
        }

        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');
        const todayStr = `${year}-${month}-${day}`;
        const startOfTodayISO = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();

        // 1. Sales & Encaisse Today
        const salesRow = db.prepare(`
          SELECT 
            COALESCE(SUM(grand_total), 0) AS totalSalesToday,
            COALESCE(SUM(amount_paid), 0) AS totalEncaisseToday
          FROM sales
          WHERE type = 'SALE'
            AND is_returned = 0
            AND status != 'CANCELLED'
            AND (substr(date, 1, 10) = ? OR date >= ?)
        `).get(todayStr, startOfTodayISO) || { totalSalesToday: 0, totalEncaisseToday: 0 };

        const totalSalesToday = Number(salesRow.totalSalesToday || 0);
        const totalEncaisseToday = Number(salesRow.totalEncaisseToday || 0);

        // 2. Low Stock Count
        const lowStockRow = db.prepare(`
          SELECT COUNT(*) AS lowStockCount
          FROM products
          WHERE quantity <= min_stock
        `).get() || { lowStockCount: 0 };

        const lowStockCount = Number(lowStockRow.lowStockCount || 0);

        // 3. Pending Repairs Count
        const repairsRow = db.prepare(`
          SELECT COUNT(*) AS repairsInProgressCount
          FROM repair_tickets
          WHERE LOWER(status) NOT IN ('livre', 'livré', 'annule', 'annulé', 'delivered', 'cancelled', 'terminé', 'termine')
        `).get() || { repairsInProgressCount: 0 };

        const repairsInProgressCount = Number(repairsRow.repairsInProgressCount || 0);

        // 4. Recent Sales (Last 5)
        const recentSalesRows = db.prepare(`
          SELECT 
            reference,
            customer_name AS client,
            date,
            grand_total AS total,
            amount_paid AS paid,
            balance_due,
            status
          FROM sales
          WHERE type = 'SALE' AND is_returned = 0 AND status != 'CANCELLED'
          ORDER BY date DESC
          LIMIT 5
        `).all() || [];

        const recentSales = recentSalesRows.map((r) => {
          let timeStr = '';
          if (r.date && typeof r.date === 'string') {
            if (r.date.includes('T')) {
              timeStr = r.date.split('T')[1].slice(0, 5);
            } else if (r.date.length >= 16) {
              timeStr = r.date.slice(11, 16);
            } else {
              timeStr = r.date;
            }
          }
          const totalNum = Number(r.total || 0);
          const paidNum = Number(r.paid || 0);
          const balNum = Number(r.balance_due || 0);

          let statusLabel = 'Payé';
          if (balNum <= 0) {
            statusLabel = 'Payé';
          } else if (paidNum > 0) {
            statusLabel = 'Partiel';
          } else {
            statusLabel = 'Non Payé';
          }

          return {
            reference: String(r.reference || ''),
            client: String(r.client || 'Client Passage'),
            time: timeStr || 'Aujourd’hui',
            total: totalNum,
            paid: paidNum,
            status: statusLabel,
          };
        });

        // 5. Recent Repairs (Last 5)
        const recentRepairsRows = db.prepare(`
          SELECT 
            ticket_number AS ticket,
            customer_name AS client,
            date_received,
            total_cost AS total,
            balance_due AS remaining,
            status,
            data
          FROM repair_tickets
          WHERE LOWER(status) NOT IN ('annule', 'annulé', 'cancelled')
          ORDER BY date_received DESC
          LIMIT 5
        `).all() || [];

        const recentRepairs = recentRepairsRows.map((r) => {
          let deviceName = 'Appareil';
          try {
            if (r.data) {
              const pData = JSON.parse(r.data);
              const brand = (pData.deviceBrand || pData.brand || '').trim();
              const model = (pData.deviceModel || pData.model || '').trim();
              if (brand || model) {
                deviceName = `${brand} ${model}`.trim();
              } else if (pData.problemDescription) {
                deviceName = pData.problemDescription.slice(0, 25);
              }
            }
          } catch (e) {}

          const totalNum = Number(r.total || 0);
          const remNum = Number(r.remaining || 0);

          let statusLabel = 'Nouveau';
          const stLower = String(r.status || '').toLowerCase();
          if (stLower.includes('pret') || stLower.includes('ready')) {
            statusLabel = 'Prêt';
          } else if (stLower.includes('livr') || stLower.includes('deliver')) {
            statusLabel = 'Livré';
          } else if (stLower.includes('encours') || stLower.includes('repair') || stLower.includes('diag')) {
            statusLabel = 'En Cours';
          } else if (stLower.includes('piece') || stLower.includes('part')) {
            statusLabel = 'Attente Pièces';
          } else {
            statusLabel = r.status || 'Nouveau';
          }

          return {
            ticket: String(r.ticket || ''),
            device: deviceName,
            client: String(r.client || 'Client'),
            total: totalNum,
            remaining: remNum,
            status: statusLabel,
          };
        });

        const dashboardPayload = {
          totalSalesToday,
          totalEncaisseToday,
          lowStockCount,
          repairsInProgressCount,
          recentSales,
          recentRepairs,
        };

        console.log('[Remote Mobile Dashboard Response]', JSON.stringify(dashboardPayload));
        return res.status(200).json(dashboardPayload);
      } catch (err) {
        console.error('[Remote API] Dashboard error:', err);
        return res.status(500).json({ success: false, error: err?.message || 'Erreur lors du chargement du tableau de bord.' });
      }
    });

    // c. GET /api/mobile/remote/financial-report
    expressApp.get('/api/mobile/remote/financial-report', checkRemoteAuth, async (req, res) => {
      try {
        const db = getActiveDb();
        if (!db) {
          return res.status(500).json({ success: false, error: 'Base de données non disponible.' });
        }

        const now = new Date();
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, '0');
        const day = String(now.getDate()).padStart(2, '0');

        const fromParam = req.query.from ? String(req.query.from).trim().slice(0, 10) : `${year}-${month}-01`;
        const toParam = req.query.to ? String(req.query.to).trim().slice(0, 10) : `${year}-${month}-${day}`;

        console.log(`[Remote Mobile Financial Report Request] Date Range Filter: "${fromParam}" to "${toParam}"`);

        // 1. Total Sales (Net Revenue) & Total Encaisse strictly filtered by date range
        const salesRow = db.prepare(`
          SELECT 
            COALESCE(SUM(CASE WHEN type = 'SALE' THEN grand_total ELSE 0 END), 0) -
            COALESCE(SUM(CASE WHEN type = 'RETURN' THEN ABS(grand_total) ELSE 0 END), 0) AS totalSales,
            COALESCE(SUM(CASE WHEN type = 'SALE' THEN amount_paid ELSE 0 END), 0) AS totalEncaisse
          FROM sales
          WHERE (type = 'SALE' OR type = 'RETURN')
            AND status != 'CANCELLED'
            AND (
              (date(date) >= ? AND date(date) <= ?) OR
              (substr(date, 1, 10) >= ? AND substr(date, 1, 10) <= ?)
            )
        `).get(fromParam, toParam, fromParam, toParam) || { totalSales: 0, totalEncaisse: 0 };

        const totalSales = Number(salesRow.totalSales || 0);
        const totalEncaisse = Number(salesRow.totalEncaisse || 0);

        // 2. Expenses strictly filtered by date range
        const expensesRow = db.prepare(`
          SELECT COALESCE(SUM(amount), 0) AS totalExpenses
          FROM expenses
          WHERE (
            (date(date) >= ? AND date(date) <= ?) OR
            (substr(date, 1, 10) >= ? AND substr(date, 1, 10) <= ?)
          )
        `).get(fromParam, toParam, fromParam, toParam) || { totalExpenses: 0 };

        const totalExpenses = Number(expensesRow.totalExpenses || 0);

        // 3. Product cost price map from products table for lookup fallback
        const productCostMap = new Map();
        try {
          const prodRows = db.prepare('SELECT id, sku, name, cost_price FROM products').all() || [];
          for (const p of prodRows) {
            const cp = Number(p.cost_price || 0);
            if (p.id) productCostMap.set(p.id, cp);
            if (p.sku) productCostMap.set(p.sku, cp);
          }
        } catch (e) {}

        // 4. Sales items strictly in date range for Cost of Goods and Top Products
        const salesRows = db.prepare(`
          SELECT data FROM sales
          WHERE type = 'SALE' AND is_returned = 0 AND status != 'CANCELLED'
            AND (
              (date(date) >= ? AND date(date) <= ?) OR
              (substr(date, 1, 10) >= ? AND substr(date, 1, 10) <= ?)
            )
        `).all(fromParam, toParam, fromParam, toParam) || [];

        let calculatedCostOfGoods = 0;
        const productMap = new Map();

        for (const row of salesRows) {
          try {
            if (row.data) {
              const sale = JSON.parse(row.data);
              if (Array.isArray(sale.items)) {
                for (const item of sale.items) {
                  const qty = Number(item.quantity || 1);
                  const unitPrice = Number(item.unitPrice || item.salePrice || item.price || 0);

                  let costPrice = 0;
                  if (item.costPrice !== undefined && item.costPrice !== null && !isNaN(item.costPrice)) {
                    costPrice = Number(item.costPrice);
                  } else if (item.purchasePrice !== undefined && item.purchasePrice !== null && !isNaN(item.purchasePrice)) {
                    costPrice = Number(item.purchasePrice);
                  } else if (item.productId && productCostMap.has(item.productId)) {
                    costPrice = productCostMap.get(item.productId);
                  } else if (item.sku && productCostMap.has(item.sku)) {
                    costPrice = productCostMap.get(item.sku);
                  }

                  // Default to 0 cost if missing or invalid
                  if (costPrice < 0 || isNaN(costPrice)) costPrice = 0;

                  const itemSales = qty * unitPrice;
                  const itemCost = qty * costPrice;
                  const itemProfit = Math.max(0, itemSales - itemCost);

                  calculatedCostOfGoods += itemCost;

                  const pName = String(item.productName || item.name || 'Produit').trim();
                  const pSku = String(item.sku || 'PRD-000').trim();
                  const mapKey = pSku !== 'PRD-000' ? pSku : pName;

                  if (!productMap.has(mapKey)) {
                    productMap.set(mapKey, {
                      name: pName,
                      sku: pSku,
                      qty: 0,
                      netSales: 0,
                      grossProfit: 0,
                    });
                  }

                  const pEntry = productMap.get(mapKey);
                  pEntry.qty += qty;
                  pEntry.netSales += itemSales;
                  pEntry.grossProfit += itemProfit;
                }
              }
            }
          } catch (e) {}
        }

        const costOfGoods = Number(calculatedCostOfGoods);

        // 5. Gross Profit & Net Profit Calculation
        // grossProfit = Total Sales - Cost of Goods
        const grossProfit = Number(Math.max(0, totalSales - costOfGoods));
        // netProfit = grossProfit - Total Expenses
        const netProfit = Number(grossProfit - totalExpenses);

        // 6. Top Products (Top 5 by grossProfit)
        const topProducts = Array.from(productMap.values())
          .sort((a, b) => b.grossProfit - a.grossProfit)
          .slice(0, 5)
          .map((p) => ({
            name: String(p.name),
            sku: String(p.sku),
            qty: Number(p.qty),
            netSales: Number(p.netSales),
            grossProfit: Number(p.grossProfit),
          }));

        const reportPayload = {
          totalSales: Number(totalSales),
          netProfit: Number(netProfit),
          totalEncaisse: Number(totalEncaisse),
          totalExpenses: Number(totalExpenses),
          costOfGoods: Number(costOfGoods),
          grossProfit: Number(grossProfit),
          topProducts,
        };

        console.log('[Remote Mobile Financial Report Response]', JSON.stringify(reportPayload));
        return res.status(200).json(reportPayload);
      } catch (err) {
        console.error('[Remote API] Financial report error:', err);
        return res.status(500).json({ success: false, error: err?.message || 'Erreur lors de la génération du rapport financier.' });
      }
    });

    // d. GET /api/mobile/remote/sale/:reference
    expressApp.get('/api/mobile/remote/sale/:reference', checkRemoteAuth, async (req, res) => {
      try {
        const db = getActiveDb();
        if (!db) {
          return res.status(500).json({ success: false, error: 'Base de données non disponible.' });
        }

        const refParam = String(req.params.reference || '').trim();
        if (!refParam) {
          return res.status(400).json({ success: false, error: 'Référence de vente obligatoire.' });
        }

        console.log(`[Remote Mobile Sale Details Request] Fetching sale: "${refParam}"`);

        // Query sales table by reference (case-insensitive)
        const saleRow = db.prepare(`
          SELECT id, reference, date, customer_name, grand_total, amount_paid, data
          FROM sales
          WHERE LOWER(reference) = LOWER(?)
        `).get(refParam);

        if (!saleRow) {
          console.warn(`[Remote Mobile Sale Details 404] Sale reference "${refParam}" not found.`);
          return res.status(404).json({ success: false, error: 'Vente non trouvée.' });
        }

        let parsedData = {};
        try {
          if (saleRow.data) {
            parsedData = JSON.parse(saleRow.data);
          }
        } catch (e) {
          console.warn('[Remote Mobile Sale Details] Error parsing sale.data JSON:', e);
        }

        const clientName = saleRow.customer_name || parsedData.customerName || 'Client de passage';
        const paymentMethod = parsedData.paymentMethod || 'Espèces';
        const grandTotal = Number(saleRow.grand_total !== undefined ? saleRow.grand_total : (parsedData.grandTotal || 0));
        const paidAmount = Number(saleRow.amount_paid !== undefined ? saleRow.amount_paid : (parsedData.amountPaid || 0));

        // Format date string as DD/MM/YYYY HH:mm
        let formattedDate = saleRow.date || parsedData.date || '';
        try {
          const d = new Date(formattedDate);
          if (!isNaN(d.getTime())) {
            const day = String(d.getDate()).padStart(2, '0');
            const month = String(d.getMonth() + 1).padStart(2, '0');
            const year = d.getFullYear();
            const hours = String(d.getHours()).padStart(2, '0');
            const minutes = String(d.getMinutes()).padStart(2, '0');
            formattedDate = `${day}/${month}/${year} ${hours}:${minutes}`;
          }
        } catch (e) {}

        // Fetch line items
        let items = [];

        // Check if sale_items table exists in SQLite
        let hasSaleItemsTable = false;
        try {
          const tableCheck = db.prepare("PRAGMA table_info(sale_items)").all();
          if (tableCheck && tableCheck.length > 0) {
            hasSaleItemsTable = true;
          }
        } catch (e) {}

        if (hasSaleItemsTable) {
          try {
            const itemRows = db.prepare(`
              SELECT 
                si.quantity, 
                si.unit_price AS price, 
                si.total_price AS total, 
                COALESCE(p.name, si.product_name) AS description
              FROM sale_items si
              LEFT JOIN products p ON si.product_id = p.id
              WHERE si.sale_id = ? OR LOWER(si.sale_reference) = LOWER(?)
            `).all(saleRow.id, refParam);

            if (itemRows && itemRows.length > 0) {
              items = itemRows.map((it) => ({
                description: String(it.description || 'Produit'),
                quantity: Number(it.quantity || 1),
                price: Number(it.price || 0),
                total: Number(it.total || 0),
              }));
            }
          } catch (e) {
            console.warn('[Remote Mobile Sale Details] Error querying sale_items table:', e);
          }
        }

        // Fallback or primary: Parse items from sale.data JSON
        if (items.length === 0 && Array.isArray(parsedData.items)) {
          items = parsedData.items.map((it) => {
            let desc = String(it.productName || it.description || it.name || '').trim();

            if ((!desc || desc === 'Produit') && it.productId) {
              try {
                const prodRow = db.prepare('SELECT name FROM products WHERE id = ?').get(it.productId);
                if (prodRow && prodRow.name) {
                  desc = prodRow.name;
                }
              } catch (e) {}
            }

            if (!desc) desc = 'Produit';

            const qty = Number(it.quantity || 1);
            const price = Number(it.unitPrice || it.salePrice || it.price || 0);
            const total = Number(it.totalPrice || it.total || (qty * price));

            return {
              description: desc,
              quantity: qty,
              price: price,
              total: total,
            };
          });
        }

        const salePayload = {
          reference: String(saleRow.reference || refParam),
          client: String(clientName),
          date: String(formattedDate),
          paymentMethod: String(paymentMethod),
          grandTotal: Number(grandTotal),
          paidAmount: Number(paidAmount),
          items: items,
        };

        console.log('[Remote Mobile Sale Details Response]', JSON.stringify(salePayload));
        return res.status(200).json(salePayload);
      } catch (err) {
        console.error('[Remote API] Sale details error:', err);
        return res.status(500).json({ success: false, error: err?.message || 'Erreur lors de la récupération des détails de la vente.' });
      }
    });

    const distPath = path.join(__dirname, '../dist');
    if (fs.existsSync(distPath)) {
      expressApp.use(express.static(distPath));
      // SPA route fallback for mobile scanner routes
      expressApp.get('*', (req, res, next) => {
        if (req.url && req.url.startsWith('/api')) return next();
        const indexPath = path.join(distPath, 'index.html');
        if (fs.existsSync(indexPath)) {
          res.sendFile(indexPath);
        } else {
          next();
        }
      });
    } else {
      console.log('Mobile Scanner Server: dist folder not found yet (development or awaiting npm run build).');
    }

    let scannerApi = null;
    try {
      scannerApi = require('./scanner-api.cjs');
    } catch (e) {
      console.warn('Could not immediately require ./scanner-api.cjs:', e.message);
    }

    const server = http.createServer(async (req, res) => {
      if (req.url && (req.url.startsWith('/api/scanner') || req.url.startsWith('/api/usb-scanner'))) {
        try {
          if (!scannerApi) {
            scannerApi = require('./scanner-api.cjs');
          }
          if (scannerApi && typeof scannerApi.handleScannerApiRequest === 'function') {
            const handled = await scannerApi.handleScannerApiRequest(req, res, activeScannerPort);
            if (handled) return;
          }
        } catch (e) {
          console.warn('Scanner API handler error:', e);
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Scanner API error: ' + (e?.message || String(e)) }));
          return;
        }
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'Scanner API bundle unavailable' }));
        return;
      }
      expressApp(req, res);
    });

    server.on('error', (err) => {
      if (err.code === 'EADDRINUSE' && attempt < 10) {
        const nextPort = preferredPort + 1 + attempt;
        console.warn(`Port ${preferredPort + attempt} in use for scanner server, trying port ${nextPort}...`);
        setupElectronScannerServer(preferredPort, attempt + 1);
      } else {
        console.warn('Could not start Electron standalone scanner server:', err.message);
      }
    });

    const targetPort = preferredPort + attempt;
    server.listen(targetPort, '0.0.0.0', () => {
      activeScannerPort = targetPort;
      console.log(`Mobile Scanner Service listening on http://0.0.0.0:${activeScannerPort}`);
    });

    scannerServer = server;
  } catch (err) {
    console.warn('Could not start Electron standalone scanner server:', err.message);
  }
}

app.whenReady().then(() => {
  registerIpcHandlers();
  if (process.env.ENABLE_NETWORK_SCANNER === 'true') {
    setupElectronScannerServer();
  } else {
    console.log('[Scanner] Network scanner server disabled on startup. Can be enabled via configuration or process.env.ENABLE_NETWORK_SCANNER.');
  }
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  if (updateCheckTimer) {
    clearTimeout(updateCheckTimer);
    updateCheckTimer = null;
  }
  if (updateIntervalTimer) {
    clearInterval(updateIntervalTimer);
    updateIntervalTimer = null;
  }
  if (scannerServer) {
    try {
      scannerServer.close();
      scannerServer = null;
      console.log('Mobile Scanner Server stopped cleanly.');
    } catch (e) {
      console.warn('Error stopping scanner server:', e);
    }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
