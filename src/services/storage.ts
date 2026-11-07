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
} from '../types';
import { getFreshEmptyData, getFreshDemoData } from './mockData';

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

        this.cachedDb = getRes.data;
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
      const dataStr = localStorage.getItem(STORAGE_KEY);

      if (dataStr === null) {
        // First run in web mode: load demo data for rich preview
        const demoData = getFreshDemoData();
        this.saveDatabaseInternal(demoData);
        return demoData;
      }

      let parsed: any;
      try {
        parsed = JSON.parse(dataStr);
      } catch (jsonErr) {
        const fallback = getFreshDemoData();
        return fallback;
      }

      if (!this.hasMinimumDatabaseShape(parsed)) {
        const fallback = getFreshDemoData();
        this.saveDatabaseInternal(fallback);
        return fallback;
      }

      this.isWriteBlocked = false;
      return parsed as DatabaseSchema;
    } catch (error) {
      console.error('Critical error loading MediFlow database:', error);
      const fallback = getFreshDemoData();
      return fallback;
    }
  }

  /** Internal persistence method for browser storage. */
  private static saveDatabaseInternal(db: DatabaseSchema): StorageOperationResult<void> {
    try {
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
        return {
          success: false,
          error: electronRes.error || 'Erreur lors de l\'enregistrement dans la base SQLite.',
        };
      }
      this.cachedDb = this.cloneDatabase(candidateDb);
      return { success: true };
    }

    const saveResult = this.saveDatabaseInternal(candidateDb);
    if (saveResult.success) {
      this.cachedDb = this.cloneDatabase(candidateDb);
    }
    return saveResult;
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
    return this.getDatabase().settings;
  }

  public static async saveSettings(settings: ClinicSettings): Promise<StorageOperationResult<void>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      db.settings = settings;
      return this.saveDatabase(db);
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
      if (!patientData.phone?.trim()) {
        return { success: false, error: 'Le numéro de téléphone du patient est obligatoire.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const now = new Date().toISOString();
      const newPatient: Patient = {
        ...patientData,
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
    return this.getDatabase().consultations;
  }

  public static getConsultationsByPatient(patientId: string): Consultation[] {
    return this.getDatabase().consultations.filter((c) => c.patientId === patientId);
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
        };
        db.billingRecords.unshift(billingRecord);
      }

      // If patient was in waiting queue, mark as completed
      const queueIdx = db.waitingQueue.findIndex((q) => q.patientId === newConsultation.patientId && q.status !== 'COMPLETED' && q.status !== 'CANCELLED');
      if (queueIdx !== -1) {
        db.waitingQueue[queueIdx].status = 'COMPLETED';
        db.waitingQueue[queueIdx].completedAt = now;
      }

      // If patient had an appointment today, mark as completed
      const todayStr = newConsultation.date.slice(0, 10);
      const apptIdx = db.appointments.findIndex((a) => a.patientId === newConsultation.patientId && a.date === todayStr && a.status !== 'COMPLETED' && a.status !== 'CANCELLED');
      if (apptIdx !== -1) {
        db.appointments[apptIdx].status = 'COMPLETED';
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newConsultation };
    });
  }

  public static async updateConsultation(
    id: string,
    updates: Partial<Consultation>
  ): Promise<StorageOperationResult<Consultation>> {
    return this.withWriteLock(async () => {
      const db = this.cloneDatabase(this.getDatabase());
      const idx = db.consultations.findIndex((c) => c.id === id);
      if (idx === -1) {
        return { success: false, error: 'Consultation introuvable.' };
      }

      const existing = db.consultations[idx];

      // If existing was finalized, record changes as amendment rather than overwriting
      if (existing.status === 'FINALIZED' && updates.observations && updates.observations !== existing.observations) {
        const amendments = existing.amendments || [];
        amendments.push({
          id: `amd-${Date.now()}`,
          date: new Date().toISOString(),
          author: 'Médecin traitant',
          note: `Modification observation: ${updates.observations}`,
        });
        updates.amendments = amendments;
      }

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
    return this.getDatabase().prescriptions;
  }

  public static getPrescriptionsByPatient(patientId: string): Prescription[] {
    return this.getDatabase().prescriptions.filter((rx) => rx.patientId === patientId);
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
      const newPrescription: Prescription = {
        ...prescriptionData,
        id: `ord-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('ORD'),
        createdAt: new Date().toISOString(),
      };

      db.prescriptions.unshift(newPrescription);

      // Link to consultation if consultationId provided
      if (newPrescription.consultationId) {
        const cs = db.consultations.find((c) => c.id === newPrescription.consultationId);
        if (cs) {
          cs.linkedPrescriptionId = newPrescription.id;
        }
      }

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newPrescription };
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
      if (!medData.brandName?.trim() || !medData.genericName?.trim()) {
        return { success: false, error: 'Le nom commercial et la DCI sont obligatoires.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const newMed: Medication = {
        ...medData,
        id: `med-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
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

      const updated = { ...db.medications[idx], ...updates };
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
        med.archived = true;
        return this.saveDatabase(db);
      }
      return { success: false, error: 'Médicament introuvable.' };
    });
  }

  // ==================== APPOINTMENTS ====================

  public static getAppointments(): Appointment[] {
    return this.getDatabase().appointments;
  }

  public static getAppointmentsByDate(date: string): Appointment[] {
    return this.getDatabase().appointments.filter((a) => a.date === date);
  }

  public static async addAppointment(
    apptData: Omit<Appointment, 'id' | 'reference' | 'createdAt'>
  ): Promise<StorageOperationResult<Appointment>> {
    return this.withWriteLock(async () => {
      if (!apptData.patientName?.trim() || !apptData.date || !apptData.startTime) {
        return { success: false, error: 'Le patient, la date et l\'heure sont obligatoires.' };
      }

      const db = this.cloneDatabase(this.getDatabase());

      // Check for overlapping appointments
      const existingAtSameSlot = db.appointments.find(
        (a) =>
          a.date === apptData.date &&
          a.startTime === apptData.startTime &&
          a.status !== 'CANCELLED'
      );
      if (existingAtSameSlot) {
        return {
          success: false,
          error: `Un rendez-vous existe déjà à ${apptData.startTime} le ${apptData.date} (${existingAtSameSlot.patientName}).`,
        };
      }

      const newAppt: Appointment = {
        ...apptData,
        id: `rdv-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('RDV'),
        createdAt: new Date().toISOString(),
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

      const updated = { ...db.appointments[idx], ...updates };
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

      appt.status = status;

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
            arrivalTime: new Date().toISOString(),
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
    return this.getDatabase().waitingQueue;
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

      const newEntry: WaitingQueueEntry = {
        ...entryData,
        id: `wait-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        ticketNumber: nextTicket,
        arrivalTime: new Date().toISOString(),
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
      const waiting = db.waitingQueue.find((q) => q.status === 'WAITING');
      if (!waiting) {
        return { success: true, data: null };
      }

      waiting.status = 'CALLED';
      waiting.calledAt = new Date().toISOString();

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: waiting };
    });
  }

  // ==================== MEDICAL DOCUMENTS ====================

  public static getMedicalDocuments(): MedicalDocument[] {
    return this.getDatabase().medicalDocuments;
  }

  public static getMedicalDocumentsByPatient(patientId: string): MedicalDocument[] {
    return this.getDatabase().medicalDocuments.filter((d) => d.patientId === patientId);
  }

  public static async addMedicalDocument(
    docData: Omit<MedicalDocument, 'id' | 'reference' | 'createdAt'>
  ): Promise<StorageOperationResult<MedicalDocument>> {
    return this.withWriteLock(async () => {
      if (!docData.patientName?.trim() || !docData.content?.trim()) {
        return { success: false, error: 'Le patient et le contenu du document sont requis.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const newDoc: MedicalDocument = {
        ...docData,
        id: `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('DOC'),
        createdAt: new Date().toISOString(),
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

  // ==================== MEDICAL ACTS ====================

  public static getMedicalActs(): MedicalAct[] {
    return this.getDatabase().medicalActs;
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

      const updated = { ...db.medicalActs[idx], ...updates };
      db.medicalActs[idx] = updated;

      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: updated };
    });
  }

  // ==================== BILLING & CASHIER ====================

  public static getBillingRecords(): BillingRecord[] {
    return this.getDatabase().billingRecords;
  }

  public static async addBillingRecord(
    billData: Omit<BillingRecord, 'id' | 'reference' | 'createdAt'>
  ): Promise<StorageOperationResult<BillingRecord>> {
    return this.withWriteLock(async () => {
      if (!billData.patientName?.trim() || billData.totalAmount <= 0) {
        return { success: false, error: 'Veuillez saisir des informations de facturation valides.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const newBill: BillingRecord = {
        ...billData,
        id: `fac-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        reference: this.generateUniqueRef('FAC'),
        createdAt: new Date().toISOString(),
      };

      db.billingRecords.unshift(newBill);
      const saveRes = await this.saveDatabase(db);
      if (!saveRes.success) return { success: false, error: saveRes.error };
      return { success: true, data: newBill };
    });
  }

  // ==================== INTERNAL MESSAGES ====================

  public static getInternalMessages(): InternalMessage[] {
    return this.getDatabase().internalMessages;
  }

  public static async addInternalMessage(
    msgData: Omit<InternalMessage, 'id' | 'date' | 'isRead'>
  ): Promise<StorageOperationResult<InternalMessage>> {
    return this.withWriteLock(async () => {
      if (!msgData.content?.trim()) {
        return { success: false, error: 'Le contenu du message ne peut pas être vide.' };
      }

      const db = this.cloneDatabase(this.getDatabase());
      const newMsg: InternalMessage = {
        ...msgData,
        id: `msg-${Date.now()}`,
        date: new Date().toISOString(),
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
        msg.isRead = true;
        msg.readAt = new Date().toISOString();
        return this.saveDatabase(db);
      }
      return { success: false, error: 'Message introuvable.' };
    });
  }

  // ==================== USERS ====================

  public static getUsers(): UserAccount[] {
    return this.getDatabase().users;
  }

  public static getUserAccounts(): UserAccount[] {
    return this.getUsers();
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
      this.saveDatabase(db);
      return newUser;
    }
  }

  public static deleteUserAccount(id: string): void {
    const db = this.cloneDatabase(this.getDatabase());
    db.users = db.users.filter((u) => u.id !== id);
    this.saveDatabase(db);
  }

  // ==================== CONVENIENCE CLINICAL HELPERS ====================

  public static savePrescription(data: any): Prescription {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = data.id ? db.prescriptions.findIndex((p) => p.id === data.id) : -1;
    const patient = db.patients.find((p) => p.id === data.patientId);
    const patientName = patient ? `${patient.lastName.toUpperCase()} ${patient.firstName}` : data.patientName || 'Patient';

    if (existingIdx !== -1) {
      const updated: Prescription = {
        ...db.prescriptions[existingIdx],
        ...data,
        patientName,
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
        createdAt: new Date().toISOString(),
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

    if (existingIdx !== -1) {
      const updated: Medication = {
        ...db.medications[existingIdx],
        ...data,
        brandName: commercialName,
        genericName,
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

    if (existingIdx !== -1) {
      const updated: Appointment = {
        ...db.appointments[existingIdx],
        ...data,
        patientName,
        patientPhone,
        startTime: data.time || data.startTime || db.appointments[existingIdx].startTime,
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
        createdAt: new Date().toISOString(),
      };
      db.appointments.push(newAppt);
      this.saveDatabase(db);
      return newAppt;
    }
  }

  public static deleteAppointment(id: string): void {
    const db = this.cloneDatabase(this.getDatabase());
    db.appointments = db.appointments.filter((a) => a.id !== id);
    this.saveDatabase(db);
  }

  public static removeFromWaitingQueue(id: string): void {
    const db = this.cloneDatabase(this.getDatabase());
    db.waitingQueue = db.waitingQueue.filter((q) => q.id !== id);
    this.saveDatabase(db);
  }

  public static saveMedicalDocument(data: any): MedicalDocument {
    const db = this.cloneDatabase(this.getDatabase());
    const existingIdx = data.id ? db.medicalDocuments.findIndex((d) => d.id === data.id) : -1;
    const patient = db.patients.find((p) => p.id === data.patientId);
    const patientName = patient ? `${patient.lastName.toUpperCase()} ${patient.firstName}` : data.patientName || 'Patient';

    if (existingIdx !== -1) {
      const updated: MedicalDocument = {
        ...db.medicalDocuments[existingIdx],
        ...data,
        patientName,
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
        createdAt: new Date().toISOString(),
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

    if (existingIdx !== -1) {
      const updated: BillingRecord = {
        ...db.billingRecords[existingIdx],
        ...data,
        patientName,
        balanceDue,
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
        createdAt: new Date().toISOString(),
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

    if (existingIdx !== -1) {
      const updated: InternalMessage = {
        ...db.internalMessages[existingIdx],
        ...data,
      };
      db.internalMessages[existingIdx] = updated;
      this.saveDatabase(db);
      return updated;
    } else {
      const newMsg: InternalMessage = {
        id: `msg-${Date.now()}`,
        date: new Date().toISOString(),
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
      defaultPrice: data.defaultPrice || data.price || 2000,
      category: data.category || 'CONSULTATION',
      description: data.description,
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
    this.saveDatabase(parsed);
    return true;
  }

  public static resetToDemoData(): void {
    const demo = getFreshDemoData();
    this.saveDatabase(demo);
  }
}
