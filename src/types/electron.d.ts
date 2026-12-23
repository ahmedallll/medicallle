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
  isExistingClinic?: boolean;
  requiresEmployeeLogin?: boolean;
  isDeviceRegistered?: boolean;
  clinic?: {
    id?: string;
    clinicName: string;
    doctorName?: string;
    licenseKey?: string;
  } | null;
}

export interface ClinicDevice {
  id: string;
  clinicId: string;
  deviceId: string;
  userId?: string | null;
  lastUsername?: string | null;
  lastUserDisplayName?: string | null;
  deviceName: string;
  registeredAt: string;
  lastActivityAt: string;
  lastVerifiedAt?: string | null;
  status: 'active' | 'revoked';
  createdAt: string;
}

export interface ClinicInfo {
  id: string;
  licenseKey: string;
  clinicName: string;
  doctorName: string;
  ownerAdminId?: string;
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
  isRevoked?: boolean;
  isUnavailable?: boolean;
  isDifferentClinicConflict?: boolean;
  isDeviceLimitReached?: boolean;
  maxDevices?: number | null;
  activeDevices?: number | null;
  isDeviceRegistered?: boolean;
  setupAuthorizationToken?: string;
  licenseData?: LicenseData;
  isExistingClinic?: boolean;
  isNewClinic?: boolean;
  requiresClinicSetup?: boolean;
  requiresEmployeeLogin?: boolean;
  requiresLicenseActivation?: boolean;
  errorCode?: string;
  clinic?: ClinicInfo | { id?: string; clinicName: string; doctorName?: string; licenseKey?: string };
}

export interface SyncRejectedItem {
  id: number;
  action: string;
  tableName?: string | null;
  recordId?: string | null;
  reason?: string | null;
  createdAt: string;
}

export interface SyncStatusSnapshot {
  success: boolean;
  mode: 'local' | 'remote';
  provider?: 'local' | 'express' | 'supabase';
  isRemote: boolean;
  backendUrl?: string | null;
  backendHostname?: string | null;
  supabaseUrl?: string | null;
  supabaseHostname?: string | null;
  configSource?: string | null;
  isExplicitOverride?: boolean;
  overrideReason?: string | null;
  configError?: string | null;
  status:
    | 'local'
    | 'online'
    | 'offline'
    | 'pending'
    | 'syncing'
    | 'reauth_required'
    | 'revoked'
    | 'cross_employee_pending'
    | 'partial_rejection';
  online: boolean;
  isSyncing: boolean;
  pendingCount: number;
  rejectedCount: number;
  hasForeignPending: boolean;
  rejectedItems: SyncRejectedItem[];
  items: any[];
  lastSyncAt: string | null;
  lastError: string | null;
  isRevoked: boolean;
  reauthRequired: boolean;
  reauthRequiredForSync?: boolean;
  authMode?: 'online' | 'offline' | 'local';
  isOfflineSession?: boolean;
  offlineExpiresAt?: string | null;
  offlineStorageAvailable?: boolean;
}

