/**
 * MediFlow DZ — Clean Initial Database & Demonstration Dataset
 * Designed for Medical Practices in Algeria.
 */

import { DatabaseSchema, Medication, MedicalAct, UserAccount, ClinicSettings } from '../types';
import { BRAND_CONFIG } from '../config/brand';

export const DEFAULT_CLINIC_SETTINGS: ClinicSettings = {
  clinicName: BRAND_CONFIG.defaultClinic.name,
  doctorName: BRAND_CONFIG.defaultClinic.doctorName,
  specialty: BRAND_CONFIG.defaultClinic.specialty,
  orderNumber: BRAND_CONFIG.defaultClinic.orderNumber,
  phone: BRAND_CONFIG.defaultClinic.phone,
  email: BRAND_CONFIG.defaultClinic.email,
  address: BRAND_CONFIG.defaultClinic.address,
  wilaya: BRAND_CONFIG.defaultClinic.wilaya,
  receiptFooter: BRAND_CONFIG.defaultClinic.receiptFooter,
  currencySymbol: 'DA',
  language: 'fr',
  soundAlertsEnabled: true,
  workingHours: {
    start: '08:30',
    end: '17:00',
    slotDurationMinutes: 20,
    workingDays: [0, 1, 2, 3, 4, 6], // Dimanche à Jeudi + Samedi (Vendredi repos)
  },
};

export const STANDARD_MEDICAL_ACTS: MedicalAct[] = [
  { id: 'act-1', code: 'CS', name: 'Consultation de médecine générale', defaultPrice: 2000, category: 'CONSULTATION', description: 'Examen clinique général et prescription' },
  { id: 'act-2', code: 'ECG', name: 'Électrocardiogramme (ECG)', defaultPrice: 1500, category: 'DIAGNOSTIC', description: 'Tracé 12 dérivations avec interprétation' },
  { id: 'act-3', code: 'ECHO', name: 'Échographie abdominale / pelvienne', defaultPrice: 3500, category: 'DIAGNOSTIC', description: 'Examen échographique au cabinet' },
  { id: 'act-4', code: 'GLYC', name: 'Glycémie capillaire', defaultPrice: 300, category: 'DIAGNOSTIC', description: 'Mesure instantanée de la glycémie' },
  { id: 'act-5', code: 'INJ', name: 'Injection (IM / SC / IV)', defaultPrice: 500, category: 'SOIN', description: 'Administration de traitement injectable' },
  { id: 'act-6', code: 'PAN', name: 'Pansement et soins infirmiers', defaultPrice: 800, category: 'SOIN', description: 'Réfection de pansement et désinfection' },
  { id: 'act-7', code: 'CERT', name: 'Certificat médical d’aptitude', defaultPrice: 1500, category: 'CONSULTATION', description: 'Bilan d’aptitude physique ou sportive' },
];

