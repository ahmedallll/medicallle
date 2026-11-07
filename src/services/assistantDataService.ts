/**
 * MediFlow DZ — Clinical Practice Data Service
 * Read-only clinical data access layer for medical practice statistics,
 * patient searches, and workflow queries.
 */

import { StorageRepository } from './storage';
import { formatDZD, formatDate, formatDateTime, calculateAge } from '../utils/formatters';
import type {
  Patient,
  Consultation,
  Prescription,
  Appointment,
  BillingRecord,
  ClinicSettings,
  WaitingQueueEntry,
} from '../types';

export interface ClinicOverviewData {
  settings: ClinicSettings;
  todayStats: {
    appointmentsCount: number;
    waitingCount: number;
    completedConsultationsCount: number;
    todayRevenue: number;
  };
  totalPatients: number;
  totalConsultations: number;
  totalPrescriptions: number;
  totalOutstandingDebt: number;
}

export class AssistantDataService {
  /**
   * Get executive snapshot of the clinic
   */
  public static async getStoreOverview(): Promise<ClinicOverviewData> {
    const db = StorageRepository.getDatabase();
    const todayStr = new Date().toISOString().slice(0, 10);

    const todayAppts = db.appointments.filter((a) => a.date === todayStr);
    const waitingEntries = db.waitingQueue.filter((q) => q.status === 'WAITING' || q.status === 'CALLED');
    const todayConsultations = db.consultations.filter((c) => c.date.startsWith(todayStr));
    const todayBilling = db.billingRecords.filter((b) => b.date === todayStr);
    const todayRevenue = todayBilling.reduce((sum, b) => sum + b.amountPaid, 0);

    const totalDebt = db.billingRecords.reduce((sum, b) => {
      const balance = Math.max(0, b.totalAmount - b.amountPaid);
      return sum + balance;
    }, 0);

    return {
      settings: db.settings,
      todayStats: {
        appointmentsCount: todayAppts.length,
        waitingCount: waitingEntries.length,
        completedConsultationsCount: todayConsultations.length,
        todayRevenue,
      },
      totalPatients: db.patients.filter((p) => !p.archived).length,
      totalConsultations: db.consultations.length,
      totalPrescriptions: db.prescriptions.length,
      totalOutstandingDebt: totalDebt,
    };
  }

  /**
   * Search patients by keyword
   */
  public static async searchPatients(term: string): Promise<Patient[]> {
    const q = term.toLowerCase().trim();
    const patients = StorageRepository.getPatients();
    return patients.filter(
      (p) =>
        !p.archived &&
        (p.lastName.toLowerCase().includes(q) ||
          p.firstName.toLowerCase().includes(q) ||
          p.reference.toLowerCase().includes(q) ||
          p.phone.includes(q))
    );
  }

  /**
   * Get full medical dossier summary for a patient
   */
  public static async getPatientMedicalSummary(patientId: string) {
    const db = StorageRepository.getDatabase();
    const patient = db.patients.find((p) => p.id === patientId);
    if (!patient) return null;

    const consultations = db.consultations.filter((c) => c.patientId === patientId);
    const prescriptions = db.prescriptions.filter((p) => p.patientId === patientId);
    const appointments = db.appointments.filter((a) => a.patientId === patientId);
    const billing = db.billingRecords.filter((b) => b.patientId === patientId);

    return {
      patient,
      age: calculateAge(patient.birthDate),
      consultations,
      prescriptions,
      appointments,
      billing,
    };
  }

  /**
   * System context string formatted for AI assistance
   */
  public static async getSystemContext(): Promise<string> {
    const overview = await this.getStoreOverview();
    return `Cabinet Médical: ${overview.settings.clinicName || 'MediFlow DZ'}
Médecin: Dr. ${overview.settings.doctorName} (${overview.settings.specialty})
Patientèle active: ${overview.totalPatients} dossiers
Consultations enregistrées: ${overview.totalConsultations}
Rendez-vous aujourd'hui: ${overview.todayStats.appointmentsCount}
En attente au cabinet: ${overview.todayStats.waitingCount} patients
Recette journalière: ${formatDZD(overview.todayStats.todayRevenue)}`;
  }
}