export interface ElectronAPI {
  isElectron: boolean;
  initDatabase: () => Promise<{ success: boolean; isEmpty?: boolean; isNewDatabase?: boolean; error?: string }>;
  getDatabase: () => Promise<{ success: boolean; data?: DatabaseSchema; isRevoked?: boolean; authExpired?: boolean; syncWarning?: string; error?: string }>;
  saveDatabase: (db: DatabaseSchema) => Promise<{ success: boolean; synced?: boolean; pendingSync?: boolean; isOfflineSession?: boolean; syncError?: string; isRevoked?: boolean; authExpired?: boolean; version?: number; error?: string }>;
  exportBackup: () => Promise<{ success: boolean; data?: string; error?: string }>;
  restoreBackup: (jsonString: string) => Promise<{ success: boolean; data?: DatabaseSchema; error?: string }>;
  getDatabaseHealth: () => Promise<{ success: boolean; health?: ElectronDatabaseHealth; error?: string }>;
  archiveRecord: (module: string, id: string, userId?: string, reason?: string) => Promise<{ success: boolean; data?: any; synced?: boolean; pendingSync?: boolean; isOfflineSession?: boolean; syncError?: string; isRevoked?: boolean; authExpired?: boolean; error?: string }>;
  restoreRecord: (module: string, id: string, userId?: string) => Promise<{ success: boolean; data?: any; synced?: boolean; pendingSync?: boolean; isOfflineSession?: boolean; syncError?: string; isRevoked?: boolean; authExpired?: boolean; error?: string }>;
  permanentDeleteRecord: (module: string, id: string, userRole?: string) => Promise<{ success: boolean; synced?: boolean; pendingSync?: boolean; isOfflineSession?: boolean; syncError?: string; isRevoked?: boolean; authExpired?: boolean; error?: string }>;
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
  resetCurrentDevice?: (payload: {
    token: string;
    confirmation: string;
  }) => Promise<{
    success: boolean;
    deviceId?: string;
    clearedAt?: string;
    isSyncError?: boolean;
    isForbidden?: boolean;
    isRevoked?: boolean;
    authExpired?: boolean;
    pendingCount?: number;
    error?: string;
  }>;
  resetLocalClinicProfile?: (payload: {
    confirmation: string;
  }) => Promise<{
    success: boolean;
    deviceId?: string;
    clearedAt?: string;
    dbPath?: string;
    backupPath?: string;
    sqliteBackupPath?: string;
    jsonBackupPath?: string;
    assetsBackupDir?: string;
    isBackupError?: boolean;
    isSqliteCloseError?: boolean;
    error?: string;
  }>;
  resetLocalClinic?: (payload: {
    confirmation: string;
  }) => Promise<{
    success: boolean;
    deviceId?: string;
    clearedAt?: string;
    dbPath?: string;
    backupPath?: string;
    sqliteBackupPath?: string;
    jsonBackupPath?: string;
    assetsBackupDir?: string;
    isBackupError?: boolean;
    isSqliteCloseError?: boolean;
    error?: string;
  }>;
  activateLicense?: (payload: { licenseKey: string; deviceName?: string }) => Promise<LicenseVerifyResult>;
  verifyLicense?: () => Promise<LicenseVerifyResult>;
  authorizeClinicDevice?: (payload: {
    licenseKey: string;
    deviceId: string;
    username: string;
    password: string;
    deviceName?: string;
  }) => Promise<{
    success: boolean;
    token?: string;
    temporaryToken?: string;
    mustChangePassword?: boolean;
    message?: string;
    session?: any;
    user?: any;
    clinic?: any;
    licenseData?: LicenseData;
    databaseData?: any;
    isRevoked?: boolean;
    isDifferentClinicConflict?: boolean;
    error?: string;
  }>;
  getClinicDevices?: (token: string) => Promise<{ success: boolean; devices?: ClinicDevice[]; error?: string }>;
  revokeClinicDevice?: (token: string, deviceId: string) => Promise<{ success: boolean; error?: string }>;
  getClinicInfo?: (licenseKey: string) => Promise<{ success: boolean; clinic?: ClinicInfo | null; error?: string }>;
  getClinicConnectionStatus?: () => Promise<{
    connected: boolean;
    mode: 'local' | 'remote';
    provider?: 'local' | 'express' | 'supabase';
    backendUrl: string | null;
    backendHostname?: string | null;
    supabaseUrl?: string | null;
    supabaseHostname?: string | null;
    configSource?: string | null;
    isExplicitOverride?: boolean;
    overrideReason?: string | null;
    status?: string;
    error?: string;
  }>;
  getClinicSyncStatus?: () => Promise<SyncStatusSnapshot>;
  flushPendingSync?: () => Promise<{
    success: boolean;
    flushedCount?: number;
    remainingCount?: number;
    rejectedCount?: number;
    rejectedItems?: SyncRejectedItem[];
    crossEmployeeBlocked?: boolean;
    isRevoked?: boolean;
    authExpired?: boolean;
    reauthRequired?: boolean;
    isOfflineSession?: boolean;
    isOffline?: boolean;
    status?: SyncStatusSnapshot;
    error?: string;
  }>;
  reconnectAndSync?: () => Promise<{
    success: boolean;
    flushedCount?: number;
    remainingCount?: number;
    rejectedCount?: number;
    rejectedItems?: SyncRejectedItem[];
    crossEmployeeBlocked?: boolean;
    isRevoked?: boolean;
    authExpired?: boolean;
    reauthRequired?: boolean;
    reauthRequiredForSync?: boolean;
    isOfflineSession?: boolean;
    authMode?: 'online' | 'offline' | 'local';
    isOffline?: boolean;
    version?: number;
    status?: SyncStatusSnapshot;
    error?: string;
  }>;
  dismissRejectedSyncItem?: (id: number) => Promise<{
    success: boolean;
    status?: SyncStatusSnapshot;
    error?: string;
  }>;
  uploadMedicalAttachment?: (payload: {
    patientId: string;
    attachmentId: string;
    fileName: string;
    mimeType: string;
    dataUrl: string;
  }) => Promise<{ success: boolean; fallbackLocal?: boolean; storageBucket?: string; storagePath?: string; error?: string }>;
  getMedicalAttachmentUrl?: (storagePath: string) => Promise<{ success: boolean; fallbackLocal?: boolean; signedUrl?: string; expiresIn?: number; error?: string }>;
  deleteMedicalAttachment?: (storagePath: string) => Promise<{ success: boolean; error?: string }>;
  previewCentralMigration?: (payload: { backendUrl: string }) => Promise<{
    success: boolean;
    canMigrate?: boolean;
    conflict?: boolean;
    existingClinic?: { id: string; clinicName: string; doctorName: string; createdAt: string } | null;
    licenseKey?: string;
    licenseValid?: boolean;
    licenseWarning?: string | null;
    localSummary?: {
      clinicName: string;
      patientsCount: number;
      consultationsCount: number;
      prescriptionsCount: number;
      appointmentsCount: number;
      attachmentsCount: number;
      usersCount: number;
    };
    migrationAuthorizationToken?: string;
    error?: string;
  }>;
  migrateToCentral?: (payload: {
    backendUrl: string;
    adminUsername: string;
    adminPassword: string;
    deviceName?: string;
    migrationAuthorizationToken?: string;
  }) => Promise<{
    success: boolean;
    conflict?: boolean;
    clinicId?: string;
    clinic?: any;
    sessionToken?: string;
    token?: string;
    session?: any;
    backupPath?: string;
    localBackupPath?: string;
    configPath?: string;
    migratedMembersCount?: number;
    uploadedAttachmentsCount?: number;
    version?: number;
    error?: string;
  }>;
  previewSupabaseMigration?: (payload: { supabaseUrl: string; supabasePublishableKey: string }) => Promise<{
    success: boolean;
    canMigrate?: boolean;
    conflict?: boolean;
    existingClinic?: { id: string; clinicName: string; doctorName: string; createdAt: string } | null;
    licenseKey?: string;
    licenseValid?: boolean;
    licenseWarning?: string | null;
    localSummary?: {
      clinicName: string;
      patientsCount: number;
      consultationsCount: number;
      prescriptionsCount: number;
      appointmentsCount: number;
      attachmentsCount: number;
      usersCount: number;
    };
    migrationAuthorizationToken?: string;
    error?: string;
  }>;
  migrateToSupabase?: (payload: {
    supabaseUrl: string;
    supabasePublishableKey: string;
    adminUsername: string;
    adminPassword: string;
    deviceName?: string;
    migrationAuthorizationToken?: string;
  }) => Promise<{
    success: boolean;
    conflict?: boolean;
    clinicId?: string;
    clinic?: any;
    sessionToken?: string;
    token?: string;
    session?: any;
    backupPath?: string;
    localBackupPath?: string;
    configPath?: string;
    migratedMembersCount?: number;
    uploadedAttachmentsCount?: number;
    version?: number;
    error?: string;
  }>;
  onRemoteSyncUpdate?: (callback: (data: { type: 'clinic_data' | 'device_revoked'; version?: number; deviceId?: string; error?: string }) => void) => () => void;
  onSyncStatusChange?: (callback: (data: SyncStatusSnapshot) => void) => () => void;