export const REFERENCE_MEDICATIONS: Medication[] = [
  { id: 'med-1', brandName: 'Doliprane', genericName: 'Paracétamol', form: 'Comprimé', strength: '1000 mg', route: 'Orale', category: 'Antalgique / Antipyrétique', packaging: 'Boîte de 8', isFavorite: true },
  { id: 'med-2', brandName: 'Augmentin', genericName: 'Amoxicilline + Acide Clavulanique', form: 'Comprimé dispersible', strength: '1 g / 125 mg', route: 'Orale', category: 'Antibiotique', packaging: 'Boîte de 14', isFavorite: true },
  { id: 'med-3', brandName: 'Amoxil', genericName: 'Amoxicilline', form: 'Gélule', strength: '500 mg', route: 'Orale', category: 'Antibiotique', packaging: 'Boîte de 12', isFavorite: true },
  { id: 'med-4', brandName: 'Profenid', genericName: 'Kétoprofène', form: 'Comprimé sécable', strength: '100 mg', route: 'Orale', category: 'Anti-inflammatoire non stéroïdien (AINS)', packaging: 'Boîte de 30', isFavorite: true },
  { id: 'med-5', brandName: 'Inexium', genericName: 'Ésoméprazole', form: 'Comprimé gastro-résistant', strength: '20 mg', route: 'Orale', category: 'Inhibiteur de la pompe à protons (IPP)', packaging: 'Boîte de 28', isFavorite: true },
  { id: 'med-6', brandName: 'Glucophage', genericName: 'Metformine', form: 'Comprimé pelliculé', strength: '850 mg', route: 'Orale', category: 'Antidiabétique oral', packaging: 'Boîte de 30', isFavorite: true },
  { id: 'med-7', brandName: 'Amlor', genericName: 'Amlodipine', form: 'Gélule', strength: '5 mg', route: 'Orale', category: 'Antihypertenseur (Inhibiteur calcique)', packaging: 'Boîte de 30', isFavorite: true },
  { id: 'med-8', brandName: 'Triatec', genericName: 'Ramipril', form: 'Comprimé', strength: '5 mg', route: 'Orale', category: 'Antihypertenseur (IEC)', packaging: 'Boîte de 28', isFavorite: true },
  { id: 'med-9', brandName: 'Zyrtec', genericName: 'Cétirizine', form: 'Comprimé pelliculé sécable', strength: '10 mg', route: 'Orale', category: 'Antihistaminique', packaging: 'Boîte de 20', isFavorite: false },
  { id: 'med-10', brandName: 'Ventoline', genericName: 'Salbutamol', form: 'Suspension pour inhalation', strength: '100 µg/dose', route: 'Inhalée', category: 'Bronchodilatateur', packaging: 'Flacon de 200 doses', isFavorite: true },
  { id: 'med-11', brandName: 'Spasfon', genericName: 'Phloroglucinol', form: 'Comprimé orodispersible', strength: '80 mg', route: 'Orale', category: 'Antispasmodique', packaging: 'Boîte de 30', isFavorite: true },
  { id: 'med-12', brandName: 'Maxilase', genericName: 'Alpha-amylase', form: 'Sirop', strength: '200 U.CEIP/ml', route: 'Orale', category: 'Enzyme à visée anti-inflammatoire', packaging: 'Flacon 200 ml', isFavorite: false },
  { id: 'med-13', brandName: 'Solupred', genericName: 'Prednisolone', form: 'Comprimé orodispersible', strength: '20 mg', route: 'Orale', category: 'Corticoïde par voie générale', packaging: 'Boîte de 20', isFavorite: true },
  { id: 'med-14', brandName: 'Tahor', genericName: 'Atorvastatine', form: 'Comprimé pelliculé', strength: '20 mg', route: 'Orale', category: 'Hypolipémiant (Statine)', packaging: 'Boîte de 30', isFavorite: false },
  { id: 'med-15', brandName: 'Aspegic', genericName: 'Acétylsalicylate de lysine', form: 'Poudre pour solution buvable', strength: '100 mg', route: 'Orale', category: 'Antiagrégant plaquettaire', packaging: 'Boîte de 30 sachets', isFavorite: true },
];

export const DEFAULT_USERS: UserAccount[] = [];

export const DEMO_USERS: UserAccount[] = [
  { id: 'usr-1', username: 'docteur', displayName: 'Dr. A. Benali', role: 'DOCTOR', email: 'dr.benali@mediflow-dz.com', isActive: true, createdAt: '2026-01-01T08:00:00Z' },
  { id: 'usr-2', username: 'secretaire', displayName: 'Samia K. (Secrétaire)', role: 'SECRETARY', email: 'secretaire@mediflow-dz.com', isActive: true, createdAt: '2026-01-01T08:00:00Z' },
  { id: 'usr-3', username: 'admin', displayName: 'Administrateur Cabinet', role: 'ADMIN', email: 'admin@mediflow-dz.com', isActive: true, createdAt: '2026-01-01T08:00:00Z' },
];

export const INITIAL_EMPTY_DATA: DatabaseSchema = {
  settings: DEFAULT_CLINIC_SETTINGS,
  patients: [],
  consultations: [],
  prescriptions: [],
  medications: [],
  appointments: [],
  waitingQueue: [],
  medicalDocuments: [],
  medicalActs: [],
  billingRecords: [],
  internalMessages: [],
  users: [],
};

