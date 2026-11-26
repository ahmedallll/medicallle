/**
 * MediFlow DZ — Storage Repository Layer
 * Medical practice data access layer with strict transaction validation,
 * collision-free reference generation, SQLite / localStorage synchronization,
 * and robust patient safety validation.
 */

import type {
  DatabaseSchema,
  Patient,
  Consultation,
  Prescription,
  PrescriptionType,
  Medication,
  Appointment,
  WaitingQueueEntry,
  MedicalDocument,
  MedicalAct,
  BillingRecord,
  InternalMessage,
  UserAccount,
  ClinicSettings,
  AppointmentStatus,
  WaitingStatus,
  PatientMedicalHistoryEntry,
  HistoryModificationRecord,
  PatientVitalEntry,
  ClinicalTemplate,
  ClinicalTemplateCategory,
  LabAnalysisItem,
  LabPanel,
  MedicalAttachment,
  PaymentTransaction,
  BillingPaymentMethod,
} from '../types';
import {
  getFreshEmptyData,
  getFreshDemoData,
  DEFAULT_CLINICAL_TEMPLATES,
  DEFAULT_LAB_CATALOGUE,
  DEFAULT_LAB_PANELS,
} from './mockData';

const STORAGE_KEY = 'mediflow_dz_database_v1';
const RAW_BACKUP_KEY = 'mediflow_dz_database_raw_backup';
const RAW_BACKUP_ARCHIVE_KEY = 'mediflow_dz_database_raw_backup_archive';
const RECOVERY_PENDING_KEY = 'mediflow_dz_recovery_pending';

export interface StorageOperationResult<T = void> {
  success: boolean;
  data?: T;
  error?: string;
}

export class StorageRepository {
  public static isWriteBlocked = false;
  private static cachedDb: DatabaseSchema | undefined = undefined;
  public static isElectron = Boolean(typeof window !== 'undefined' && (window as any).electronAPI?.isElectron);
  private static isInitialized = false;

  /** Deeply clone a database schema to isolate mutations */
  public static cloneDatabase(db: DatabaseSchema): DatabaseSchema {
    return JSON.parse(JSON.stringify(db));
  }

  private static writeQueue: Promise<any> = Promise.resolve();

  /** Serializes database writes and ensures cache is fresh */
  public static async withWriteLock<T>(
    op: () => Promise<StorageOperationResult<T>> | StorageOperationResult<T>
  ): Promise<StorageOperationResult<T>> {
    const prev = this.writeQueue;
    let release: () => void;
    this.writeQueue = new Promise<void>((res) => {
      release = res;
    });
    try {
      await prev;
      if (typeof window !== 'undefined' && (window as any).electronAPI?.isElectron) {
        const getRes = await (window as any).electronAPI.getDatabase();
        if (!getRes.success && (getRes.isRevoked || getRes.authExpired)) {
          window.dispatchEvent(new CustomEvent('mediflow_auth_revoked', { detail: { isRevoked: getRes.isRevoked, error: getRes.error } }));
          return {
            success: false,
            error: getRes.error || 'Session invalide ou poste révoqué.',
          };
        }
        if (getRes.success && getRes.data) {
          this.cachedDb = getRes.data;
        }
      }
      return await op();
    } catch (err: any) {
      return { success: false, error: err?.message || String(err) };
    } finally {
      release!();
    }
  }

  private static DEMO_PATIENT_IDS = new Set(['pat-1', 'pat-2', 'pat-3', 'pat-4']);
  private static DEMO_PATIENT_REFS = new Set(['PAT-2026-0001', 'PAT-2026-0002', 'PAT-2026-0003', 'PAT-2026-0004']);
  private static DEMO_APPT_IDS = new Set(['rdv-1', 'rdv-2', 'rdv-3', 'rdv-4']);
  private static DEMO_APPT_REFS = new Set(['RDV-2026-001', 'RDV-2026-002', 'RDV-2026-003', 'RDV-2026-004']);
  private static DEMO_WAIT_IDS = new Set(['wait-1', 'wait-2']);
  private static DEMO_CONS_IDS = new Set(['cs-1']);
  private static DEMO_CONS_REFS = new Set(['CS-2026-0089']);
  private static DEMO_ORD_IDS = new Set(['ord-1']);
  private static DEMO_ORD_REFS = new Set(['ORD-2026-0089']);
  private static DEMO_FAC_IDS = new Set(['fac-1']);
  private static DEMO_FAC_REFS = new Set(['FAC-2026-0089']);
  private static DEMO_DOC_IDS = new Set(['doc-1']);
  private static DEMO_DOC_REFS = new Set(['DOC-2026-0034']);
  private static DEMO_MSG_IDS = new Set(['msg-1']);
  private static DEMO_MED_IDS = new Set(Array.from({ length: 15 }, (_, i) => `med-${i + 1}`));
  private static DEMO_ACT_IDS = new Set(Array.from({ length: 7 }, (_, i) => `act-${i + 1}`));
  private static DEMO_USER_IDS = new Set(['usr-1', 'usr-2', 'usr-3']);

  /** Check if database payload contains any residual fictitious demo records */
  public static hasDemoRecords(db: DatabaseSchema): boolean {
    if (!db) return false;
    const hasDemoPatients = (db.patients || []).some(
      (p) => this.DEMO_PATIENT_IDS.has(p.id) || this.DEMO_PATIENT_REFS.has(p.reference)
    );
    const hasDemoAppts = (db.appointments || []).some(
      (a) => this.DEMO_APPT_IDS.has(a.id) || this.DEMO_APPT_REFS.has(a.reference)
    );
    const hasDemoWait = (db.waitingQueue || []).some((w) => this.DEMO_WAIT_IDS.has(w.id));
    const hasDemoCons = (db.consultations || []).some(
      (c) => this.DEMO_CONS_IDS.has(c.id) || this.DEMO_CONS_REFS.has(c.reference)
    );
    const hasDemoOrd = (db.prescriptions || []).some(
      (rx) => this.DEMO_ORD_IDS.has(rx.id) || this.DEMO_ORD_REFS.has(rx.reference)
    );
    const hasDemoFac = (db.billingRecords || []).some(
      (b) => this.DEMO_FAC_IDS.has(b.id) || this.DEMO_FAC_REFS.has(b.reference)
    );
    const hasDemoDoc = (db.medicalDocuments || []).some(
      (d) => this.DEMO_DOC_IDS.has(d.id) || this.DEMO_DOC_REFS.has(d.reference)
    );
    const hasDemoMsg = (db.internalMessages || []).some((m) => this.DEMO_MSG_IDS.has(m.id));
    const hasDemoMeds = (db.medications || []).some((m) => this.DEMO_MED_IDS.has(m.id));
    const hasDemoActs = (db.medicalActs || []).some((a) => this.DEMO_ACT_IDS.has(a.id));
    const hasDemoClinic =
      db.settings?.clinicName === 'Cabinet Médical MediFlow' ||
      db.settings?.doctorName === 'Dr. A. Benali';

    return (
      hasDemoPatients ||
      hasDemoAppts ||
      hasDemoWait ||
      hasDemoCons ||
      hasDemoOrd ||
      hasDemoFac ||
      hasDemoDoc ||
      hasDemoMsg ||
      hasDemoMeds ||
      hasDemoActs ||
      hasDemoClinic
    );
  }

  /** Safe non-destructive purge of demonstration records while preserving user accounts & settings */
  public static sanitizeAndPurgeDemoData(db: DatabaseSchema): DatabaseSchema {
    if (!db) return db;

    const cleaned: DatabaseSchema = {
      ...db,
      patients: (db.patients || []).filter(
        (p) => !this.DEMO_PATIENT_IDS.has(p.id) && !this.DEMO_PATIENT_REFS.has(p.reference)
      ),
      consultations: (db.consultations || []).filter(
        (c) => !this.DEMO_CONS_IDS.has(c.id) && !this.DEMO_CONS_REFS.has(c.reference)
      ),
      prescriptions: (db.prescriptions || []).filter(
        (rx) => !this.DEMO_ORD_IDS.has(rx.id) && !this.DEMO_ORD_REFS.has(rx.reference)
      ),
      appointments: (db.appointments || []).filter(
        (a) => !this.DEMO_APPT_IDS.has(a.id) && !this.DEMO_APPT_REFS.has(a.reference)
      ),
      waitingQueue: (db.waitingQueue || []).filter(
        (w) => !this.DEMO_WAIT_IDS.has(w.id) && (!w.patientId || !this.DEMO_PATIENT_IDS.has(w.patientId))
      ),
      medicalDocuments: (db.medicalDocuments || []).filter(
        (d) => !this.DEMO_DOC_IDS.has(d.id) && !this.DEMO_DOC_REFS.has(d.reference)
      ),
      billingRecords: (db.billingRecords || []).filter(
        (b) => !this.DEMO_FAC_IDS.has(b.id) && !this.DEMO_FAC_REFS.has(b.reference)
      ),
      internalMessages: (db.internalMessages || []).filter(
        (m) => !this.DEMO_MSG_IDS.has(m.id)
      ),
      medications: (db.medications || []).filter((m) => !this.DEMO_MED_IDS.has(m.id)),
      medicalActs: (db.medicalActs || []).filter((a) => !this.DEMO_ACT_IDS.has(a.id)),
      users: (db.users || []).filter(
        (u) => !this.DEMO_USER_IDS.has(u.id) || (u.username !== 'admin' && u.username !== 'medecin' && u.username !== 'secretaire')
      ),
    };

    if (cleaned.settings) {
      if (cleaned.settings.clinicName === 'Cabinet Médical MediFlow') {
        cleaned.settings.clinicName = '';
      }
      if (cleaned.settings.doctorName === 'Dr. A. Benali') {
        cleaned.settings.doctorName = '';
      }
      if (cleaned.settings.phone === '0550 12 34 56') {
        cleaned.settings.phone = '';
      }
      if (cleaned.settings.email === 'contact@mediflow-dz.com') {
        cleaned.settings.email = '';
      }
      if (cleaned.settings.address === '12 Rue Didouche Mourad, Alger') {
        cleaned.settings.address = '';
      }
      if (cleaned.settings.orderNumber === 'MD-16-8924') {
        cleaned.settings.orderNumber = '';
      }
    }

    return cleaned;
  }

