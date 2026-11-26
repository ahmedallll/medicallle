/**
 * MediFlow DZ — Medical Domain Type Definitions
 * Designed for Medical Practices, General Practitioners and Specialists in Algeria.
 */

export type { ProductEdition } from '../config/brand';

export type Gender = 'M' | 'F';

export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-' | 'UNKNOWN';

export interface Patient {
  id: string;
  reference: string; // e.g. "PAT-2026-0042"
  firstName: string;
  lastName: string;
  birthDate: string; // YYYY-MM-DD
  gender: Gender;
  phone: string;
  email?: string;
  address?: string;
  emergencyContact?: string;
  emergencyPhone?: string;
  bloodGroup?: BloodGroup;
  allergies?: string[];
  chronicDiseases?: string[]; // e.g. Diabète, HTA, Asthme, Insuffisance cardiaque
  medicalHistory?: string;
  surgicalHistory?: string;
  currentTreatments?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export interface ArchivalMetadata {
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export type ArchivableModule =
  | 'patients'
  | 'consultations'
  | 'prescriptions'
  | 'appointments'
  | 'waiting_queue'
  | 'medical_documents'
  | 'billing'
  | 'medications'
  | 'medical_acts'
  | 'messages'
  | 'users';

export interface MedicalVitals {
  systolicBp?: number;  // mmHg (e.g. 120)
  diastolicBp?: number; // mmHg (e.g. 80)
  weight?: number;      // kg (e.g. 72.5)
  height?: number;      // cm (e.g. 175)
  bmi?: number;         // calculated automatically kg/m^2
  temperature?: number; // °C (e.g. 37.2)
  heartRate?: number;   // bpm (e.g. 75)
  bloodSugar?: number;  // g/L (e.g. 0.95)
  spO2?: number;        // % (e.g. 98)
}

export type ConsultationStatus = 'DRAFT' | 'FINALIZED';

export interface ConsultationAmendment {
  id: string;
  date: string;
  author: string;
  note: string;
}

export interface Consultation {
  id: string;
  reference: string; // e.g. "CS-2026-0128"
  patientId: string;
  patientName: string;
  date: string; // ISO
  vitals: MedicalVitals;
  reason: string; // Motif de consultation
  relevantHistory?: string; // Antécédents pertinents
  clinicalExamination: string; // Examen clinique
  observations?: string; // Observations
  diagnosis: string; // Diagnostic posé par le praticien
  actionPlan: string; // Conduite à tenir
  plannedTreatment?: string; // Traitement prévu
  recommendations?: string; // Recommandations et hygiène de vie
  followUpDate?: string; // Prochaine visite de contrôle
  status: ConsultationStatus;
  finalizedAt?: string;
  amendments?: ConsultationAmendment[];
  linkedPrescriptionId?: string;
  fee: number; // Montant honoraires en DA
  billingStatus: 'PAID' | 'UNPAID' | 'PARTIAL';
  createdAt: string;
  updatedAt: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export interface PrescriptionItem {
  id: string;
  medicationId?: string;
  medicationName: string;
  catalogueId?: string;
  commercialName?: string;
  dci?: string;
  dosage?: string; // e.g. "1000 mg", "500 mg"
  form?: string;   // e.g. "Comprimé", "Gélule", "Sirop", "Sachet", "Injectable"
  packaging?: string; // e.g. "B/8", "B/1 FL DE 240 ML"
  laboratory?: string; // e.g. "SAFI-AVENTIS"
  sourceCatalogueEdition?: string; // e.g. "juin 2026"
  frequency?: string; // e.g. "1 comprimé 3 fois par jour"
  route?: string;  // e.g. "Orale", "Cutanée", "Intramusculaire"
  duration?: string; // e.g. "7 jours", "1 mois"
  quantity?: string; // e.g. "1 boîte", "2 flacons"
  instructions?: string; // e.g. "Pendant les repas", "À jeun"
  renewal?: number; // Nombre de renouvellements autorisés
}

export type PrescriptionType = 'STANDARD' | 'CHRONIQUE' | 'URGENCE' | 'RENOUVELLEMENT';

export interface NationalMedicineItem {
  id: string;
  registrationNumber?: string;
  brandName: string;
  dci: string;
  dosage: string;
  form: string;
  packaging?: string;
  laboratory?: string;
  country?: string;
  list?: string;
  listLabel?: string;
  edition?: string;
}

export interface Prescription {
  id: string;
  reference: string; // e.g. "ORD-2026-0312"
  patientId: string;
  patientName: string;
  patientAge?: number | string;
  consultationId?: string;
  date: string; // YYYY-MM-DD
  doctorName?: string;
  diagnosis?: string;
  type?: PrescriptionType;
  items: PrescriptionItem[];
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export interface Medication {
  id: string;
  brandName?: string; // Nom commercial (e.g. "Doliprane", "Augmentin")
  commercialName?: string; // Alias
  genericName?: string; // DCI (e.g. "Paracétamol", "Amoxicilline + Acide clavulanique")
  dci?: string; // Alias
  form: string; // Forme pharmaceutique (e.g. "Comprimé", "Sirop", "Gélule")
  strength?: string; // Dosage (e.g. "1000 mg", "500 mg/5ml")
  dosage?: string; // Alias
  defaultPosology?: string;
  indications?: string;
  contraindications?: string;
  route?: string; // Voie (e.g. "Orale", "Injectable", "Cutanée")
  category?: string; // Classe / Catégorie
  packaging?: string; // Conditionnement (e.g. "Boîte de 8")
  notes?: string;
  isFavorite?: boolean;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export type AppointmentType = 'CONSULTATION' | 'FOLLOW_UP' | 'EMERGENCY' | 'ROUTINE' | 'OTHER';

export type AppointmentStatus =
  | 'SCHEDULED'
  | 'CONFIRMED'
  | 'ARRIVED'
  | 'WAITING'
  | 'IN_CONSULTATION'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

export interface Appointment {
  id: string;
  reference: string; // e.g. "RDV-2026-0819"
  patientId: string;
  patientName: string;
  patientPhone: string;
  date: string; // YYYY-MM-DD
  time?: string;
  startTime: string; // HH:mm
  durationMinutes: number; // e.g. 15, 20, 30
  type?: AppointmentType;
  reason: string; // Motif
  status: AppointmentStatus;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export type WaitingStatus =
  | 'WAITING'
  | 'CALLED'
  | 'IN_CONSULTATION'
  | 'COMPLETED'
  | 'CANCELLED';

export type WaitingPriority = 'NORMAL' | 'URGENT' | 'ELDERLY' | 'CHILD';

export interface WaitingQueueEntry {
  id: string;
  ticketNumber: number; // e.g. 1, 2, 3...
  patientId: string;
  patientName: string;
  appointmentId?: string;
  isWalkIn: boolean;
  arrivalTime: string; // ISO
  status: WaitingStatus;
  calledAt?: string;
  consultationStartedAt?: string;
  completedAt?: string;
  priority: WaitingPriority;
  notes?: string;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export type MedicalDocumentType =
  | 'CERTIFICATE_GOOD_HEALTH'
  | 'CERTIFICATE_FITNESS'
  | 'WORK_STOPPAGE'
  | 'PRESENCE_CERTIFICATE'
  | 'REFERRAL_LETTER'
  | 'LAB_REQUEST'
  | 'IMAGING_REQUEST'
  | 'CERTIFICAT_MEDICAL'
  | 'CERTIFICAT_APTITUDE'
  | 'ARRET_TRAVAIL'
  | 'CERTIFICAT_PRESENCE'
  | 'LETTRE_ORIENTATION'
  | 'DEMANDE_ANALYSES'
  | 'DEMANDE_IMAGERIE'
  | 'COMPTE_RENDU'
  | 'CUSTOM'
  | 'AUTRE';

export interface MedicalDocument {
  id: string;
  reference: string; // e.g. "DOC-2026-0156"
  type: MedicalDocumentType;
  title: string;
  patientId: string;
  patientName: string;
  patientAge?: number | string;
  date: string; // YYYY-MM-DD
  consultationId?: string;
  content: string;
  daysOfRest?: number;
  doctorName?: string;
  customFields?: Record<string, any>;
  selectedLabTestIds?: string[];
  selectedLabPanelIds?: string[];
  referralData?: {
    letterType?: 'ORIGINAL' | 'COPY';
    recipientName?: string;
    recipientSpecialty?: string;
    salutation?: string;
    reason?: string;
    clinicalSummary?: string;
    observations?: string;
    treatmentGiven?: string;
    requestedOpinion?: string;
  };
  createdAt: string;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export interface MedicalAct {
  id: string;
  code: string; // e.g. "CS", "ECG", "ECHO", "PAN"
  name: string;
  defaultPrice: number; // in DA
  category: 'CONSULTATION' | 'DIAGNOSTIC' | 'SOIN' | 'AUTRE';
  description?: string;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export type BillingPaymentMethod =
  | 'ESPECES'
  | 'CIB'
  | 'EDAHABIA'
  | 'BARIDIMOB'
  | 'VIREMENT'
  | 'AUTRE';

export type PaymentMethod = BillingPaymentMethod | any;
export type PaymentStatus = 'PAID' | 'PARTIAL' | 'UNPAID' | 'PENDING';

export interface PaymentTransaction {
  id: string;
  receiptNumber: string; // e.g. "REC-2026-0042"
  billingRecordId: string;
  amount: number; // in DA
  paymentMethod: BillingPaymentMethod;
  date: string; // ISO
  notes?: string;
  receivedBy?: string;
  createdAt: string;
}

export interface BillingRecord {
  id: string;
  reference: string; // e.g. "FAC-2026-0245"
  date: string; // ISO
  patientId: string;
  patientName: string;
  consultationId?: string;
  acts: Array<{
    actId?: string;
    name?: string;
    actName?: string;
    price: number;
    quantity?: number;
  }>;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  discount?: number;
  paymentMethod: BillingPaymentMethod | any;
  status: 'PAID' | 'PARTIAL' | 'UNPAID' | 'PENDING';
  paymentTransactions?: PaymentTransaction[];
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export interface InternalMessage {
  id: string;
  date: string; // ISO
  createdAt?: string;
  fromUser?: string;
  senderName?: string;
  toUser?: string;
  senderRole: 'MEDECIN' | 'SECRETAIRE' | 'ADMIN' | 'DOCTOR' | 'SECRETARY';
  content: string;
  priority?: 'LOW' | 'NORMAL' | 'URGENT';
  urgency?: 'LOW' | 'NORMAL' | 'URGENT';
  isRead: boolean;
  readAt?: string;
  updatedAt?: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export type UserRole = 'ADMIN' | 'DOCTOR' | 'SECRETARY';

export interface UserAccount {
  id: string;
  username: string;
  displayName: string;
  fullName?: string;
  role: UserRole;
  customPermissions?: Record<string, boolean> | null;
  permissions?: Record<string, boolean>;
  email?: string;
  avatar?: string;
  isActive: boolean;
  mustChangePassword?: boolean;
  lastLoginAt?: string;
  createdAt: string;
  archived?: boolean;
  archivedAt?: string;
  archivedBy?: string;
  archiveReason?: string;
}

export interface ClinicWorkingHours {
  start: string; // "08:30"
  end: string;   // "17:00"
  slotDurationMinutes: number; // 20
  workingDays: number[]; // 0=Sunday, 1=Monday, 2=Tuesday, 3=Wednesday, 4=Thursday, 6=Saturday
}

export type PaperSize = 'A4' | 'A5';
export type CallChimeStyle = 'hospital_pa' | 'warm_bell' | 'reception_ding';

export interface OrdonnancePdfModel {
  enabled: boolean;
  fileName: string;
  paperSize: PaperSize;
  widthMm: number;
  heightMm: number;
  pageCount: number;
  renderedImageDataUrl: string;
  hideDefaultHeaderAndFooter: boolean;
  contentTopMm: number;
  contentBottomMm: number;
  contentSideMm: number;
  uploadedAt: string;
  fileSizeBytes?: number;
}

export interface ClinicSettings {
  clinicName: string;
  doctorName: string;
  specialty: string;
  orderNumber: string; // Numéro d'Ordre des Médecins
  phone: string;
  email: string;
  address: string;
  wilaya: string;
  receiptFooter: string;
  currencySymbol: string;
  language: 'fr' | 'ar';
  logo?: string;
  soundAlertsEnabled: boolean;
  callChimeStyle?: CallChimeStyle;
  callVoiceAnnouncement?: boolean;
  workingHours: ClinicWorkingHours;
  printHeaderTitle?: string;
  printHeaderSubtitle?: string;
  printFooterNote?: string;
  licenseNumber?: string;
  prescriptionPaperSize?: PaperSize;
  medicalDocumentPaperSize?: PaperSize;
  ordonnanceModel?: OrdonnancePdfModel;
  pageMarginCss?: string;
}

/** Structured Patient Medical History */
export type PatientMedicalHistoryCategory = 'ANTECEDENT' | 'ALLERGIE' | 'PATHOLOGIE' | 'AUTRE';

export interface HistoryModificationRecord {
  id: string;
  modifiedAt: string; // ISO
  modifiedBy: string;
  previousType?: string;
  previousContent: string;
  previousReaction?: string;
  previousEventDate?: string;
  note?: string;
}

export interface PatientMedicalHistoryEntry {
  id: string;
  patientId: string;
  category: PatientMedicalHistoryCategory;
  type: string;
  content: string;
  reaction?: string; // Optional for allergies
  eventDate?: string; // e.g. YYYY-MM-DD or year
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
  modifications?: HistoryModificationRecord[];
}

/** Standalone and Merged Patient Vital Signs */
export interface PatientVitalEntry {
  id: string;
  patientId: string;
  consultationId?: string;
  date: string; // ISO or YYYY-MM-DDTHH:mm
  systolicBp?: number;
  diastolicBp?: number;
  weight?: number;
  height?: number;
  bmi?: number;
  temperature?: number;
  heartRate?: number;
  bloodSugar?: number;
  spO2?: number;
  notes?: string;
  source: 'CONSULTATION' | 'STANDALONE';
  createdAt: string;
  updatedAt?: string;
}

/** Reusable Clinical and Report Templates */
export type ClinicalTemplateCategory =
  | 'EXAMEN_CLINIQUE'
  | 'DIAGNOSTIC'
  | 'CONSULTATION'
  | 'SUIVI_MEDICAL'
  | 'COMPTE_RENDU';

export interface ClinicalTemplate {
  id: string;
  title: string;
  category: ClinicalTemplateCategory;
  content: string;
  tags?: string[];
  isDefault?: boolean;
  archived?: boolean;
  createdAt: string;
  updatedAt?: string;
}

/** Categorized Lab Analysis Catalogue */
export type LabCategory =
  | 'HEMATOLOGIE'
  | 'BIOCHIMIE'
  | 'IMMUNOLOGIE'
  | 'HORMONOLOGIE'
  | 'MICROBIOLOGIE'
  | 'AUTRE';

export interface LabAnalysisItem {
  id: string;
  code?: string;
  name: string;
  category: LabCategory;
  defaultUnit?: string;
  normalRange?: string;
  fastingRequired?: boolean;
  updatedAt?: string;
}

export interface LabPanel {
  id: string;
  name: string;
  description?: string;
  testIds: string[];
  isDefault?: boolean;
  updatedAt?: string;
}

/** Medical Imaging & Document Attachments */
export type ImagingModality =
  | 'RADIOGRAPHIE'
  | 'ECHOGRAPHIE'
  | 'SCANNER_TDM'
  | 'IRM'
  | 'MAMMOGRAPHIE'
  | 'ECG_TRACÉ'
  | 'AUTRE';

export interface MedicalAttachment {
  id: string;
  patientId: string;
  consultationId?: string;
  fileName: string;
  originalName: string;
  fileType: string; // e.g. "image/jpeg", "image/png", "application/pdf"
  fileSize: number;
  dataUrl?: string; // base64 or storage url
  storageBucket?: string;
  storagePath?: string;
  examinationDate: string; // YYYY-MM-DD
  modality: ImagingModality;
  anatomicalRegion: string;
  description?: string;
  reportText?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface DatabaseSchema {
  patients: Patient[];
  consultations: Consultation[];
  prescriptions: Prescription[];
  medications: Medication[];
  appointments: Appointment[];
  waitingQueue: WaitingQueueEntry[];
  medicalDocuments: MedicalDocument[];
  medicalActs: MedicalAct[];
  billingRecords: BillingRecord[];
  internalMessages: InternalMessage[];
  users: UserAccount[];
  settings: ClinicSettings;
  patientMedicalHistories?: PatientMedicalHistoryEntry[];
  patientVitalEntries?: PatientVitalEntry[];
  clinicalTemplates?: ClinicalTemplate[];
  medicalAttachments?: MedicalAttachment[];
  labCatalogues?: LabAnalysisItem[];
  labPanels?: LabPanel[];
  isCorruptedFallback?: boolean;
}