/**
 * Returns a pristine deep clone of the empty database structure.
 */
export function getFreshEmptyData(): DatabaseSchema {
  return JSON.parse(JSON.stringify(INITIAL_EMPTY_DATA));
}

/**
 * Realistic fictitious Algerian demo dataset for demonstration and preview mode.
 */
export function getFreshDemoData(): DatabaseSchema {
  const data = getFreshEmptyData();
  const today = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();

  data.medications = JSON.parse(JSON.stringify(REFERENCE_MEDICATIONS));
  data.medicalActs = JSON.parse(JSON.stringify(STANDARD_MEDICAL_ACTS));

  data.settings = {
    clinicName: 'Cabinet Médical MediFlow',
    doctorName: 'Dr. A. Benali',
    specialty: 'Médecine Générale',
    orderNumber: 'MD-16-8924',
    phone: '0550 12 34 56',
    email: 'contact@mediflow-dz.com',
    address: '12 Rue Didouche Mourad, Alger',
    wilaya: 'Alger (16)',
    receiptFooter: 'Cabinet Médical — Suivi et consultations sur rendez-vous.',
    currencySymbol: 'DA',
    language: 'fr',
    soundAlertsEnabled: true,
    workingHours: {
      start: '08:30',
      end: '17:00',
      slotDurationMinutes: 20,
      workingDays: [0, 1, 2, 3, 4, 6],
    },
  };

  data.users = DEMO_USERS;
  data.internalMessages = [
    {
      id: 'msg-1',
      date: now,
      fromUser: 'Samia (Secrétaire)',
      toUser: 'Dr. Benali',
      senderRole: 'SECRETAIRE',
      content: 'Bonjour Docteur, la salle d’attente est prête et les dossiers du jour sont vérifiés.',
      priority: 'NORMAL',
      isRead: false,
    },
  ];

  data.patients = [
    {
      id: 'pat-1',
      reference: 'PAT-2026-0001',
      firstName: 'Mohamed',
      lastName: 'Brahimi',
      birthDate: '1974-05-14',
      gender: 'M',
      phone: '0551 23 45 67',
      email: 'm.brahimi@gmail.com',
      address: 'Cité 150 Logements, Bab Ezzouar, Alger',
      emergencyContact: 'Amina Brahimi (Épouse)',
      emergencyPhone: '0552 98 76 54',
      bloodGroup: 'O+',
      allergies: ['Pénicilline'],
      chronicDiseases: ['Hypertension artérielle (HTA)', 'Diabète de type 2'],
      medicalHistory: 'HTA diagnostiquée en 2018, suivie régulièrement.',
      surgicalHistory: 'Appendicectomie en 1995.',
      currentTreatments: 'Amlor 5mg (1 cp/j le matin), Metformine 850mg (1 cp 2x/j).',
      notes: 'Patient régulier, observance thérapeutique correcte.',
      createdAt: '2026-01-10T09:30:00Z',
      updatedAt: '2026-03-01T10:15:00Z',
    },
    {
      id: 'pat-2',
      reference: 'PAT-2026-0002',
      firstName: 'Fatima Zohra',
      lastName: 'Amrani',
      birthDate: '1988-11-22',
      gender: 'F',
      phone: '0662 34 56 78',
      email: 'fz.amrani@outlook.com',
      address: '14 Boulevard Colonel Amirouche, Alger Centre',
      emergencyContact: 'Karim Amrani (Frère)',
      emergencyPhone: '0770 12 34 56',
      bloodGroup: 'A+',
      allergies: ['Aspirine', 'AINS'],
      chronicDiseases: ['Asthme bronchique'],
      medicalHistory: 'Asthme intermittent modéré.',
      surgicalHistory: 'Aucune.',
      currentTreatments: 'Ventoline en cas de crise.',
      notes: 'Sensibilité accrue aux poussières et pollens printaniers.',
      createdAt: '2026-01-15T14:00:00Z',
      updatedAt: '2026-02-20T11:00:00Z',
    },
    {
      id: 'pat-3',
      reference: 'PAT-2026-0003',
      firstName: 'Yacine',
      lastName: 'Meghari',
      birthDate: '2002-08-30',
      gender: 'M',
      phone: '0771 45 67 89',
      address: 'Hydra, Alger',
      bloodGroup: 'B+',
      allergies: [],
      chronicDiseases: [],
      medicalHistory: 'R.A.S.',
      currentTreatments: 'Aucun.',
      notes: 'Certificat de sport demandé.',
      createdAt: '2026-02-01T10:00:00Z',
      updatedAt: '2026-02-01T10:00:00Z',
    },
    {
      id: 'pat-4',
      reference: 'PAT-2026-0004',
      firstName: 'Khadidja',
      lastName: 'Bensaid',
      birthDate: '1960-03-12',
      gender: 'F',
      phone: '0555 89 12 34',
      address: 'Kouba, Alger',
      emergencyContact: 'Tarek Bensaid (Fils)',
      emergencyPhone: '0550 44 33 22',
      bloodGroup: 'AB+',
      allergies: ['Sulfamides'],
      chronicDiseases: ['Ostéoporose', 'Dyslipidémie'],
      medicalHistory: 'Fracture du poignet gauche en 2021 consolidée.',
      currentTreatments: 'Tahor 20mg, Calcium + Vitamine D.',
      notes: 'Contrôle bilan lipidique semestriel.',
      createdAt: '2026-02-10T11:30:00Z',
      updatedAt: '2026-02-10T11:30:00Z',
    },
  ];

  data.appointments = [
    {
      id: 'rdv-1',
      reference: 'RDV-2026-001',
      patientId: 'pat-1',
      patientName: 'Mohamed Brahimi',
      patientPhone: '0551 23 45 67',
      date: today,
      startTime: '09:00',
      durationMinutes: 20,
      reason: 'Suivi HTA & renouvellement traitement',
      status: 'ARRIVED',
      notes: 'Patient arrivé en avance, assis en salle d’attente.',
      createdAt: now,
    },
    {
      id: 'rdv-2',
      reference: 'RDV-2026-002',
      patientId: 'pat-2',
      patientName: 'Fatima Zohra Amrani',
      patientPhone: '0662 34 56 78',
      date: today,
      startTime: '09:30',
      durationMinutes: 20,
      reason: 'Toux sèche persistante et gêne respiratoire',
      status: 'CONFIRMED',
      notes: 'Venue avec ses anciennes radios.',
      createdAt: now,
    },
    {
      id: 'rdv-3',
      reference: 'RDV-2026-003',
      patientId: 'pat-3',
      patientName: 'Yacine Meghari',
      patientPhone: '0771 45 67 89',
      date: today,
      startTime: '10:00',
      durationMinutes: 20,
      reason: 'Certificat médical de non contre-indication (Football)',
      status: 'SCHEDULED',
      createdAt: now,
    },
    {
      id: 'rdv-4',
      reference: 'RDV-2026-004',
      patientId: 'pat-4',
      patientName: 'Khadidja Bensaid',
      patientPhone: '0555 89 12 34',
      date: today,
      startTime: '11:00',
      durationMinutes: 30,
      reason: 'Bilan lipidique et douleurs articulaires lombaires',
      status: 'SCHEDULED',
      createdAt: now,
    },
  ];

  data.waitingQueue = [
    {
      id: 'wait-1',
      ticketNumber: 1,
      patientId: 'pat-1',
      patientName: 'Mohamed Brahimi',
      appointmentId: 'rdv-1',
      isWalkIn: false,
      arrivalTime: new Date(Date.now() - 25 * 60 * 1000).toISOString(),
      status: 'WAITING',
      priority: 'NORMAL',
      notes: 'Dossier prêt au bureau.',
    },
    {
      id: 'wait-2',
      ticketNumber: 2,
      patientId: 'pat-2',
      patientName: 'Fatima Zohra Amrani',
      appointmentId: 'rdv-2',
      isWalkIn: false,
      arrivalTime: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      status: 'WAITING',
      priority: 'NORMAL',
    },
  ];

  data.consultations = [
    {
      id: 'cs-1',
      reference: 'CS-2026-0089',
      patientId: 'pat-1',
      patientName: 'Mohamed Brahimi',
      date: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
      vitals: {
        systolicBp: 135,
        diastolicBp: 85,
        weight: 78,
        height: 174,
        bmi: 25.8,
        temperature: 36.8,
        heartRate: 72,
        bloodSugar: 1.15,
        spO2: 98,
      },
      reason: 'Contrôle tensionnel et bilan glycémique',
      clinicalExamination: 'Examen cardio-vasculaire sans anomalie auscultatoire. B1/B2 réguliers, pas de souffle. Pouls périphériques bien perçus. Pas d’œdèmes des membres inférieurs.',
      diagnosis: 'Hypertension artérielle essentielle bien équilibrée, Diabète type 2 stable',
      actionPlan: 'Maintien de la bithérapie actuelle. Recommander régime hyposodé et marche 30 min/jour.',
      plannedTreatment: 'Amlor 5mg le matin, Metformine 850mg matin et soir.',
      recommendations: 'Surveillance tensionnelle bimensuelle et carnet de glycémies capillaires.',
      status: 'FINALIZED',
      finalizedAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
      fee: 2000,
      billingStatus: 'PAID',
      createdAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
      updatedAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
    },
  ];

  data.prescriptions = [
    {
      id: 'ord-1',
      reference: 'ORD-2026-0089',
      patientId: 'pat-1',
      patientName: 'Mohamed Brahimi',
      patientAge: 51,
      consultationId: 'cs-1',
      date: today,
      type: 'CHRONIQUE',
      items: [
        {
          id: 'item-1',
          medicationName: 'Amlor',
          dosage: '5 mg',
          form: 'Gélule',
          frequency: '1 gélule par jour le matin',
          route: 'Orale',
          duration: '3 mois',
          quantity: '3 boîtes',
          instructions: 'À prendre au petit-déjeuner',
          renewal: 2,
        },
        {
          id: 'item-2',
          medicationName: 'Glucophage (Metformine)',
          dosage: '850 mg',
          form: 'Comprimé',
          frequency: '1 comprimé deux fois par jour',
          route: 'Orale',
          duration: '3 mois',
          quantity: '6 boîtes',
          instructions: 'Pendant les repas du matin et du soir',
          renewal: 2,
        },
      ],
      notes: 'Traitement chronique pour 3 mois avec bilan de contrôle à renouvellement.',
      createdAt: now,
    },
  ];

  data.billingRecords = [
    {
      id: 'fac-1',
      reference: 'FAC-2026-0089',
      date: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
      patientId: 'pat-1',
      patientName: 'Mohamed Brahimi',
      consultationId: 'cs-1',
      acts: [{ name: 'Consultation de médecine générale', price: 2000, quantity: 1 }],
      totalAmount: 2000,
      amountPaid: 2000,
      balanceDue: 0,
      paymentMethod: 'ESPECES',
      status: 'PAID',
      createdAt: new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString(),
    },
  ];

  data.medicalDocuments = [
    {
      id: 'doc-1',
      reference: 'DOC-2026-0034',
      type: 'CERTIFICAT_MEDICAL',
      title: 'Certificat médical de repos',
      patientId: 'pat-1',
      patientName: 'Mohamed Brahimi',
      patientAge: 51,
      date: today,
      content: 'Je soussigné, Dr. A. Benali, Docteur en médecine générale, certifie avoir examiné ce jour le patient Mohamed Brahimi, né le 14/05/1974, et que son état de santé nécessite un repos médical justifié de 03 (trois) jours à compter de ce jour, sauf complication.',
      customFields: { nbJours: 3 },
      createdAt: now,
    },
  ];

  return data;
}

export const INITIAL_DEMO_DATA = getFreshDemoData();