  /**
   * Initialize authoritative storage layer.
   */
  public static async init(onStep?: (step: 'initializing' | 'loading' | 'ready') => void): Promise<StorageOperationResult<DatabaseSchema>> {
    onStep?.('initializing');
    if (typeof window !== 'undefined' && (window as any).electronAPI?.isElectron) {
      try {
        const initRes = await (window as any).electronAPI.initDatabase();
        if (!initRes.success) {
          this.isWriteBlocked = true;
          return { success: false, error: initRes.error || 'Erreur d\'initialisation SQLite.' };
        }

        onStep?.('loading');
        const getRes = await (window as any).electronAPI.getDatabase();
        if (!getRes.success || !getRes.data) {
          this.isWriteBlocked = true;
          return { success: false, error: getRes.error || 'Impossible de lire les données SQLite.' };
        }

        let rawDb = getRes.data;
        if (this.hasDemoRecords(rawDb)) {
          const purged = this.sanitizeAndPurgeDemoData(rawDb);
          const saveRes = await (window as any).electronAPI.saveDatabase(purged);
          if (!saveRes || !saveRes.success) {
            this.isWriteBlocked = true;
            return {
              success: false,
              error: saveRes?.error || 'Échec d\'enregistrement SQLite lors du nettoyage des données de démonstration.',
            };
          }
          rawDb = purged;
        }

        this.cachedDb = rawDb;
        this.isWriteBlocked = false;
        this.isInitialized = true;
        onStep?.('ready');
        return { success: true, data: this.cachedDb };
      } catch (err: any) {
        this.isWriteBlocked = true;
        return { success: false, error: `Erreur inattendue lors de l'initialisation: ${err?.message || String(err)}` };
      }
    }

    // Web browser mode
    onStep?.('loading');
    this.cachedDb = this.getDatabaseInternal();
    this.isInitialized = true;
    onStep?.('ready');
    return { success: true, data: this.cachedDb };
  }

  /** Minimal shape guard for MediFlow database */
  private static hasMinimumDatabaseShape(value: any): value is DatabaseSchema {
    const requiredArrays = [
      'patients',
      'consultations',
      'prescriptions',
      'medications',
      'appointments',
      'waitingQueue',
      'medicalDocuments',
      'medicalActs',
      'billingRecords',
      'internalMessages',
      'users',
    ];
    return Boolean(
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      requiredArrays.every((key) => Array.isArray(value[key])) &&
      value.settings &&
      typeof value.settings === 'object' &&
      typeof value.settings.clinicName === 'string'
    );
  }

  public static isRecoveryPending(): boolean {
    try {
      return localStorage.getItem(RECOVERY_PENDING_KEY) === '1';
    } catch {
      return false;
    }
  }

  /**
   * Synchronously return current committed database state from memory cache.
   */
  public static getDatabase(): DatabaseSchema {
    if (this.cachedDb) {
      return this.cloneDatabase(this.cachedDb);
    }
    const db = this.getDatabaseInternal();
    this.cachedDb = db;
    return this.cloneDatabase(db);
  }

  /**
   * Internal browser localStorage database loader.
   */
  private static getDatabaseInternal(): DatabaseSchema {
    try {
      if (typeof localStorage === 'undefined') {
        return getFreshEmptyData();
      }
      const dataStr = localStorage.getItem(STORAGE_KEY);

      if (dataStr === null) {
        // First run in web mode: initialize completely empty database for new clinic
        const emptyData = getFreshEmptyData();
        this.saveDatabaseInternal(emptyData);
        return emptyData;
      }

      let parsed: any;
      try {
        parsed = JSON.parse(dataStr);
      } catch (jsonErr) {
        const fallback = getFreshEmptyData();
        return fallback;
      }

      if (!this.hasMinimumDatabaseShape(parsed)) {
        const fallback = getFreshEmptyData();
        this.saveDatabaseInternal(fallback);
        return fallback;
      }

      if (this.hasDemoRecords(parsed)) {
        parsed = this.sanitizeAndPurgeDemoData(parsed);
        this.saveDatabaseInternal(parsed);
      }

      if (!parsed.patientMedicalHistories) parsed.patientMedicalHistories = [];
      if (!parsed.patientVitalEntries) parsed.patientVitalEntries = [];
      if (!parsed.clinicalTemplates || parsed.clinicalTemplates.length === 0) parsed.clinicalTemplates = [...DEFAULT_CLINICAL_TEMPLATES];
      if (!parsed.medicalAttachments) parsed.medicalAttachments = [];
      if (!parsed.labCatalogues || parsed.labCatalogues.length === 0) parsed.labCatalogues = [...DEFAULT_LAB_CATALOGUE];
      if (!parsed.labPanels || parsed.labPanels.length === 0) parsed.labPanels = [...DEFAULT_LAB_PANELS];

      this.isWriteBlocked = false;
      return parsed as DatabaseSchema;
    } catch (error) {
      console.error('Critical error loading MediFlow database:', error);
      const fallback = getFreshEmptyData();
      return fallback;
    }
  }

  /** Internal persistence method for browser storage. */
  private static saveDatabaseInternal(db: DatabaseSchema): StorageOperationResult<void> {
    try {
      if (typeof localStorage === 'undefined') {
        return { success: true };
      }
      const serialized = JSON.stringify(db);
      localStorage.setItem(STORAGE_KEY, serialized);
      return { success: true };
    } catch (error) {
      console.error('Failed to persist database to localStorage:', error);
      return {
        success: false,
        error: 'Échec d\'enregistrement local. Le stockage du navigateur est saturé ou bloqué.',
      };
    }
  }

