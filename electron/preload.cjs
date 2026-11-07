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
  exportRawRecovery: () => ipcRenderer.invoke('db:export-raw-recovery'),
  discardRawRecovery: () => ipcRenderer.invoke('db:discard-raw-recovery'),
  getScannerStatus: () => ipcRenderer.invoke('scanner:status'),
  getUsbScannerStatus: () => ipcRenderer.invoke('usb-scanner:status'),
  generateUsbPairingCode: () => ipcRenderer.invoke('usb-scanner:pairing-code'),
  revokeUsbDevice: (deviceId) => ipcRenderer.invoke('usb-scanner:revoke', deviceId),
  setUsbScannerContext: (context) => ipcRenderer.invoke('usb-scanner:context', context),
  saveProductImage: (base64Data, originalName) => ipcRenderer.invoke('product-image:save', { base64Data, originalName }),
  deleteProductImage: (imagePath) => ipcRenderer.invoke('product-image:delete', imagePath),
  printLabels: (options) => ipcRenderer.invoke('app:print-labels', options),
  exportLabelsPdf: (options) => ipcRenderer.invoke('app:export-labels-pdf', options),
  printReceiptDirect: (payload) => ipcRenderer.invoke('app:print-receipt-direct', payload),
  getPrinters: () => ipcRenderer.invoke('app:get-printers'),
  getDeviceId: () => ipcRenderer.invoke('license:get-device-id'),
  getStoredLicense: () => ipcRenderer.invoke('license:get-stored'),
  saveStoredLicense: (data) => ipcRenderer.invoke('license:save-stored', data),
  clearStoredLicense: () => ipcRenderer.invoke('license:clear-stored'),
  activateLicense: (payload) => ipcRenderer.invoke('license:activate', payload),
  verifyLicense: () => ipcRenderer.invoke('license:verify'),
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
  // Scanner beep IPC listeners
  onScannerBeep: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = () => callback();
    ipcRenderer.on('play-scanner-beep', handler);
    return () => ipcRenderer.removeListener('play-scanner-beep', handler);
  },
  removeScannerBeepListener: () => ipcRenderer.removeAllListeners('play-scanner-beep'),
});