  // Authentication & Password Recovery methods
  checkSetupStatus?: () => Promise<{ isInitialized: boolean; isSetupComplete: boolean; userCount: number; credCount?: number }>;
  setupInitialCabinet?: (payload: any) => Promise<{ success: boolean; sessionToken?: string; user?: any; emergencyRecoveryCode?: string; error?: string }>;
  login?: (username: string, password: string) => Promise<{ success: boolean; authMode?: 'online' | 'offline' | 'local'; isOfflineSession?: boolean; offlineSessionId?: string; offlineExpiresAt?: string | null; lastOnlineAuthAt?: string | null; offlineExpired?: boolean; rateLimited?: boolean; offlineErrorCode?: string; token?: string; temporaryToken?: string; mustChangePassword?: boolean; session?: any; user?: any; error?: string; message?: string }>;
  validateSession?: (token: string) => Promise<{ valid: boolean; authMode?: 'online' | 'offline' | 'local'; isOfflineSession?: boolean; offlineSessionId?: string; offlineExpiresAt?: string | null; offlineExpired?: boolean; isRevoked?: boolean; session?: any; expired?: boolean; error?: string }>;
  logout?: (token: string) => Promise<{ success: boolean }>;
  lockSession?: (token: string) => Promise<{ success: boolean; error?: string }>;
  unlockSession?: (token: string, password: string) => Promise<{ success: boolean; authMode?: 'online' | 'offline' | 'local'; isOfflineSession?: boolean; offlineSessionId?: string; offlineExpiresAt?: string | null; offlineExpired?: boolean; rateLimited?: boolean; offlineErrorCode?: string; token?: string; session?: any; user?: any; isRevoked?: boolean; isOffline?: boolean; error?: string }>;
  createUserAccount?: (token: string, user: any, password: string) => Promise<{ success: boolean; user?: any; version?: number; conflict?: boolean; error?: string }>;
  updateUserAccess?: (token: string, payload: { userId: string; role: string; customPermissions?: Record<string, boolean> | null }) => Promise<{ success: boolean; user?: any; version?: number; isRevoked?: boolean; error?: string }>;
  changeUserPassword?: (token: string, payload: any) => Promise<{ success: boolean; error?: string }>;
  deleteUserAccount?: (token: string, userId: string) => Promise<{ success: boolean; error?: string }>;
  toggleUserActiveStatus?: (token: string, userId: string, isActive: boolean) => Promise<{ success: boolean; error?: string }>;