  /** Persist candidate business changes asynchronously into SQLite or localStorage. */
  public static async saveDatabase(candidateDb: DatabaseSchema): Promise<StorageOperationResult<void>> {
    const isElectronEnv = typeof window !== 'undefined' && (window as any).electronAPI?.isElectron;

    if (!this.hasMinimumDatabaseShape(candidateDb)) {
      return {
        success: false,
        error: 'Le schéma de données médicales est incomplet ou invalide.',
      };
    }

    if (isElectronEnv) {
      const electronRes = await (window as any).electronAPI.saveDatabase(candidateDb);
      if (!electronRes.success) {
        if ((electronRes.isRevoked || electronRes.authExpired) && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent('mediflow_auth_revoked', { detail: { isRevoked: electronRes.isRevoked, error: electronRes.error } }));
        }
        return {
          success: false,
          error: electronRes.error || 'Erreur lors de l\'enregistrement dans la base SQLite.',
        };
      }
      this.cachedDb = this.cloneDatabase(candidateDb);
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && candidateDb.settings) {
        window.dispatchEvent(new CustomEvent('mediflow_settings_changed', { detail: candidateDb.settings }));
      }
      return { success: true };
    }

    const saveResult = this.saveDatabaseInternal(candidateDb);
    if (saveResult.success) {
      this.cachedDb = this.cloneDatabase(candidateDb);
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && candidateDb.settings) {
        window.dispatchEvent(new CustomEvent('mediflow_settings_changed', { detail: candidateDb.settings }));
      }
    }
    return saveResult;
  }

  /** Update in-memory cache from an already-persisted central/SQLite snapshot without triggering a duplicate write */
  public static applySyncedDatabase(syncedDb: DatabaseSchema): void {
    if (!this.hasMinimumDatabaseShape(syncedDb)) return;
    this.cachedDb = this.cloneDatabase(syncedDb);
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && syncedDb.settings) {
      window.dispatchEvent(new CustomEvent('mediflow_settings_changed', { detail: syncedDb.settings }));
    }
  }

  /** Clears in-memory DB cache and clinic-scoped browser storage after a trusted device reset */
  public static clearClinicLocalState(): void {
    this.cachedDb = undefined;
    this.isWriteBlocked = false;
    this.isInitialized = false;

    if (typeof sessionStorage !== 'undefined') {
      try {
        sessionStorage.removeItem('mediflow.activeModule');
        sessionStorage.removeItem('mediflow_dz_session_v1');
      } catch {}
    }

    if (typeof localStorage !== 'undefined') {
      const clinicStorageKeys = [
        STORAGE_KEY,
        RAW_BACKUP_KEY,
        RAW_BACKUP_ARCHIVE_KEY,
        RECOVERY_PENDING_KEY,
        'mediflow_cabinet_logo_v1',
        'techdesk_web_license_config',
      ];
      for (const key of clinicStorageKeys) {
        try {
          localStorage.removeItem(key);
        } catch {}
      }
    }
  }

  /** Check database health in Electron or Web mode */
  public static async getDatabaseHealth(): Promise<{ status: string; path: string; isWal?: boolean; error?: string }> {
    if (typeof window !== 'undefined' && (window as any).electronAPI?.isElectron) {
      const res = await (window as any).electronAPI.getDatabaseHealth();
      if (res.success && res.health) {
        return {
          status: res.health.status,
          path: res.health.path,
          isWal: res.health.isWal,
        };
      }
      return {
        status: 'error',
        path: 'mediflow-dz.sqlite',
        error: res.error || 'Impossible de joindre le moteur SQLite.',
      };
    }
    return {
      status: 'ok',
      path: 'Navigateur LocalStorage (Mode Démo Web)',
      isWal: false,
    };
  }

  /** Reset to clean demo data */
  public static async resetDemoData(): Promise<StorageOperationResult<DatabaseSchema>> {
    const demo = getFreshDemoData();
    const saveRes = await this.saveDatabase(demo);
    if (!saveRes.success) {
      return { success: false, error: saveRes.error || 'Échec de réinitialisation.' };
    }
    return { success: true, data: demo };
  }

  /** Reset to completely empty database */
  public static async resetEmptyData(): Promise<StorageOperationResult<DatabaseSchema>> {
    const empty = getFreshEmptyData();
    const saveRes = await this.saveDatabase(empty);
    if (!saveRes.success) {
      return { success: false, error: saveRes.error || 'Échec de réinitialisation.' };
    }
    return { success: true, data: empty };
  }

  /** Export backup JSON */
  public static async exportBackupJSON(): Promise<StorageOperationResult<string>> {
    if (typeof window !== 'undefined' && (window as any).electronAPI?.isElectron) {
      return (window as any).electronAPI.exportBackup();
    }
    try {
      const db = this.getDatabase();
      const jsonStr = JSON.stringify(db, null, 2);
      return { success: true, data: jsonStr };
    } catch {
      return { success: false, error: 'Erreur lors de la préparation de la sauvegarde.' };
    }
  }

  /** Import backup JSON */
  public static async importBackupJSON(jsonStr: string): Promise<StorageOperationResult<DatabaseSchema>> {
    try {
      if (!jsonStr || !jsonStr.trim()) {
        return { success: false, error: 'Fichier de sauvegarde vide ou invalide.' };
      }
      const parsed = JSON.parse(jsonStr);
      if (!this.hasMinimumDatabaseShape(parsed)) {
        return { success: false, error: 'Format de sauvegarde MediFlow DZ invalide.' };
      }

      if (typeof window !== 'undefined' && (window as any).electronAPI?.isElectron) {
        const restoreRes = await (window as any).electronAPI.restoreBackup(jsonStr);
        if (restoreRes.success && restoreRes.data) {
          this.cachedDb = this.cloneDatabase(restoreRes.data);
          return { success: true, data: this.cloneDatabase(restoreRes.data) };
        }
        return { success: false, error: restoreRes.error || 'Échec de restauration SQLite.' };
      }

      const saveResult = this.saveDatabaseInternal(parsed);
      if (!saveResult.success) {
        return { success: false, error: saveResult.error };
      }
      this.cachedDb = this.cloneDatabase(parsed);
      return { success: true, data: parsed };
    } catch (err: any) {
      return { success: false, error: `Erreur d'importation: ${err.message || String(err)}` };
    }
  }

  /**
   * Collision-free business reference generator (e.g. PAT-2026-0042)
   */
  public static generateUniqueRef(prefix: string): string {
    const db = this.getDatabase();
    const year = new Date().getFullYear();

    for (let attempts = 0; attempts < 1000; attempts++) {
      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const candidate = `${prefix}-${year}-${randomNum}`;

      const existsInPatients = db.patients.some((p) => p.reference === candidate);
      const existsInConsultations = db.consultations.some((c) => c.reference === candidate);
      const existsInPrescriptions = db.prescriptions.some((rx) => rx.reference === candidate);
      const existsInAppointments = db.appointments.some((a) => a.reference === candidate);
      const existsInDocuments = db.medicalDocuments.some((d) => d.reference === candidate);
      const existsInBilling = db.billingRecords.some((b) => b.reference === candidate);

      if (
        !existsInPatients &&
        !existsInConsultations &&
        !existsInPrescriptions &&
        !existsInAppointments &&
        !existsInDocuments &&
        !existsInBilling
      ) {
        return candidate;
      }
    }

    return `${prefix}-${year}-${Date.now().toString().slice(-4)}`;
  }

  // ==================== CLINIC SETTINGS ====================

  public static getSettings(): ClinicSettings {
    const raw = this.getDatabase().settings;
    return {
      ...raw,
      prescriptionPaperSize:
        raw?.prescriptionPaperSize === 'A4' || raw?.prescriptionPaperSize === 'A5'
          ? raw.prescriptionPaperSize
          : 'A5',
      medicalDocumentPaperSize:
        raw?.medicalDocumentPaperSize === 'A4' || raw?.medicalDocumentPaperSize === 'A5'
          ? raw.medicalDocumentPaperSize
          : 'A4',
    };
  }

  public static async saveSettings(settings: ClinicSettings): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const normalizedSettings: ClinicSettings = {
        ...settings,
        prescriptionPaperSize:
          settings?.prescriptionPaperSize === 'A4' || settings?.prescriptionPaperSize === 'A5'
            ? settings.prescriptionPaperSize
            : 'A5',
        medicalDocumentPaperSize:
          settings?.medicalDocumentPaperSize === 'A4' || settings?.medicalDocumentPaperSize === 'A5'
            ? settings.medicalDocumentPaperSize
            : 'A4',
      };
      db.settings = normalizedSettings;
      const res = await this.saveDatabase(db);
      if (res.success && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('mediflow_settings_changed', { detail: normalizedSettings }));
      }
      return res;
    });
  }

  // ==================== PATIENTS ====================

  public static getPatients(): Patient[] {
    return this.getDatabase().patients.filter((p) => !p.archived);
  }

  public static getPatientById(id: string): Patient | undefined {
    return this.getDatabase().patients.find((p) => p.id === id);
  }

  public static async addPatient(
    patientData: Omit<Patient, 'id' | 'reference' | 'createdAt' | 'updatedAt'>
  ): Promise<StorageOperationResult<Patient>> {
    return this.withWriteLock(async () => {
      if (!patientData.firstName?.trim() || !patientData.lastName?.trim()) {
        return { success: false, error: 'Le nom et le prénom du patient sont obligatoires.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      const newPatient: Patient = {
        ...patientData,
        phone: patientData.phone?.trim() || '',
        id: `pat-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('PAT'),
        createdAt: now,
        updatedAt: now,
      };

      db.patients.unshift(newPatient);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newPatient };
    });
  }

  public static async updatePatient(
    id: string,
    updates: Partial<Patient>
  ): Promise<StorageOperationResult<Patient>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.patients.findIndex((p) => p.id === id);
      if (idx === -1) {
        return { success: false, error: 'Patient introuvable.' };
      }

      const updatedPatient: Patient = {
        ...db.patients[idx],
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      db.patients[idx] = updatedPatient;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updatedPatient };
    });
  }

  public static async archivePatient(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const p = db.patients.find((pt) => pt.id === id);
      if (!p) return { success: false, error: 'Patient introuvable.' };
      p.archived = true;
      p.updatedAt = new Date().toISOString();
      return this.saveDatabase(db);
    });
  }

  // ==================== CONSULTATIONS ====================

  public static getConsultations(): Consultation[] {
    return this.getDatabase().consultations.filter((c) => !c.archived);
  }

  public static getConsultationsByPatient(patientId: string): Consultation[] {
    return this.getDatabase().consultations.filter((c) => c.patientId === patientId && !c.archived);
  }

  public static async addConsultation(
    consultationData: Omit<Consultation, 'id' | 'reference' | 'createdAt' | 'updatedAt'>
  ): Promise<StorageOperationResult<Consultation>> {
    return this.withWriteLock(async () => {
      if (!consultationData.patientId) {
        return { success: false, error: 'Veuillez sélectionner un patient valide.' };
      }
      if (!consultationData.reason?.trim()) {
        return { success: false, error: 'Le motif de consultation est obligatoire.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      const newConsultation: Consultation = {
        ...consultationData,
        id: `cs-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('CS'),
        createdAt: now,
        updatedAt: now,
      };

      db.consultations.unshift(newConsultation);

      // If consultation is finalized, auto-generate billing record if fee > 0
      if (newConsultation.fee > 0) {
        const billingRecord: BillingRecord = {
          id: `fac-${Date.now()}`,
          reference: this.generateUniqueRef('FAC'),
          date: newConsultation.date,
          patientId: newConsultation.patientId,
          patientName: newConsultation.patientName,
          consultationId: newConsultation.id,
          acts: [{ name: 'Consultation médicale', price: newConsultation.fee, quantity: 1 }],
          totalAmount: newConsultation.fee,
          amountPaid: newConsultation.billingStatus === 'PAID' ? newConsultation.fee : 0,
          balanceDue: newConsultation.billingStatus === 'PAID' ? 0 : newConsultation.fee,
          paymentMethod: 'ESPECES',
          status: newConsultation.billingStatus,
          createdAt: now,
          updatedAt: now,
        };
        db.billingRecords.unshift(billingRecord);
      }

      // If patient was in waiting queue, mark as completed
      const queueIdx = db.waitingQueue.findIndex((q) => q.patientId === newConsultation.patientId && q.status !== 'COMPLETED' && q.status !== 'CANCELLED');
      if (queueIdx !== -1) {
        db.waitingQueue[queueIdx].status = 'COMPLETED';
        db.waitingQueue[queueIdx].completedAt = now;
        db.waitingQueue[queueIdx].updatedAt = now;
      }

      // If patient had an appointment today, mark as completed
      const todayStr = newConsultation.date.slice(0, 10);
      const apptIdx = db.appointments.findIndex((a) => a.patientId === newConsultation.patientId && a.date === todayStr && a.status !== 'COMPLETED' && a.status !== 'CANCELLED');
      if (apptIdx !== -1) {
        db.appointments[apptIdx].status = 'COMPLETED';
        db.appointments[apptIdx].updatedAt = now;
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newConsultation };
    });
  }

  public static async updateConsultation(
    id: string,
    updates: Partial<Consultation> & { amendmentNote?: string; amendmentAuthor?: string }
  ): Promise<StorageOperationResult<Consultation>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.consultations.findIndex((c) => c.id === id);
      if (idx === -1) {
        return { success: false, error: 'Consultation introuvable.' };
      }

      const existing = db.consultations[idx];

      if (existing.status === 'FINALIZED') {
        // Finalized consultations preserve all original clinical fields
        const amendments = [...(existing.amendments || [])];
        const author = updates.amendmentAuthor || 'Dr. Praticien';
        const note = updates.amendmentNote || updates.observations || 'Addendum / rectification apportée à la consultation clôturée.';

        amendments.push({
          id: `amd-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          date: new Date().toISOString(),
          author,
          note,
        });

        const updated: Consultation = {
          ...existing, // Preserve original clinical record
          amendments,
          updatedAt: new Date().toISOString(),
        };
        db.consultations[idx] = updated;

        const saveRes = await this.saveDatabase(db);
        if (!saveRes.success) return { success: false, error: saveRes.error };
        return { success: true, data: updated };
      }

      // Draft consultation: update normally
      const updated: Consultation = {
        ...existing,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      db.consultations[idx] = updated;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updated };
    });
  }

  // ==================== PRESCRIPTIONS ====================

  public static getPrescriptions(): Prescription[] {
    return this.getDatabase().prescriptions.filter((rx) => !rx.archived);
  }

  public static getPrescriptionsByPatient(patientId: string): Prescription[] {
    return this.getDatabase().prescriptions.filter((rx) => rx.patientId === patientId && !rx.archived);
  }

  private static readonly VALID_PRESCRIPTION_TYPES: readonly PrescriptionType[] = [
    'STANDARD',
    'CHRONIQUE',
    'URGENCE',
    'RENOUVELLEMENT',
  ];

  private static normalizePrescriptionType(type: unknown): PrescriptionType {
    if (
      typeof type === 'string' &&
      (this.VALID_PRESCRIPTION_TYPES as readonly string[]).includes(type)
    ) {
      return type as PrescriptionType;
    }
    return 'STANDARD';
  }

  public static async addPrescription(
    prescriptionData: Omit<Prescription, 'id' | 'reference' | 'createdAt'>
  ): Promise<StorageOperationResult<Prescription>> {
    return this.withWriteLock(async () => {
      if (!prescriptionData.patientId) {
        return { success: false, error: 'Veuillez sélectionner un patient.' };
      }
      if (!prescriptionData.items || prescriptionData.items.length === 0) {
        return { success: false, error: 'L\'ordonnance doit contenir au moins un médicament.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      const newPrescription: Prescription = {
        ...prescriptionData,
        type: this.normalizePrescriptionType(prescriptionData.type),
        id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('ORD'),
        createdAt: now,
        updatedAt: now,
      };

      db.prescriptions.unshift(newPrescription);

      // Link to consultation if consultationId provided
      if (newPrescription.consultationId) {
        const cs = db.consultations.find((c) => c.id === newPrescription.consultationId);
        if (cs) {
          cs.linkedPrescriptionId = newPrescription.id;
          cs.updatedAt = now;
        }
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newPrescription };
    });
  }

  public static async updatePrescription(
    id: string,
    updates: Partial<Prescription>
  ): Promise<StorageOperationResult<Prescription>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.prescriptions.findIndex((p) => p.id === id);
      if (idx === -1) {
        return { success: false, error: 'Ordonnance introuvable.' };
      }

      const existing = db.prescriptions[idx];
      const targetPatientId = updates.patientId || existing.patientId;
      if (!targetPatientId) {
        return { success: false, error: 'Veuillez sélectionner un patient.' };
      }

      const patient = db.patients.find((p) => p.id === targetPatientId);
      if (!patient) {
        return { success: false, error: 'Patient introuvable dans la base de données.' };
      }

      const updatedItems = updates.items || existing.items;
      if (!updatedItems || updatedItems.length === 0) {
        return { success: false, error: 'L\'ordonnance doit contenir au moins un médicament.' };
      }

      const patientName = `${patient.lastName.toUpperCase()} ${patient.firstName}`;
      const now = new Date().toISOString();

      const updatedPrescription: Prescription = {
        ...existing,
        ...updates,
        id: existing.id, // Preserve original ID
        reference: existing.reference, // Preserve original reference
        createdAt: existing.createdAt, // Preserve original creation timestamp
        updatedAt: now,
        patientId: targetPatientId,
        patientName,
        type: this.normalizePrescriptionType(updates.type ?? existing.type),
        items: updatedItems,
      };

      db.prescriptions[idx] = updatedPrescription;

      // Link to consultation if consultationId provided
      if (updatedPrescription.consultationId) {
        const cs = db.consultations.find((c) => c.id === updatedPrescription.consultationId);
        if (cs) {
          cs.linkedPrescriptionId = updatedPrescription.id;
          cs.updatedAt = now;
        }
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updatedPrescription };
    });
  }

  public static async deletePrescription(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      db.prescriptions = db.prescriptions.filter((p) => p.id !== id);
      return this.saveDatabase(db);
    });
  }

  // ==================== MEDICATIONS CATALOGUE ====================

  public static getMedications(): Medication[] {
    return this.getDatabase().medications.filter((m) => !m.archived);
  }

  public static async addMedication(
    medData: Omit<Medication, 'id'>
  ): Promise<StorageOperationResult<Medication>> {
    return this.withWriteLock(async () => {
      if (!medData.brandName?.trim()) {
        return { success: false, error: 'Le nom commercial est obligatoire.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const newMed: Medication = {
        ...medData,
        genericName: medData.genericName?.trim() || '',
        id: `med-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        updatedAt: new Date().toISOString(),
      };

      db.medications.unshift(newMed);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newMed };
    });
  }

  public static async updateMedication(
    id: string,
    updates: Partial<Medication>
  ): Promise<StorageOperationResult<Medication>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.medications.findIndex((m) => m.id === id);
      if (idx === -1) return { success: false, error: 'Médicament introuvable.' };

      const updated = { ...db.medications[idx], ...updates, updatedAt: new Date().toISOString() };
      db.medications[idx] = updated;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updated };
    });
  }

  public static async toggleFavoriteMedication(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const med = db.medications.find((m) => m.id === id);
      if (med) {
        med.isFavorite = !med.isFavorite;
        med.updatedAt = new Date().toISOString();
        return this.saveDatabase(db);
      }
      return { success: false, error: 'Médicament introuvable.' };
    });
  }

  public static async archiveMedication(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const med = db.medications.find((m) => m.id === id);
      if (med) {
        const now = new Date().toISOString();
        med.archived = true;
        med.archivedAt = now;
        med.updatedAt = now;
        return this.saveDatabase(db);
      }
      return { success: false, error: 'Médicament introuvable.' };
    });
  }

  // ==================== APPOINTMENTS ====================

  public static getAppointments(): Appointment[] {
    return this.getDatabase().appointments.filter((a) => !a.archived);
  }

  public static getAppointmentsByDate(date: string): Appointment[] {
    return this.getDatabase().appointments.filter((a) => a.date === date && !a.archived);
  }

  public static async addAppointment(
    apptData: Omit<Appointment, 'id' | 'reference' | 'createdAt'>
  ): Promise<StorageOperationResult<Appointment>> {
    return this.withWriteLock(async () => {
      if (!apptData.patientName?.trim() || !apptData.date) {
        return { success: false, error: 'Le patient et la date sont obligatoires.' };
      }

      const db = this.cloneDatabase(this.getDatabase());

      // Check for overlapping appointments only when startTime is specified
      const existingAtSameSlot = apptData.startTime
        ? db.appointments.find(
            (a) =>
              a.date === apptData.date &&
              a.startTime === apptData.startTime &&
              a.status !== 'CANCELLED'
          )
        : undefined;
      if (existingAtSameSlot) {
        return {
          success: false,
          error: `Un rendez-vous existe déjà à ${apptData.startTime} le ${apptData.date} (${existingAtSameSlot.patientName}).`,
        };
      }

      const now = new Date().toISOString();
      const newAppt: Appointment = {
        ...apptData,
        id: `rdv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('RDV'),
        createdAt: now,
        updatedAt: now,
      };

      db.appointments.push(newAppt);
      // Sort by date and time
      db.appointments.sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newAppt };
    });
  }

  public static async updateAppointment(
    id: string,
    updates: Partial<Appointment>
  ): Promise<StorageOperationResult<Appointment>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.appointments.findIndex((a) => a.id === id);
      if (idx === -1) return { success: false, error: 'Rendez-vous introuvable.' };

      const updated = { ...db.appointments[idx], ...updates, updatedAt: new Date().toISOString() };
      db.appointments[idx] = updated;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updated };
    });
  }

  public static async updateAppointmentStatus(
    id: string,
    status: AppointmentStatus
  ): Promise<StorageOperationResult<Appointment>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const appt = db.appointments.find((a) => a.id === id);
      if (!appt) return { success: false, error: 'Rendez-vous introuvable.' };

      const now = new Date().toISOString();
      appt.status = status;
      appt.updatedAt = now;

      // If marked as ARRIVED, automatically add to waiting queue if not already there
      if (status === 'ARRIVED') {
        const inQueue = db.waitingQueue.some(
          (q) => q.appointmentId === id && q.status !== 'COMPLETED' && q.status !== 'CANCELLED'
        );
        if (!inQueue) {
          const nextTicket = db.waitingQueue.length > 0
            ? Math.max(...db.waitingQueue.map((q) => q.ticketNumber || 0)) + 1
            : 1;

          db.waitingQueue.push({
            id: `wait-${Date.now()}`,
            ticketNumber: nextTicket,
            patientId: appt.patientId,
            patientName: appt.patientName,
            appointmentId: appt.id,
            isWalkIn: false,
            arrivalTime: now,
            updatedAt: now,
            status: 'WAITING',
            priority: 'NORMAL',
            notes: appt.reason,
          });
        }
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: appt };
    });
  }

  // ==================== WAITING ROOM (FILE D'ATTENTE) ====================

  public static getWaitingQueue(): WaitingQueueEntry[] {
    return this.getDatabase().waitingQueue.filter((w) => !w.archived);
  }

  public static async addToWaitingQueue(
    entryData: Omit<WaitingQueueEntry, 'id' | 'ticketNumber' | 'arrivalTime' | 'status'>
  ): Promise<StorageOperationResult<WaitingQueueEntry>> {
    return this.withWriteLock(async () => {
      if (!entryData.patientName?.trim()) {
        return { success: false, error: 'Le nom du patient est obligatoire.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const nextTicket = db.waitingQueue.length > 0
        ? Math.max(...db.waitingQueue.map((q) => q.ticketNumber || 0)) + 1
        : 1;

      const now = new Date().toISOString();
      const newEntry: WaitingQueueEntry = {
        ...entryData,
        id: `wait-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        ticketNumber: nextTicket,
        arrivalTime: now,
        updatedAt: now,
        status: 'WAITING',
      };

      db.waitingQueue.push(newEntry);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newEntry };
    });
  }

  public static async updateWaitingStatus(
    id: string,
    status: WaitingStatus
  ): Promise<StorageOperationResult<WaitingQueueEntry>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const entry = db.waitingQueue.find((q) => q.id === id);
      if (!entry) return { success: false, error: 'Entrée introuvable.' };

      entry.status = status;
      const now = new Date().toISOString();
      entry.updatedAt = now;

      if (status === 'CALLED') {
        entry.calledAt = now;
      } else if (status === 'IN_CONSULTATION') {
        entry.consultationStartedAt = now;
      } else if (status === 'COMPLETED' || status === 'CANCELLED') {
        entry.completedAt = now;
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: entry };
    });
  }

  public static async callNextPatient(): Promise<StorageOperationResult<WaitingQueueEntry | null>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const waiting = db.waitingQueue.find((q) => q.status === 'WAITING' && !q.archived);
      if (!waiting) {
        return { success: true, data: null };
      }

      const now = new Date().toISOString();
      waiting.status = 'CALLED';
      waiting.calledAt = now;
      waiting.updatedAt = now;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: waiting };
    });
  }

  // ==================== MEDICAL DOCUMENTS ====================

  public static getMedicalDocuments(): MedicalDocument[] {
    return this.getDatabase().medicalDocuments.filter((d) => !d.archived);
  }

  public static getMedicalDocumentsByPatient(patientId: string): MedicalDocument[] {
    return this.getDatabase().medicalDocuments.filter((d) => d.patientId === patientId && !d.archived);
  }

  public static async addMedicalDocument(
    docData: Omit<MedicalDocument, 'id' | 'reference' | 'createdAt'>
  ): Promise<StorageOperationResult<MedicalDocument>> {
    return this.withWriteLock(async () => {
      if (!docData.patientName?.trim() || (!docData.title?.trim() && !docData.content?.trim())) {
        return { success: false, error: 'Le patient et le titre ou contenu du document sont requis.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      const newDoc: MedicalDocument = {
        ...docData,
        content: docData.content ?? '',
        id: `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('DOC'),
        createdAt: now,
        updatedAt: now,
      };

      db.medicalDocuments.unshift(newDoc);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newDoc };
    });
  }

  public static async deleteMedicalDocument(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      db.medicalDocuments = db.medicalDocuments.filter((d) => d.id !== id);
      return this.saveDatabase(db);
    });
  }

  public static async updateMedicalDocument(
    id: string,
    updates: Partial<MedicalDocument>
  ): Promise<StorageOperationResult<MedicalDocument>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.medicalDocuments.findIndex((d) => d.id === id);
      if (idx === -1) return { success: false, error: 'Document introuvable.' };

      const updated = { ...db.medicalDocuments[idx], ...updates, updatedAt: new Date().toISOString() };
      db.medicalDocuments[idx] = updated;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updated };
    });
  }

  // ==================== MEDICAL ACTS ====================

  public static getMedicalActs(): MedicalAct[] {
    return this.getDatabase().medicalActs.filter((a) => !a.archived);
  }

  public static async addMedicalAct(actData: Omit<MedicalAct, 'id'>): Promise<StorageOperationResult<MedicalAct>> {
    return this.withWriteLock(async () => {
      if (!actData.name?.trim() || !actData.code?.trim()) {
        return { success: false, error: 'Le nom et le code de l\'acte sont obligatoires.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const newAct: MedicalAct = {
        ...actData,
        id: `act-${Date.now()}`,
        updatedAt: new Date().toISOString(),
      };

      db.medicalActs.push(newAct);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newAct };
    });
  }

  public static async updateMedicalAct(id: string, updates: Partial<MedicalAct>): Promise<StorageOperationResult<MedicalAct>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.medicalActs.findIndex((a) => a.id === id);
      if (idx === -1) return { success: false, error: 'Acte introuvable.' };

      const updated = { ...db.medicalActs[idx], ...updates, updatedAt: new Date().toISOString() };
      db.medicalActs[idx] = updated;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updated };
    });
  }

  // ==================== BILLING & CASHIER ====================

  public static getBillingRecords(): BillingRecord[] {
    return this.getDatabase().billingRecords.filter((b) => !b.archived);
  }

  public static async addBillingRecord(
    billData: Omit<BillingRecord, 'id' | 'reference' | 'createdAt'>
  ): Promise<StorageOperationResult<BillingRecord>> {
    return this.withWriteLock(async () => {
      if (!billData.patientName?.trim() || billData.totalAmount <= 0) {
        return { success: false, error: 'Veuillez saisir des informations de facturation valides.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      const newBill: BillingRecord = {
        ...billData,
        id: `fac-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('FAC'),
        createdAt: now,
        updatedAt: now,
      };

      db.billingRecords.unshift(newBill);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newBill };
    });
  }

  public static async updateBillingRecord(
    id: string,
    updates: Partial<BillingRecord>
  ): Promise<StorageOperationResult<BillingRecord>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.billingRecords.findIndex((b) => b.id === id);
      if (idx === -1) return { success: false, error: 'Facture introuvable.' };

      const existing = db.billingRecords[idx];
      const updatedTotal = updates.totalAmount !== undefined ? updates.totalAmount : existing.totalAmount;
      const updatedPaid = updates.amountPaid !== undefined ? updates.amountPaid : existing.amountPaid;
      const balanceDue = Math.max(0, updatedTotal - updatedPaid);

      const updated: BillingRecord = {
        ...existing,
        ...updates,
        balanceDue,
        updatedAt: new Date().toISOString(),
      };
      db.billingRecords[idx] = updated;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updated };
    });
  }

  // ==================== INTERNAL MESSAGES ====================

  public static getInternalMessages(): InternalMessage[] {
    return this.getDatabase().internalMessages.filter((m) => !m.archived);
  }

  public static async addInternalMessage(
    msgData: Omit<InternalMessage, 'id' | 'date' | 'isRead'>
  ): Promise<StorageOperationResult<InternalMessage>> {
    return this.withWriteLock(async () => {
      if (!msgData.content?.trim()) {
        return { success: false, error: 'Le contenu du message ne peut pas être vide.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      const newMsg: InternalMessage = {
        ...msgData,
        id: `msg-${Date.now()}`,
        date: now,
        updatedAt: now,
        isRead: false,
      };

      db.internalMessages.unshift(newMsg);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newMsg };
    });
  }

  public static async markMessageRead(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const msg = db.internalMessages.find((m) => m.id === id);
      if (msg) {
        const now = new Date().toISOString();
        msg.isRead = true;
        msg.readAt = now;
        msg.updatedAt = now;
        return this.saveDatabase(db);
      }
      return { success: false, error: 'Message introuvable.' };
    });
  }

  // ==================== USERS ====================

  public static getUsers(): UserAccount[] {
    return (this.getDatabase().users || []).filter((u) => !u.archived);
  }

  public static getUserAccounts(): UserAccount[] {
    return this.getUsers();
  }

  /**
   * Immediately adds or upserts a user account to the cached storage and synchronizes
   */
  public static addUserAccount(user: UserAccount): UserAccount {
    const db = this.cloneDatabase(this.getDatabase());
    if (!Array.isArray(db.users)) {
      db.users = [];
    }
    const idx = db.users.findIndex((u) => u.id === user.id || u.username.toLowerCase() === user.username.toLowerCase());
    if (idx !== -1) {
      db.users[idx] = { ...db.users[idx], ...user };
    } else {
      db.users.push(user);
    }
    this.cachedDb = db;
    this.saveDatabase(db);
    return user;
  }

  /**
   * Updates an existing user account in cached storage
   */
  public static updateUserAccount(user: Partial<UserAccount> & { id: string }): void {
    const db = this.cloneDatabase(this.getDatabase());
    if (!Array.isArray(db.users)) return;
    const idx = db.users.findIndex((u) => u.id === user.id);
    if (idx !== -1) {
      db.users[idx] = { ...db.users[idx], ...user };
      this.cachedDb = db;
      this.saveDatabase(db);
    }
  }

  /**
   * Removes a user account from cached storage
   */
  public static removeUserAccount(id: string): void {
    const db = this.cloneDatabase(this.getDatabase());
    if (!Array.isArray(db.users)) return;
    db.users = db.users.filter((u) => u.id !== id);
    this.cachedDb = db;
    this.saveDatabase(db);
  }

  /**
   * Reloads user list directly from authoritative database backend
   */
  public static async refreshUsersFromStorage(): Promise<UserAccount[]> {
    if (this.isElectron && typeof window !== 'undefined' && (window as any).electronAPI?.getDatabase) {
      try {
        const res = await (window as any).electronAPI.getDatabase();
        if (res?.success && res.data?.users) {
          if (this.cachedDb) {
            this.cachedDb.users = res.data.users;
          }
          return (res.data.users || []).filter((u: any) => !u.archived);
        }
      } catch {}
    }
    return this.getUserAccounts();
  }

  public static saveUserAccount(user: Partial<UserAccount> & { username: string; fullName?: string; displayName?: string; role: any }): UserAccount {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = user.id ? db.users.findIndex((u) => u.id === user.id) : -1;
    const now = new Date().toISOString();

    if (existingIdx !== -1) {
      const updated: UserAccount = {
        ...db.users[existingIdx],
        ...user,
        displayName: user.displayName || user.fullName || db.users[existingIdx].displayName,
      };
      db.users[existingIdx] = updated;
      this.cachedDb = db;
      this.saveDatabase(db);
      return updated;
    } else {
      const newUser: UserAccount = {
        id: `usr-${Date.now()}`,
        username: user.username,
        displayName: user.displayName || user.fullName || user.username,
        role: user.role,
        isActive: user.isActive !== undefined ? user.isActive : true,
        createdAt: now,
      };
      db.users.push(newUser);
      this.cachedDb = db;
      this.saveDatabase(db);
      return newUser;
    }
  }

  public static deleteUserAccount(id: string): void {
    this.removeUserAccount(id);
  }

  // ==================== CONVENIENCE CLINICAL HELPERS ====================

  public static savePrescription(data: any): Prescription {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = data.id ? db.prescriptions.findIndex((p) => p.id === data.id) : -1;
    const patient = db.patients.find((p) => p.id === data.patientId);
    const patientName = patient ? `${patient.lastName.toUpperCase()} ${patient.firstName}` : data.patientName || 'Patient';

    const now = new Date().toISOString();
    if (existingIdx !== -1) {
      const existing = db.prescriptions[existingIdx];
      const updated: Prescription = {
        ...existing,
        ...data,
        patientName,
        type: this.normalizePrescriptionType(data.type ?? existing.type),
        updatedAt: now,
      };
      db.prescriptions[existingIdx] = updated;
      this.saveDatabase(db);
      return updated;
    } else {
      const newPrescription: Prescription = {
        ...data,
        id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('ORD'),
        patientName,
        type: this.normalizePrescriptionType(data.type),
        createdAt: now,
        updatedAt: now,
      };
      db.prescriptions.unshift(newPrescription);
      this.saveDatabase(db);
      return newPrescription;
    }
  }

  public static saveMedication(data: any): Medication {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = data.id ? db.medications.findIndex((m) => m.id === data.id) : -1;

    const commercialName = data.brandName || data.commercialName || 'Médicament';
    const genericName = data.genericName || data.dci || '';
    const now = new Date().toISOString();

    if (existingIdx !== -1) {
      const updated: Medication = {
        ...db.medications[existingIdx],
        ...data,
        brandName: commercialName,
        genericName,
        updatedAt: now,
      };
      db.medications[existingIdx] = updated;
      this.saveDatabase(db);
      return updated;
    } else {
      const newMed: Medication = {
        id: `med-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        brandName: commercialName,
        genericName,
        form: data.form || 'Comprimé',
        strength: data.dosage || data.strength || '',
        route: data.route || 'Orale',
        category: data.category || 'Général',
        isFavorite: !!data.isFavorite,
        updatedAt: now,
      };
      db.medications.unshift(newMed);
      this.saveDatabase(db);
      return newMed;
    }
  }

  public static deleteMedication(id: string): void {
    const db = this.cloneDatabase(this.getDatabase());
    db.medications = db.medications.filter((m) => m.id !== id);
    this.saveDatabase(db);
  }

  public static saveAppointment(data: any): Appointment {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = data.id ? db.appointments.findIndex((a) => a.id === data.id) : -1;
    const patient = db.patients.find((p) => p.id === data.patientId);
    const patientName = patient ? `${patient.lastName.toUpperCase()} ${patient.firstName}` : data.patientName || 'Patient';
    const patientPhone = patient?.phone || data.patientPhone || '';
    const now = new Date().toISOString();

    if (existingIdx !== -1) {
      const updated: Appointment = {
        ...db.appointments[existingIdx],
        ...data,
        patientName,
        patientPhone,
        startTime: data.time || data.startTime || db.appointments[existingIdx].startTime,
        updatedAt: now,
      };
      db.appointments[existingIdx] = updated;
      this.saveDatabase(db);
      return updated;
    } else {
      const newAppt: Appointment = {
        ...data,
        id: `rdv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('RDV'),
        patientName,
        patientPhone,
        startTime: data.time || data.startTime || '09:00',
        createdAt: now,
        updatedAt: now,
      };
      db.appointments.push(newAppt);
      this.saveDatabase(db);
      return newAppt;
    }
  }

  public static async deleteAppointment(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      db.appointments = db.appointments.filter((a) => a.id !== id);
      return this.saveDatabase(db);
    });
  }

  public static async removeFromWaitingQueue(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      db.waitingQueue = db.waitingQueue.filter((q) => q.id !== id);
      return this.saveDatabase(db);
    });
  }

  public static saveMedicalDocument(data: any): MedicalDocument {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = data.id ? db.medicalDocuments.findIndex((d) => d.id === data.id) : -1;
    const patient = db.patients.find((p) => p.id === data.patientId);
    const patientName = patient ? `${patient.lastName.toUpperCase()} ${patient.firstName}` : data.patientName || 'Patient';
    const now = new Date().toISOString();

    if (existingIdx !== -1) {
      const updated: MedicalDocument = {
        ...db.medicalDocuments[existingIdx],
        ...data,
        patientName,
        updatedAt: now,
      };
      db.medicalDocuments[existingIdx] = updated;
      this.saveDatabase(db);
      return updated;
    } else {
      const newDoc: MedicalDocument = {
        ...data,
        id: `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('DOC'),
        patientName,
        createdAt: now,
        updatedAt: now,
      };
      db.medicalDocuments.unshift(newDoc);
      this.saveDatabase(db);
      return newDoc;
    }
  }

  public static saveBillingRecord(data: any): BillingRecord {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = data.id ? db.billingRecords.findIndex((b) => b.id === data.id) : -1;
    const patient = db.patients.find((p) => p.id === data.patientId);
    const patientName = patient ? `${patient.lastName.toUpperCase()} ${patient.firstName}` : data.patientName || 'Patient';

    const balanceDue = Math.max(0, data.totalAmount - data.amountPaid);
    const now = new Date().toISOString();

    if (existingIdx !== -1) {
      const updated: BillingRecord = {
        ...db.billingRecords[existingIdx],
        ...data,
        patientName,
        balanceDue,
        updatedAt: now,
      };
      db.billingRecords[existingIdx] = updated;
      this.saveDatabase(db);
      return updated;
    } else {
      const newBill: BillingRecord = {
        ...data,
        id: `fac-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('FAC'),
        patientName,
        balanceDue,
        createdAt: now,
        updatedAt: now,
      };
      db.billingRecords.unshift(newBill);
      this.saveDatabase(db);
      return newBill;
    }
  }

  public static deleteBillingRecord(id: string): void {
    const db = this.cloneDatabase(this.getDatabase());
    db.billingRecords = db.billingRecords.filter((b) => b.id !== id);
    this.saveDatabase(db);
  }

  public static saveInternalMessage(data: any): InternalMessage {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = data.id ? db.internalMessages.findIndex((m) => m.id === data.id) : -1;
    const now = new Date().toISOString();

    if (existingIdx !== -1) {
      const updated: InternalMessage = {
        ...db.internalMessages[existingIdx],
        ...data,
        updatedAt: now,
      };
      db.internalMessages[existingIdx] = updated;
      this.saveDatabase(db);
      return updated;
    } else {
      const newMsg: InternalMessage = {
        id: `msg-${Date.now()}`,
        date: now,
        updatedAt: now,
        fromUser: data.fromUser || data.senderName || 'Secrétariat',
        toUser: data.toUser || 'Médecin',
        senderRole: data.senderRole || 'SECRETAIRE',
        content: data.content || '',
        priority: data.urgency === 'URGENT' ? 'URGENT' : data.urgency === 'LOW' ? 'LOW' : 'NORMAL',
        isRead: false,
      };
      db.internalMessages.unshift(newMsg);
      this.saveDatabase(db);
      return newMsg;
    }
  }

  public static deleteInternalMessage(id: string): void {
    const db = this.cloneDatabase(this.getDatabase());
    db.internalMessages = db.internalMessages.filter((m) => m.id !== id);
    this.saveDatabase(db);
  }

  public static saveMedicalAct(data: any): MedicalAct {
    const db = this.cloneDatabase(this.getDatabase());
    const newAct: MedicalAct = {
      id: data.id || `act-${Date.now()}`,
      code: data.code || 'ACT',
      name: data.name,
      defaultPrice: Number(data.defaultPrice ?? data.price ?? 0),
      category: data.category || 'CONSULTATION',
      description: data.description,
      updatedAt: new Date().toISOString(),
    };
    db.medicalActs.push(newAct);
    this.saveDatabase(db);
    return newAct;
  }

  public static deleteMedicalAct(id: string): void {
    const db = this.cloneDatabase(this.getDatabase());
    db.medicalActs = db.medicalActs.filter((a) => a.id !== id);
    this.saveDatabase(db);
  }

  public static exportDatabase(): string {
    return JSON.stringify(this.getDatabase(), null, 2);
  }

  public static importDatabase(jsonString: string): boolean {
    const parsed = JSON.parse(jsonString);
    if (!parsed || !Array.isArray(parsed.patients)) {
      throw new Error('Format de fichier de sauvegarde invalide.');
    }
    if (parsed.settings && typeof parsed.settings === 'object') {
      parsed.settings = {
        ...parsed.settings,
        prescriptionPaperSize:
          parsed.settings.prescriptionPaperSize === 'A4' || parsed.settings.prescriptionPaperSize === 'A5'
            ? parsed.settings.prescriptionPaperSize
            : 'A5',
        medicalDocumentPaperSize:
          parsed.settings.medicalDocumentPaperSize === 'A4' || parsed.settings.medicalDocumentPaperSize === 'A5'
            ? parsed.settings.medicalDocumentPaperSize
            : 'A4',
      };
    }
    if (Array.isArray(parsed.prescriptions)) {
      parsed.prescriptions = parsed.prescriptions.map((rx: Prescription) => ({
        ...rx,
        type: this.normalizePrescriptionType(rx?.type),
      }));
    }
    this.saveDatabase(parsed);
    return true;
  }

  public static async resetToDemoData(): Promise<StorageOperationResult<DatabaseSchema>> {
    if (this.isElectron) {
      return { success: false, error: 'La réinitialisation vers les données démo est désactivée en mode production.' };
    }
    const demo = getFreshDemoData();
    const saveRes = await this.saveDatabase(demo);
    if (!saveRes.success) {
      return { success: false, error: saveRes.error || 'Échec de réinitialisation démo.' };
    }
    return { success: true, data: demo };
  }
  // ==================== BATCH IMPORTS ====================

  public static async importPatientsBatch(patients: Omit<Patient, 'id' | 'reference' | 'createdAt' | 'updatedAt'>[]): Promise<StorageOperationResult<number>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      let importedCount = 0;

      for (const pData of patients) {
        if (!pData.firstName?.trim() || !pData.lastName?.trim()) continue;
        const newPatient: Patient = {
          ...pData,
          id: `pat-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          reference: this.generateUniqueRef('PAT'),
          createdAt: now,
          updatedAt: now,
        };
        db.patients.unshift(newPatient);
        importedCount++;
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: importedCount };
    });
  }

  public static async importAppointmentsBatch(appointments: Omit<Appointment, 'id' | 'reference' | 'createdAt'>[]): Promise<StorageOperationResult<number>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      let importedCount = 0;

      for (const aData of appointments) {
        if (!aData.patientName?.trim() || !aData.date || !aData.startTime) continue;
        
        const newAppt: Appointment = {
          ...aData,
          id: `rdv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          reference: this.generateUniqueRef('RDV'),
          createdAt: now,
          updatedAt: now,
        };
        db.appointments.push(newAppt);
        importedCount++;
      }
      
      db.appointments.sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: importedCount };
    });
  }

  public static async importConsultationsBatch(consultations: Omit<Consultation, 'id' | 'reference' | 'createdAt' | 'updatedAt'>[]): Promise<StorageOperationResult<number>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      let importedCount = 0;

      for (const cData of consultations) {
        if (!cData.patientId || !cData.reason?.trim()) continue;
        
        const newConsultation: Consultation = {
          ...cData,
          id: `cs-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          reference: this.generateUniqueRef('CS'),
          createdAt: now,
          updatedAt: now,
          status: 'DRAFT', // Enforce DRAFT status for imports
        };
        db.consultations.unshift(newConsultation);
        importedCount++;
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: importedCount };
    });
  }

  public static async importPrescriptionsBatch(prescriptions: Omit<Prescription, 'id' | 'reference' | 'createdAt'>[]): Promise<StorageOperationResult<number>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      let importedCount = 0;

      for (const rxData of prescriptions) {
        if (!rxData.patientId || !rxData.items || rxData.items.length === 0) continue;
        
        const newPrescription: Prescription = {
          ...rxData,
          type: this.normalizePrescriptionType(rxData.type),
          id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          reference: this.generateUniqueRef('ORD'),
          createdAt: now,
          updatedAt: now,
        };
        db.prescriptions.unshift(newPrescription);
        importedCount++;
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: importedCount };
    });
  }

  public static async importMedicalDocumentsBatch(documents: Omit<MedicalDocument, 'id' | 'reference' | 'createdAt'>[]): Promise<StorageOperationResult<number>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      let importedCount = 0;

      for (const dData of documents) {
        if (!dData.patientName?.trim() || !dData.content?.trim()) continue;
        
        const newDoc: MedicalDocument = {
          ...dData,
          id: `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          reference: this.generateUniqueRef('DOC'),
          createdAt: now,
          updatedAt: now,
        };
        db.medicalDocuments.unshift(newDoc);
        importedCount++;
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: importedCount };
    });
  }

  public static async importPaymentsBatch(payments: Omit<BillingRecord, 'id' | 'reference' | 'createdAt'>[]): Promise<StorageOperationResult<number>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      let importedCount = 0;

      for (const bData of payments) {
        if (!bData.patientId || bData.totalAmount < 0) continue;
        
        const balanceDue = Math.max(0, bData.totalAmount - bData.amountPaid);

        const newBill: BillingRecord = {
          ...bData,
          id: `fac-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          reference: this.generateUniqueRef('FAC'),
          balanceDue,
          createdAt: now,
          updatedAt: now,
        };
        db.billingRecords.unshift(newBill);
        importedCount++;
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: importedCount };
    });
  }

  // ==================== STRUCTURED PATIENT MEDICAL HISTORY ====================

  public static getPatientMedicalHistories(patientId?: string): PatientMedicalHistoryEntry[] {
    const db = this.getDatabase();
    const list = db.patientMedicalHistories || [];
    if (!patientId) return list;
    return list
      .filter((h) => h.patientId === patientId)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  public static async addPatientMedicalHistory(
    entry: Omit<PatientMedicalHistoryEntry, 'id' | 'createdAt'>
  ): Promise<StorageOperationResult<PatientMedicalHistoryEntry>> {
    return this.withWriteLock(async () => {
      if (!entry.patientId || !entry.type?.trim()) {
        return { success: false, error: 'Informations médicales obligatoires manquantes.' };
      }
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.patientMedicalHistories) db.patientMedicalHistories = [];
      const now = new Date().toISOString();
      const newEntry: PatientMedicalHistoryEntry = {
        ...entry,
        id: `pmh-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        createdAt: now,
        updatedAt: now,
        modifications: [],
      };
      db.patientMedicalHistories.unshift(newEntry);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newEntry };
    });
  }

  public static async updatePatientMedicalHistory(
    id: string,
    updates: Partial<PatientMedicalHistoryEntry>,
    modifiedBy: string,
    note?: string
  ): Promise<StorageOperationResult<PatientMedicalHistoryEntry>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.patientMedicalHistories) db.patientMedicalHistories = [];
      const idx = db.patientMedicalHistories.findIndex((h) => h.id === id);
      if (idx === -1) return { success: false, error: 'Entrée d\'historique introuvable.' };

      const existing = db.patientMedicalHistories[idx];
      const modRecord: HistoryModificationRecord = {
        id: `mod-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        modifiedAt: new Date().toISOString(),
        modifiedBy: modifiedBy || 'Praticien',
        previousType: existing.type,
        previousContent: existing.content,
        previousReaction: existing.reaction,
        previousEventDate: existing.eventDate,
        note,
      };
      const updatedHistory: PatientMedicalHistoryEntry = {
        ...existing,
        ...updates,
        updatedAt: new Date().toISOString(),
        modifications: [modRecord, ...(existing.modifications || [])],
      };
      db.patientMedicalHistories[idx] = updatedHistory;
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updatedHistory };
    });
  }

  public static async deletePatientMedicalHistory(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.patientMedicalHistories) return { success: true };
      db.patientMedicalHistories = db.patientMedicalHistories.filter((h) => h.id !== id);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true };
    });
  }

  // ==================== PATIENT VITALS & MEASUREMENTS ====================

  public static getPatientVitals(patientId: string): PatientVitalEntry[] {
    const db = this.getDatabase();
    const standalones = (db.patientVitalEntries || []).filter((v) => v.patientId === patientId);

    // Merge measurements recorded during consultations
    const consultationVitals: PatientVitalEntry[] = (db.consultations || [])
      .filter((c) => c.patientId === patientId && c.vitals && Object.keys(c.vitals).length > 0)
      .map((c) => ({
        id: `vital-cs-${c.id}`,
        patientId: c.patientId,
        consultationId: c.id,
        date: c.date,
        systolicBp: c.vitals.systolicBp,
        diastolicBp: c.vitals.diastolicBp,
        weight: c.vitals.weight,
        height: c.vitals.height,
        bmi: c.vitals.bmi,
        temperature: c.vitals.temperature,
        heartRate: c.vitals.heartRate,
        bloodSugar: c.vitals.bloodSugar,
        spO2: c.vitals.spO2,
        source: 'CONSULTATION',
        createdAt: c.createdAt || c.date,
      }));

    const combined = [...standalones, ...consultationVitals];
    return combined.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }

  public static async addPatientVitalEntry(
    vital: Omit<PatientVitalEntry, 'id' | 'createdAt'>
  ): Promise<StorageOperationResult<PatientVitalEntry>> {
    return this.withWriteLock(async () => {
      if (!vital.patientId) return { success: false, error: 'Patient requis.' };
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.patientVitalEntries) db.patientVitalEntries = [];
      const now = new Date().toISOString();
      const newEntry: PatientVitalEntry = {
        ...vital,
        id: `vit-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        createdAt: now,
        updatedAt: now,
        source: vital.source || 'STANDALONE',
      };
      db.patientVitalEntries.unshift(newEntry);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newEntry };
    });
  }

  public static async deletePatientVitalEntry(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.patientVitalEntries) return { success: true };
      db.patientVitalEntries = db.patientVitalEntries.filter((v) => v.id !== id);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true };
    });
  }

  // ==================== CLINICAL TEMPLATES ====================

  public static getClinicalTemplates(category?: ClinicalTemplateCategory): ClinicalTemplate[] {
    const db = this.getDatabase();
    const list = db.clinicalTemplates && db.clinicalTemplates.length > 0 ? db.clinicalTemplates : DEFAULT_CLINICAL_TEMPLATES;
    const active = list.filter((t) => !(t as any).archived);
    if (!category) return active;
    return active.filter((t) => t.category === category);
  }

  public static async saveClinicalTemplate(
    tpl: Omit<ClinicalTemplate, 'id' | 'createdAt'> & { id?: string }
  ): Promise<StorageOperationResult<ClinicalTemplate>> {
    return this.withWriteLock(async () => {
      if (!tpl.title?.trim() || !tpl.content?.trim()) {
        return { success: false, error: 'Titre et contenu requis.' };
      }
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.clinicalTemplates || db.clinicalTemplates.length === 0) {
        db.clinicalTemplates = [...DEFAULT_CLINICAL_TEMPLATES];
      }
      let saved: ClinicalTemplate;
      const now = new Date().toISOString();
      if (tpl.id) {
        const idx = db.clinicalTemplates.findIndex((t) => t.id === tpl.id);
        if (idx !== -1) {
          saved = { ...db.clinicalTemplates[idx], ...tpl, updatedAt: now };
          db.clinicalTemplates[idx] = saved;
        } else {
          saved = {
            ...tpl,
            id: tpl.id,
            createdAt: now,
            updatedAt: now,
          };
          db.clinicalTemplates.unshift(saved);
        }
      } else {
        saved = {
          ...tpl,
          id: `tpl-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          createdAt: now,
          updatedAt: now,
        };
        db.clinicalTemplates.unshift(saved);
      }
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: saved };
    });
  }

  public static async archiveClinicalTemplate(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.clinicalTemplates) db.clinicalTemplates = [...DEFAULT_CLINICAL_TEMPLATES];
      const idx = db.clinicalTemplates.findIndex((t) => t.id === id);
      if (idx !== -1) {
        db.clinicalTemplates[idx].archived = true;
        db.clinicalTemplates[idx].updatedAt = new Date().toISOString();
      }
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true };
    });
  }

  public static async restoreDefaultClinicalTemplates(): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      db.clinicalTemplates = [...DEFAULT_CLINICAL_TEMPLATES];
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true };
    });
  }

  // ==================== MEDICAL ATTACHMENTS & IMAGING ====================

  public static getMedicalAttachments(patientId: string, consultationId?: string): MedicalAttachment[] {
    const db = this.getDatabase();
    const list = db.medicalAttachments || [];
    return list
      .filter((a) => {
        if (a.patientId !== patientId) return false;
        if (consultationId && a.consultationId !== consultationId) return false;
        return true;
      })
      .sort((a, b) => (b.examinationDate || b.createdAt).localeCompare(a.examinationDate || a.createdAt));
  }

  public static async resolveMedicalAttachmentUrl(attachment: MedicalAttachment): Promise<string | null> {
    if (!attachment) return null;
    if (attachment.storagePath && typeof window !== 'undefined' && window.electronAPI?.getMedicalAttachmentUrl) {
      try {
        const res = await window.electronAPI.getMedicalAttachmentUrl(attachment.storagePath);
        if (res?.success && res.signedUrl) {
          return res.signedUrl;
        }
      } catch {}
    }
    return attachment.dataUrl || null;
  }

  public static async addMedicalAttachment(
    attachment: Omit<MedicalAttachment, 'id' | 'createdAt'>
  ): Promise<StorageOperationResult<MedicalAttachment>> {
    return this.withWriteLock(async () => {
      if (!attachment.patientId || !attachment.originalName) {
        return { success: false, error: 'Fichier et patient requis.' };
      }
      const attachmentId = `att-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const now = new Date().toISOString();
      let persistedAttachment: MedicalAttachment = {
        ...attachment,
        id: attachmentId,
        createdAt: now,
        updatedAt: now,
      };

      if (
        attachment.dataUrl &&
        typeof window !== 'undefined' &&
        window.electronAPI?.uploadMedicalAttachment
      ) {
        try {
          const uploadRes = await window.electronAPI.uploadMedicalAttachment({
            patientId: attachment.patientId,
            attachmentId,
            fileName: attachment.originalName || attachment.fileName,
            mimeType: attachment.fileType || 'image/jpeg',
            dataUrl: attachment.dataUrl,
          });
          if (uploadRes && !uploadRes.fallbackLocal) {
            if (!uploadRes.success) {
              return {
                success: false,
                error: uploadRes.error || 'Échec du téléversement de la pièce jointe médicale.',
              };
            }
            const { dataUrl: _omitInline, ...rest } = persistedAttachment;
            persistedAttachment = {
              ...rest,
              storageBucket: uploadRes.storageBucket || 'clinic-attachments',
              storagePath: uploadRes.storagePath,
            };
          }
        } catch (err: any) {
          return {
            success: false,
            error: err?.message || 'Erreur lors du téléversement du fichier médical.',
          };
        }
      }

      const db = this.cloneDatabase(this.getDatabase());
      if (!db.medicalAttachments) db.medicalAttachments = [];
      db.medicalAttachments.unshift(persistedAttachment);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: persistedAttachment };
    });
  }

  public static async deleteMedicalAttachment(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.medicalAttachments) return { success: true };
      const target = db.medicalAttachments.find((a) => a.id === id);
      if (target?.storagePath && typeof window !== 'undefined' && window.electronAPI?.deleteMedicalAttachment) {
        try {
          await window.electronAPI.deleteMedicalAttachment(target.storagePath);
        } catch {}
      }
      db.medicalAttachments = db.medicalAttachments.filter((a) => a.id !== id);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true };
    });
  }

  // ==================== LAB CATALOGUE & PANELS ====================

  public static getLabCatalogue(): LabAnalysisItem[] {
    const db = this.getDatabase();
    return db.labCatalogues && db.labCatalogues.length > 0 ? db.labCatalogues : DEFAULT_LAB_CATALOGUE;
  }

  public static async saveLabAnalysisItem(item: LabAnalysisItem): Promise<StorageOperationResult<LabAnalysisItem>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.labCatalogues || db.labCatalogues.length === 0) db.labCatalogues = [...DEFAULT_LAB_CATALOGUE];
      const idx = db.labCatalogues.findIndex((l) => l.id === item.id);
      const stampedItem: LabAnalysisItem = { ...item, updatedAt: new Date().toISOString() };
      if (idx !== -1) {
        db.labCatalogues[idx] = stampedItem;
      } else {
        db.labCatalogues.push(stampedItem);
      }
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: stampedItem };
    });
  }

  public static getLabPanels(): LabPanel[] {
    const db = this.getDatabase();
    return db.labPanels && db.labPanels.length > 0 ? db.labPanels : DEFAULT_LAB_PANELS;
  }

  public static async saveLabPanel(panel: LabPanel): Promise<StorageOperationResult<LabPanel>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.labPanels || db.labPanels.length === 0) db.labPanels = [...DEFAULT_LAB_PANELS];
      const idx = db.labPanels.findIndex((p) => p.id === panel.id);
      const stampedPanel: LabPanel = { ...panel, updatedAt: new Date().toISOString() };
      if (idx !== -1) {
        db.labPanels[idx] = stampedPanel;
      } else {
        db.labPanels.push(stampedPanel);
      }
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: stampedPanel };
    });
  }

  public static async deleteLabPanel(id: string): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      if (!db.labPanels) return { success: true };
      db.labPanels = db.labPanels.filter((p) => p.id !== id);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true };
    });
  }

  // ==================== DEBT PAYMENTS & TRANSACTION LEDGER ====================

  public static async recordInvoicePayment(
    billingRecordId: string,
    payment: {
      amount: number;
      paymentMethod: BillingPaymentMethod;
      notes?: string;
      receivedBy?: string;
      date?: string;
    }
  ): Promise<StorageOperationResult<{ billing: BillingRecord; transaction: PaymentTransaction }>> {
    return this.withWriteLock(async () => {
      if (!payment.amount || payment.amount <= 0) {
        return { success: false, error: 'Le montant du versement doit être supérieur à zéro.' };
      }
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.billingRecords.findIndex((b) => b.id === billingRecordId);
      if (idx === -1) return { success: false, error: 'Facture médicale introuvable.' };

      const bill = db.billingRecords[idx];
      const maxPayable = bill.balanceDue;
      if (payment.amount > maxPayable) {
        return {
          success: false,
          error: `Le versement (${payment.amount} DA) dépasse le solde restant dû (${maxPayable} DA).`,
        };
      }

      const now = new Date().toISOString();
      const paymentDate = payment.date || now;
      const count = (bill.paymentTransactions || []).length + 1;
      const refSuffix = bill.reference.replace(/^FAC-/, '');
      const receiptNumber = `REC-${refSuffix}-${String(count).padStart(2, '0')}`;

      const newTx: PaymentTransaction = {
        id: `tx-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        receiptNumber,
        billingRecordId,
        amount: payment.amount,
        paymentMethod: payment.paymentMethod,
        date: paymentDate,
        notes: payment.notes,
        receivedBy: payment.receivedBy || 'Cabinet Médical',
        createdAt: now,
      };

      const newAmountPaid = (bill.amountPaid || 0) + payment.amount;
      const newBalanceDue = Math.max(0, bill.totalAmount - newAmountPaid);
      const newStatus: 'PAID' | 'PARTIAL' = newBalanceDue === 0 ? 'PAID' : 'PARTIAL';

      const updatedBill: BillingRecord = {
        ...bill,
        amountPaid: newAmountPaid,
        balanceDue: newBalanceDue,
        status: newStatus,
        paymentTransactions: [...(bill.paymentTransactions || []), newTx],
        updatedAt: now,
      };
      db.billingRecords[idx] = updatedBill;

      // Synchronize consultation billing status if linked
      if (bill.consultationId) {
        const cIdx = db.consultations.findIndex((c) => c.id === bill.consultationId);
        if (cIdx !== -1) {
          db.consultations[cIdx].billingStatus = newStatus;
          db.consultations[cIdx].updatedAt = now;
        }
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: { billing: updatedBill, transaction: newTx } };
    });
  }

  /**
   * Refreshes the in-memory database cache from SQLite / backing storage.
   * Useful when another device or process commits data to the shared clinic store.
   */
  public static async refreshDatabaseFromStorage(): Promise<DatabaseSchema> {
    if (this.isElectron) {
      try {
        const getRes = await (window as any).electronAPI.getDatabase();
        if (getRes.success && getRes.data) {
          this.cachedDb = getRes.data;
          return this.cloneDatabase(getRes.data);
        }
      } catch (err) {
        console.warn('Failed to refresh database from Electron storage', err);
      }
    }
    const db = this.getDatabaseInternal();
    this.cachedDb = db;
    return this.cloneDatabase(db);
  }
}

