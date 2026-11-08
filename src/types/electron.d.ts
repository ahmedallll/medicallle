/**
 * TechDesk DZ — Electron API Type Definitions
 */

import type { DatabaseSchema } from './index';

export interface ElectronDatabaseHealth {
  status: 'ok' | 'degraded' | 'error';
  path: string;
  isWal: boolean;
  tableCounts?: {
    products: number;
    sales: number;
    repairTickets: number;
    customers: number;
  };
  error?: string;
}

export interface ElectronScannerStatus {
  success: boolean;
  isElectron: boolean;
  isPackaged: boolean;
  isRunning: boolean;
  port?: number;
  error?: string;
}

export interface LicenseData {
  deviceId: string;
  licenseKey: string;
  licenseType: 'trial' | 'lifetime';
  status: string;
  activatedAt: string;
  expiresAt: string | null;
  lastVerifiedAt: number;
}

export interface LicenseVerifyResult {
  valid: boolean;
  licenseType?: 'trial' | 'lifetime';
  status?: string;
  activatedAt?: string;
  expiresAt?: string | null;
  error?: string;
  isOfflineGrace?: boolean;
  isOfflineGraceExpired?: boolean;
  licenseData?: LicenseData;
}

export interface ElectronAPI {
  isElectron: boolean;
  initDatabase: () => Promise<{ success: boolean; isEmpty?: boolean; isNewDatabase?: boolean; error?: string }>;
  getDatabase: () => Promise<{ success: boolean; data?: DatabaseSchema; error?: string }>;
  saveDatabase: (db: DatabaseSchema) => Promise<{ success: boolean; error?: string }>;
  exportBackup: () => Promise<{ success: boolean; data?: string; error?: string }>;
  restoreBackup: (jsonString: string) => Promise<{ success: boolean; data?: DatabaseSchema; error?: string }>;
  getDatabaseHealth: () => Promise<{ success: boolean; health?: ElectronDatabaseHealth; error?: string }>;
  archiveRecord: (module: string, id: string, userId?: string, reason?: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  restoreRecord: (module: string, id: string, userId?: string) => Promise<{ success: boolean; data?: any; error?: string }>;
  permanentDeleteRecord: (module: string, id: string, userRole?: string) => Promise<{ success: boolean; error?: string }>;
  canDeleteRecord: (module: string, id: string) => Promise<{ canDelete: boolean; reason?: string }>;
  getArchivedRecords: (moduleName?: string) => Promise<{ success: boolean; results?: any[]; error?: string }>;
  exportRawRecovery: () => Promise<{ success: boolean; data?: string; error?: string }>;
  discardRawRecovery: () => Promise<{ success: boolean; error?: string }>;
  courierGetCredentialStatus?: (provider: string) => Promise<{ success: boolean; configured?: boolean; secureStorageAvailable?: boolean; legacyPlaintextFound?: boolean; error?: string }>;
  courierSaveCredentials?: (provider: string, credentials: any) => Promise<{ success: boolean; error?: string }>;
  courierRemoveCredentials?: (provider: string) => Promise<{ success: boolean; error?: string }>;
  courierTestConnection?: (provider: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  courierSyncTracking?: (provider: string, trackingNumber: string) => Promise<{ success: boolean; status?: string; history?: any[]; error?: string }>;
  courierCreateShipment?: (provider: string, payload: any) => Promise<{ success: boolean; trackingNumber?: string; importId?: string; outcomeUnknown?: boolean; data?: any; error?: string }>;
  fetchYalidineCenters?: (wilayaId?: string) => Promise<{ success: boolean; centers?: any[]; error?: string }>;
  courierFetchZRTerritories?: (
    options?: { level?: 'wilaya' | 'commune'; parentId?: string }
  ) => Promise<{ success: boolean; territories?: any[]; error?: string }>;
  courierFetchZRHubs?: () => Promise<{ success: boolean; hubs?: any[]; error?: string }>;
  getScannerStatus?: () => Promise<ElectronScannerStatus>;
  getUsbScannerStatus?: () => Promise<any>;
  generateUsbPairingCode?: () => Promise<{ success: boolean; code?: string; expiresInSeconds?: number; error?: string }>;
  revokeUsbDevice?: (deviceId?: string) => Promise<{ success: boolean; error?: string }>;
  setUsbScannerContext?: (context: 'pos' | 'products' | 'auto') => Promise<{ success: boolean; activeContext?: string; error?: string }>;
  saveProductImage?: (base64Data: string, originalName: string) => Promise<{ success: boolean; path?: string; relativePath?: string; error?: string }>;
  deleteProductImage?: (imagePath: string) => Promise<{ success: boolean; error?: string }>;
  saveCabinetLogo?: (base64Data: string, originalName: string) => Promise<{ success: boolean; path?: string; relativePath?: string; error?: string }>;
  deleteCabinetLogo?: (logoPath: string) => Promise<{ success: boolean; error?: string }>;
  printLabels?: (payload: { html: string; labelDimension: string; options?: any }) => Promise<{ success: boolean; cancelled?: boolean; error?: string; note?: string }>;
  exportLabelsPdf?: (payload: { html: string; labelDimension: string; defaultFilename?: string }) => Promise<{ success: boolean; filePath?: string; cancelled?: boolean; error?: string }>;
  printReceiptDirect?: (payload: {
    html?: string;
    html80mm?: string;
    htmlA4?: string;
    printerName?: string;
  }) => Promise<{
    success: boolean;
    printerName?: string;
    format?: 'A4' | '80mm';
    formatUnknown?: boolean;
    cancelled?: boolean;
    error?: string;
  }>;
  getPrinters?: () => Promise<{ success: boolean; printers?: any[]; error?: string }>;
  getDeviceId?: () => Promise<{ success: boolean; deviceId: string }>;
  getStoredLicense?: () => Promise<{ success: boolean; licenseData: LicenseData | null }>;
  saveStoredLicense?: (data: Partial<LicenseData>) => Promise<{ success: boolean; licenseData?: LicenseData; error?: string }>;
  clearStoredLicense?: () => Promise<{ success: boolean; error?: string }>;
  activateLicense?: (payload: { licenseKey: string }) => Promise<LicenseVerifyResult>;
  verifyLicense?: () => Promise<LicenseVerifyResult>;

  // Auto-updater methods
  checkForUpdates?: () => Promise<{
    success: boolean;
    status?: string;
    message?: string;
    currentVersion?: string;
    inProgress?: boolean;
    version?: string | null;
    error?: string;
  }>;
  startUpdateDownload?: () => Promise<{
    success: boolean;
    alreadyDownloaded?: boolean;
    alreadyDownloading?: boolean;
    error?: string;
  }>;
  installUpdate?: () => Promise<{ success: boolean; error?: string }>;
  getUpdateState?: () => Promise<{ success: boolean; state: UpdateStateData }>;
  onUpdateStatus?: (callback: (data: UpdateStateData) => void) => () => void;
  onUpdateProgress?: (callback: (data: UpdateProgressData) => void) => () => void;

  // Medicine Catalogue methods
  searchMedicineCatalogue?: (
    query: string,
    limit?: number
  ) => Promise<{ success: boolean; results: NationalMedicineItem[]; error?: string }>;
  getMedicineCatalogueStats?: () => Promise<{
    success: boolean;
    stats?: {
      totalMedicines: number;
      totalDci: number;
      totalLaboratories: number;
      totalForms: number;
      edition: string;
      importedAt: string;
    };
    error?: string;
  }>;
  importCustomMedicineCatalogue?: (
    items: any[],
    edition?: string
  ) => Promise<{ success: boolean; count?: number; error?: string }>;
  reimportNationalCatalogue?: () => Promise<{
    success: boolean;
    stats?: any;
    error?: string;
  }>;

  // Scanner beep listener
  onScannerBeep?: (callback: () => void) => () => void;
  removeScannerBeepListener?: () => void;
}

export interface UpdateStateData {
  status: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error' | 'dev-mode';
  currentVersion: string;
  availableVersion?: string | null;
  releaseDate?: string | null;
  releaseNotes?: string | null;
  progress?: UpdateProgressData | null;
  error?: string | null;
  lastCheckedAt?: string | null;
  isPackaged?: boolean;
  updaterEnabled?: boolean;
}

export interface UpdateProgressData {
  percent: number;
  bytesPerSecond: number;
  transferred: number;
  total: number;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}