  adminResetEmployeePassword?: (token: string, employeeUserId: string, adminPassword: string) => Promise<{ success: boolean; temporaryPassword?: string; employeeUsername?: string; message?: string; error?: string }>;
  completeForcedPasswordChange?: (payload: { temporaryToken: string; currentTemporaryPassword?: string; newPassword: string }) => Promise<{ success: boolean; token?: string; session?: any; message?: string; error?: string }>;
  emergencyRecoverAdmin?: (payload: { recoveryCode: string; newPassword: string; confirmIntent: boolean }) => Promise<{ success: boolean; newRecoveryCode?: string; message?: string; error?: string }>;
  generateFirstRecoveryCode?: (token: string, adminPassword: string) => Promise<{ success: boolean; recoveryCode?: string; message?: string; error?: string }>;
  getRecoveryCodeStatus?: (token: string) => Promise<{ success: boolean; hasActiveCode?: boolean; createdAt?: string | null; error?: string }>;
  isEmailConfigured?: () => Promise<{ configured: boolean }>;
  requestEmailRecovery?: (email: string) => Promise<{ success: boolean; isConfigured?: boolean; message?: string; error?: string }>;
  verifyEmailRecovery?: (payload: { email: string; code: string; newPassword: string }) => Promise<{ success: boolean; message?: string; error?: string }>;
  getSecurityAuditLogs?: (token: string, limit?: number) => Promise<{ success: boolean; logs?: any[]; error?: string }>;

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
