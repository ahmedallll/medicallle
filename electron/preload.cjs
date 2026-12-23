/**
 * TechDesk DZ — Electron Preload Script
 * Secure IPC bridge using contextBridge and isolated renderer world.
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  initDatabase: () => ipcRenderer.invoke('db:init'),
  getDatabase: () => ipcRenderer.invoke('db:get'),
  saveDatabase: (db) => ipcRenderer.invoke('db:save', db),
  exportBackup: () => ipcRenderer.invoke('db:export-backup'),
  restoreBackup: (jsonString) => ipcRenderer.invoke('db:restore-backup', jsonString),
  getDatabaseHealth: () => ipcRenderer.invoke('db:health'),
  // Universal Archive and Restore methods
  archiveRecord: (module, id, userId, reason) =>
    ipcRenderer.invoke('db:archive-record', { module, id, userId, reason }),
  restoreRecord: (module, id, userId) =>
    ipcRenderer.invoke('db:restore-record', { module, id, userId }),
  permanentDeleteRecord: (module, id, userRole) =>
    ipcRenderer.invoke('db:permanent-delete-record', { module, id, userRole }),
  canDeleteRecord: (module, id) =>
    ipcRenderer.invoke('db:can-delete-record', { module, id }),
  getArchivedRecords: (moduleName) =>
    ipcRenderer.invoke('db:get-archived-records', moduleName),
  // Auth methods
  checkSetupStatus: () => ipcRenderer.invoke('auth:check-setup'),
  setupInitialCabinet: (payload) => ipcRenderer.invoke('auth:setup-cabinet', payload),
  login: (username, password) => ipcRenderer.invoke('auth:login', { username, password }),
  validateSession: (token) => ipcRenderer.invoke('auth:validate-session', token),
  logout: (token) => ipcRenderer.invoke('auth:logout', token),
  lockSession: (token) => ipcRenderer.invoke('auth:lock', token),
  unlockSession: (token, password) => ipcRenderer.invoke('auth:unlock', { token, password }),
  createUserAccount: (token, user, password) => ipcRenderer.invoke('auth:create-user', { token, user, password }),
  updateUserAccess: (token, payload) => ipcRenderer.invoke('auth:update-user-access', { token, ...payload }),
  changeUserPassword: (token, payload) => ipcRenderer.invoke('auth:change-password', { token, ...payload }),
  deleteUserAccount: (token, userId) => ipcRenderer.invoke('auth:delete-user', { token, userId }),
  toggleUserActiveStatus: (token, userId, isActive) => ipcRenderer.invoke('auth:toggle-user-active', { token, userId, isActive }),
  // Password Recovery & Audit
  adminResetEmployeePassword: (token, employeeUserId, adminPassword) =>
    ipcRenderer.invoke('auth:admin-reset-password', { token, employeeUserId, adminPassword }),
  completeForcedPasswordChange: (payload) =>
    ipcRenderer.invoke('auth:complete-forced-password-change', payload),
  emergencyRecoverAdmin: (payload) =>
    ipcRenderer.invoke('auth:emergency-recover-admin', payload),
  generateFirstRecoveryCode: (token, adminPassword) =>
    ipcRenderer.invoke('auth:generate-first-recovery-code', { token, adminPassword }),
  getRecoveryCodeStatus: (token) =>
    ipcRenderer.invoke('auth:get-recovery-code-status', token),
  isEmailConfigured: () =>
    ipcRenderer.invoke('auth:is-email-configured'),
  requestEmailRecovery: (email) =>
    ipcRenderer.invoke('auth:request-email-recovery', email),
  verifyEmailRecovery: (payload) =>
    ipcRenderer.invoke('auth:verify-email-recovery', payload),
  getSecurityAuditLogs: (token, limit) =>
    ipcRenderer.invoke('auth:get-audit-logs', { token, limit }),
  // Encrypted backup methods
  exportEncryptedBackup: (password) => ipcRenderer.invoke('db:export-backup-encrypted', password),
  restoreEncryptedBackup: (jsonString, password) => ipcRenderer.invoke('db:restore-backup-encrypted', { jsonString, password }),
  exportRawRecovery: () => ipcRenderer.invoke('db:export-raw-recovery'),
  discardRawRecovery: () => ipcRenderer.invoke('db:discard-raw-recovery'),
  getScannerStatus: () => ipcRenderer.invoke('scanner:status'),
  getUsbScannerStatus: () => ipcRenderer.invoke('usb-scanner:status'),
  generateUsbPairingCode: () => ipcRenderer.invoke('usb-scanner:pairing-code'),
  revokeUsbDevice: (deviceId) => ipcRenderer.invoke('usb-scanner:revoke', deviceId),
  setUsbScannerContext: (context) => ipcRenderer.invoke('usb-scanner:context', context),
  saveProductImage: (base64Data, originalName) => ipcRenderer.invoke('product-image:save', { base64Data, originalName }),
  deleteProductImage: (imagePath) => ipcRenderer.invoke('product-image:delete', imagePath),
  saveCabinetLogo: (base64Data, originalName) => ipcRenderer.invoke('cabinet-logo:save', { base64Data, originalName }),
  deleteCabinetLogo: (logoPath) => ipcRenderer.invoke('cabinet-logo:delete', logoPath),
  printLabels: (options) => ipcRenderer.invoke('app:print-labels', options),
  exportLabelsPdf: (options) => ipcRenderer.invoke('app:export-labels-pdf', options),
  printReceiptDirect: (payload) => ipcRenderer.invoke('app:print-receipt-direct', payload),
  getPrinters: () => ipcRenderer.invoke('app:get-printers'),
  getDeviceId: () => ipcRenderer.invoke('license:get-device-id'),
  getStoredLicense: () => ipcRenderer.invoke('license:get-stored'),
  saveStoredLicense: (data) => ipcRenderer.invoke('license:save-stored', data),
  clearStoredLicense: () => ipcRenderer.invoke('license:clear-stored'),
  resetCurrentDevice: (payload) => ipcRenderer.invoke('device:reset-current', payload),
  resetLocalClinicProfile: (payload) => ipcRenderer.invoke('device:reset-local-clinic', payload),
  resetLocalClinic: (payload) => ipcRenderer.invoke('device:reset-local-clinic', payload),
  activateLicense: (payload) => ipcRenderer.invoke('license:activate', payload),
  verifyLicense: () => ipcRenderer.invoke('license:verify'),
  authorizeClinicDevice: (payload) => ipcRenderer.invoke('clinic:authorize-device', payload),
  getClinicDevices: (token) => ipcRenderer.invoke('clinic:get-devices', token),
  revokeClinicDevice: (token, deviceId) => ipcRenderer.invoke('clinic:revoke-device', { token, deviceId }),
  getClinicInfo: (licenseKey) => ipcRenderer.invoke('clinic:get-info', licenseKey),
  getClinicConnectionStatus: () => ipcRenderer.invoke('clinic:get-connection-status'),
  getClinicSyncStatus: () => ipcRenderer.invoke('clinic:get-sync-status'),
  flushPendingSync: () => ipcRenderer.invoke('clinic:flush-pending-sync'),
  reconnectAndSync: () => ipcRenderer.invoke('clinic:reconnect-and-sync'),
  dismissRejectedSyncItem: (id) => ipcRenderer.invoke('clinic:dismiss-rejected-sync-item', id),
  uploadMedicalAttachment: (payload) => ipcRenderer.invoke('attachments:upload', payload),
  getMedicalAttachmentUrl: (storagePath) => ipcRenderer.invoke('attachments:get-url', { storagePath }),
  deleteMedicalAttachment: (storagePath) => ipcRenderer.invoke('attachments:delete', { storagePath }),
  previewCentralMigration: (payload) => ipcRenderer.invoke('clinic:preview-central-migration', payload),
  migrateToCentral: (payload) => ipcRenderer.invoke('clinic:migrate-to-central', payload),
  previewSupabaseMigration: (payload) => ipcRenderer.invoke('clinic:preview-supabase-migration', payload),
  migrateToSupabase: (payload) => ipcRenderer.invoke('clinic:migrate-to-supabase', payload),
  onRemoteSyncUpdate: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('clinic:remote-sync-update', handler);
    return () => ipcRenderer.removeListener('clinic:remote-sync-update', handler);
  },
  onSyncStatusChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('clinic:sync-status-updated', handler);
    return () => ipcRenderer.removeListener('clinic:sync-status-updated', handler);
  },
  courierGetCredentialStatus: (provider) =>
    ipcRenderer.invoke('courier:get-credential-status', provider),
  courierSaveCredentials: (provider, credentials) =>
    ipcRenderer.invoke('courier:save-credentials', { provider, credentials }),
  courierRemoveCredentials: (provider) =>
    ipcRenderer.invoke('courier:remove-credentials', provider),
  courierTestConnection: (provider) =>
    ipcRenderer.invoke('courier:test-connection', { provider }),
  courierSyncTracking: (provider, trackingNumber) =>
    ipcRenderer.invoke('courier:sync-tracking', { provider, trackingNumber }),
  courierCreateShipment: (provider, payload) =>
    ipcRenderer.invoke('courier:create-shipment', { provider, payload }),
  fetchYalidineCenters: (wilayaId) =>
    ipcRenderer.invoke('courier:fetch-centers', { wilayaId }),
  courierFetchZRTerritories: (options) =>
    ipcRenderer.invoke('courier:fetch-zr-territories', options),
  courierFetchZRHubs: () =>
    ipcRenderer.invoke('courier:fetch-zr-hubs'),
  // Auto-updater methods
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  startUpdateDownload: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  getUpdateState: () => ipcRenderer.invoke('updater:get-state'),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('updater:status', handler);
    return () => ipcRenderer.removeListener('updater:status', handler);
  },
  onUpdateProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('updater:progress', handler);
    return () => ipcRenderer.removeListener('updater:progress', handler);
  },
  // Medicine Catalogue methods
  searchMedicineCatalogue: (query, limit) =>
    ipcRenderer.invoke('medicine-catalogue:search', { query, limit }),
  getMedicineCatalogueStats: () =>
    ipcRenderer.invoke('medicine-catalogue:get-stats'),
  importCustomMedicineCatalogue: (items, edition) =>
    ipcRenderer.invoke('medicine-catalogue:import', { items, edition }),
  reimportNationalCatalogue: () =>
    ipcRenderer.invoke('medicine-catalogue:reimport-default'),
  // Scanner beep IPC listeners
  onScannerBeep: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('play-scanner-beep', handler);
    return () => ipcRenderer.removeListener('play-scanner-beep', handler);
  },
  removeScannerBeepListener: () => ipcRenderer.removeAllListeners('play-scanner-beep'),
});
