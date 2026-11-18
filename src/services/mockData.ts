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
  callChimeStyle: 'hospital_pa',
  callVoiceAnnouncement: true,
  prescriptionPaperSize: 'A5',
  medicalDocumentPaperSize: 'A4',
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

export const PREDEFINED_HISTORY_TYPES = {
  ANTECEDENT: [
    'HTA (Hypertension Artérielle)',
    'Diabète de type 1',
    'Diabète de type 2',
    'Pathologie cardiaque ischémique',
    'Insuffisance rénale chronique',
    'Asthme bronchique',
    'Hépatite chronique',
    'Accident Vasculaire Cérébral (AVC / AIT)',
    'Ulcère gastro-duodénal',
    'Dyslipidémie mixte',
    'Épilepsie',
    'Dysthyroïdie / Goitre',
    'Chirurgie abdominale',
    'Chirurgie orthopédique',
    'Césarienne',
    'Appendicectomie',
    'Tabagisme actif',
    'Autre antécédent médical',
  ],
  ALLERGIE: [
    'Pénicilline / Bêta-lactamines',
    'Sulfamides',
    'AINS (Anti-inflammatoires non stéroïdiens)',
    'Aspirine (Acide acétylsalicylique)',
    'Produits de contraste iodés',
    'Latex',
    'Pollens / Rhinite allergique',
    'Acariens',
    'Venin d’hyménoptères (Abeille/Guêpe)',
    'Arachides et fruits à coque',
    'Œuf / Protéines du lait de vache',
    'Autre allergie médicamenteuse',
    'Autre allergie alimentaire',
  ],
  PATHOLOGIE: [
    'Cardiopathie hypertensive',
    'Insuffisance cardiaque congestive',
    'BPCO (Bronchopneumopathie)',
    'Néphropathie diabétique',
    'Arthrose dégénérative',
    'Polyarthrite rhumatoïde',
    'Lomboradiculalgie chronique',
    'Reflux gastro-œsophagien (RGO)',
    'Anémie ferriprive chronique',
    'Dépression / Troubles anxieux',
    'Autre pathologie active',
  ],
  AUTRE: [
    'Grossesse en cours',
    'Allaitement maternel',
    'Régime hyposodé strict',
    'Régime diabétique',
    'Patient sous anticoagulant oral',
    'Porteur de stimulateur cardiaque (Pacemaker)',
    'Information sociale ou administrative',
  ],
};

export const DEFAULT_CLINICAL_TEMPLATES = [
  {
    id: 'tpl-exam-general',
    title: 'Examen clinique général de routine',
    category: 'EXAMEN_CLINIQUE' as const,
    content: `État général conservé, patient eupnéique au repos, apyrétique.\nConjonctives bien colorées, pas d'ictère.\nExamen cardio-vasculaire : B1-B2 réguliers, pas de souffle surajouté, pouls périphériques bien perçus, pas d'OMI.\nExamen pleuro-pulmonaire : Murmure vésiculaire symétrique bilatéral sans râles crépitants ni sibilants.\nAbdomen souple, dépressible, indolore à la palpation, sans organomégalie.\nFosses lombaires libres, pas de signe de Giordano.\nAires ganglionnaires superficielles libres.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-exam-cardio',
    title: 'Examen cardio-vasculaire ciblé',
    category: 'EXAMEN_CLINIQUE' as const,
    content: `Patient conscient, calme, sans signe de détresse respiratoire.\nAuscultation cardiaque : Rythme régulier, bruits du cœur bien frappés, absence de galop ou de frottement péricardique.\nTension artérielle symétrique aux deux bras.\nPouls réguliers, bien frappés, symétriques.\nPas de turgescence jugulaire ni de reflux hépato-jugulaire.\nMembres inférieurs : Pas d'œdèmes godet-positifs, mollets souples indolores, pas de signe de Homans.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-exam-pulm',
    title: 'Examen pleuro-pulmonaire ciblé',
    category: 'EXAMEN_CLINIQUE' as const,
    content: `Fréquence respiratoire normale, pas de tirage ni d'utilisation des muscles respiratoires accessoires.\nAuscultation pulmonaire : Murmure vésiculaire présent et bilatéral.\nAbsence de bruits surajoutés (pas de ronchi, ni râles sibilants ou crépitants).\nPercussion : Sonorité pulmonaire normale symétrique.\nAmpliation thoracique conservée.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-exam-orl',
    title: 'Examen ORL / Sphère respiratoire haute',
    category: 'EXAMEN_CLINIQUE' as const,
    content: `Oropharynx : Muqueuse pharyngée propre, amygdales non hypertrophiées sans enduit pultacé ni fausses membranes.\nOtoscopie : Conduits auditifs externes libres, tympans grisâtres brillants sans perforation ni épanchement rétro-tympanique.\nRhinoscopie : Muqueuse nasale non congestive, pas d'obstruction ni de rhinorrhée purulente.\nAires ganglionnaires cervicales et sous-mandibulaires libres.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-diag-hta',
    title: 'Diagnostic : HTA essentielle équilibrée / non contrôlée',
    category: 'DIAGNOSTIC' as const,
    content: `Hypertension artérielle essentielle grade 1 modérée, sans retentissement viscéral aigu apparent.\nFacteurs de risque associés : à surveiller.\nConduite à tenir : Renforcement des mesures hygiéno-diététiques et adaptation thérapeutique.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-diag-diab',
    title: 'Diagnostic : Diabète de type 2 déséquilibré',
    category: 'DIAGNOSTIC' as const,
    content: `Diabète de type 2 avec déséquilibre glycémique modéré.\nAbsence de signes de cétose ou de décompensation aiguë.\nPrescription d'un contrôle de l'HbA1c et adaptation posologique de l'antidiabétique oral.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-diag-bronchite',
    title: 'Diagnostic : Bronchite aiguë présumée virale',
    category: 'DIAGNOSTIC' as const,
    content: `Bronchite aiguë de l'adulte immunocompétent, d'allure virale prédominante.\nAbsence de signe de gravité respiratoire ou de foyer de condensation pulmonaire.\nTraitement symptomatique et consignes d'alerte.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-diag-gastro',
    title: 'Diagnostic : Gastro-entérite aiguë bénigne',
    category: 'DIAGNOSTIC' as const,
    content: `Syndrome gastro-entérique aigu sans signe de déshydratation extracellulaire.\nAbdomen souple sans défense.\nRéhydratation orale et pansement digestif prescrits.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-cr-cardio',
    title: 'Compte-rendu de consultation cardiologique',
    category: 'COMPTE_RENDU' as const,
    content: `MOTIF DE CONSULTATION :\nBilan et suivi cardiologique spécialisé.\n\nANTÉCÉDENTS ET TRAITEMENT ACTUEL :\n\nEXAMEN CLINIQUE :\n- TA : mmHg | FC : bpm\n- Auscultation : Bruits réguliers, absence de souffle organique.\n- Signes périphériques : Absence d'OMI, pouls bien perçus.\n\nÉLECTROCARDIOGRAMME DE REPOS (12 DÉRIVATIONS) :\nRythme sinusal régulier, conduction auriculo-ventriculaire et intra-ventriculaire normale, absence de trouble aigu de la repolarisation.\n\nCONCLUSION & CONDUITE À TENIR :\nÉtat cardio-vasculaire stable. Poursuite du traitement en cours et contrôle dans 6 mois.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
  {
    id: 'tpl-cr-echo',
    title: 'Compte-rendu d’échographie abdomino-pelvienne',
    category: 'COMPTE_RENDU' as const,
    content: `INDICATION :\nDouleurs abdominales vagues / Bilan systématique.\n\nRÉSULTATS :\n- FOIE : De taille et de contours réguliers, échostructure homogène sans anomalie focale ni signe de stéatose.\n- VOIES BILIAIRES & VÉSICULE : Vésicule biliaire alithiasique à paroi fine. Voies biliaires intrahépatiques et cholédoque non dilatés.\n- PANCRÉAS : Visualisé, morphologie normale.\n- RATE : De taille et échostructure normales, sans splénomégalie.\n- REINS : Bonne différenciation cortico-médullaire, absence de dilatation des cavités pyélocalicielles ni d'obstacle lithiasique visible.\n- VESSIE : Bien remplie, paroi fine et régulière sans masse endovésicale.\n- ESPACE PÉRITONÉAL : Absence d'épanchement liquidien péritonéal libre.\n\nCONCLUSION :\nExamen échographique abdomino-pelvien sans anomalie décelable ce jour.`,
    isDefault: true,
    createdAt: '2026-01-01T08:00:00Z',
  },
];

export const DEFAULT_LAB_CATALOGUE = [
  // Hématologie
  { id: 'lab-nfs', code: 'NFS', name: 'Numération Formule Sanguine (NFS / Hémogramme)', category: 'HEMATOLOGIE' as const, normalRange: 'Hb: 12-16 g/dL, GB: 4000-10000/µL, Plq: 150-400 G/L', fastingRequired: false },
  { id: 'lab-vs', code: 'VS', name: 'Vitesse de Sédimentation (VS)', category: 'HEMATOLOGIE' as const, normalRange: '< 20 mm à la 1ère heure', fastingRequired: false },
  { id: 'lab-tp-inr', code: 'TP-INR', name: 'Taux de Prothrombine & INR', category: 'HEMATOLOGIE' as const, normalRange: 'TP: 70-100%, INR: 0.8-1.2 (cible variable selon anticoagulant)', fastingRequired: false },
  { id: 'lab-tca', code: 'TCA', name: 'Temps de Céphaline Activé (TCA)', category: 'HEMATOLOGIE' as const, normalRange: 'Ratio 0.8 - 1.20', fastingRequired: false },
  { id: 'lab-gs-rh', code: 'GS-RH', name: 'Groupe Sanguin ABO + Facteur Rhésus', category: 'HEMATOLOGIE' as const, fastingRequired: false },
  { id: 'lab-fer', code: 'FER', name: 'Fer sérique & Ferritinémie', category: 'HEMATOLOGIE' as const, normalRange: 'Ferritine: 30 - 300 ng/mL', fastingRequired: true },

  // Biochimie
  { id: 'lab-glyc', code: 'GLYC', name: 'Glycémie à jeun', category: 'BIOCHIMIE' as const, normalRange: '0.70 - 1.10 g/L (3.9 - 6.1 mmol/L)', fastingRequired: true },
  { id: 'lab-hba1c', code: 'HBA1C', name: 'Hémoglobine Glyquée (HbA1c)', category: 'BIOCHIMIE' as const, normalRange: '< 6.0 % (Diabète cible < 7.0 %)', fastingRequired: false },
  { id: 'lab-uree', code: 'UREE', name: 'Urée sanguine', category: 'BIOCHIMIE' as const, normalRange: '0.15 - 0.45 g/L', fastingRequired: true },
  { id: 'lab-creat', code: 'CREAT', name: 'Créatininémie & DFG estimé', category: 'BIOCHIMIE' as const, normalRange: '6 - 12 mg/L | DFG > 90 mL/min', fastingRequired: true },
  { id: 'lab-acide-uri', code: 'AURIC', name: 'Acide urique (Uricémie)', category: 'BIOCHIMIE' as const, normalRange: '30 - 70 mg/L', fastingRequired: true },
  { id: 'lab-chol-tot', code: 'CHOL-T', name: 'Cholestérol Total', category: 'BIOCHIMIE' as const, normalRange: '< 2.00 g/L', fastingRequired: true },
  { id: 'lab-trigly', code: 'TG', name: 'Triglycérides', category: 'BIOCHIMIE' as const, normalRange: '< 1.50 g/L', fastingRequired: true },
  { id: 'lab-hdl-ldl', code: 'HDL-LDL', name: 'Cholestérol HDL & LDL calculé', category: 'BIOCHIMIE' as const, normalRange: 'HDL > 0.40 g/L, LDL < 1.30 g/L (selon RCV)', fastingRequired: true },
  { id: 'lab-transa', code: 'ASAT-ALAT', name: 'Transaminases hépatiques (ASAT / ALAT)', category: 'BIOCHIMIE' as const, normalRange: 'ASAT < 35 UI/L, ALAT < 45 UI/L', fastingRequired: false },
  { id: 'lab-ggt-pal', code: 'GGT-PAL', name: 'Gamma-GT & Phosphatases Alcalines (PAL)', category: 'BIOCHIMIE' as const, normalRange: 'GGT < 55 UI/L, PAL: 40 - 130 UI/L', fastingRequired: false },
  { id: 'lab-bili', code: 'BILI', name: 'Bilirubine Totale & Directe', category: 'BIOCHIMIE' as const, normalRange: 'Totale < 12 mg/L', fastingRequired: false },
  { id: 'lab-iono', code: 'IONO', name: 'Ionogramme sanguin (Sodium, Potassium, Chlore)', category: 'BIOCHIMIE' as const, normalRange: 'Na: 135-145, K: 3.5-5.0, Cl: 98-106 mEq/L', fastingRequired: false },
  { id: 'lab-calcium', code: 'CALC', name: 'Calcémie totale', category: 'BIOCHIMIE' as const, normalRange: '88 - 102 mg/L (2.2 - 2.6 mmol/L)', fastingRequired: false },

  // Immunologie & Sérologie
  { id: 'lab-crp', code: 'CRP', name: 'Protéine C-Réactive (CRP quantitative)', category: 'IMMUNOLOGIE' as const, normalRange: '< 6 mg/L', fastingRequired: false },
  { id: 'lab-aslo', code: 'ASLO', name: 'Taux des Antistreptolysines O (ASLO)', category: 'IMMUNOLOGIE' as const, normalRange: '< 200 UI/mL', fastingRequired: false },
  { id: 'lab-ag-hbs', code: 'AG-HBS', name: 'Sérologie Hépatite B (Ag HBs)', category: 'IMMUNOLOGIE' as const, normalRange: 'Négatif', fastingRequired: false },
  { id: 'lab-ac-vhc', code: 'AC-VHC', name: 'Sérologie Hépatite C (Ac anti-VHC)', category: 'IMMUNOLOGIE' as const, normalRange: 'Négatif', fastingRequired: false },
  { id: 'lab-vih', code: 'VIH', name: 'Sérologie VIH 1 & 2 (Dépistage combiné)', category: 'IMMUNOLOGIE' as const, normalRange: 'Négatif', fastingRequired: false },
  { id: 'lab-tpha-vdrl', code: 'TPHA', name: 'Sérologie Syphilis (TPHA / VDRL)', category: 'IMMUNOLOGIE' as const, normalRange: 'Négatif', fastingRequired: false },

  // Hormonologie
  { id: 'lab-tsh', code: 'TSH', name: 'TSH ultra-sensible (Thyroïde)', category: 'HORMONOLOGIE' as const, normalRange: '0.40 - 4.00 µUI/mL', fastingRequired: false },
  { id: 'lab-ft4', code: 'FT4', name: 'Thyroxine libre (FT4)', category: 'HORMONOLOGIE' as const, normalRange: '9.0 - 20.0 pmol/L', fastingRequired: false },
  { id: 'lab-vit-d', code: 'VIT-D', name: 'Vitamine D (25-OH-Cholécalciférol)', category: 'HORMONOLOGIE' as const, normalRange: '30 - 80 ng/mL', fastingRequired: false },
  { id: 'lab-psa', code: 'PSA', name: 'PSA total (Antigène spécifique prostatique)', category: 'HORMONOLOGIE' as const, normalRange: '< 4.0 ng/mL', fastingRequired: false },
  { id: 'lab-bhcg', code: 'B-HCG', name: 'Bêta-HCG plasmatique (Grossesse)', category: 'HORMONOLOGIE' as const, fastingRequired: false },

  // Microbiologie & Urines
  { id: 'lab-ecbu', code: 'ECBU', name: 'Examen Cytobactériologique des Urines (ECBU) + Antibiogramme', category: 'MICROBIOLOGIE' as const, fastingRequired: false },
  { id: 'lab-microalb', code: 'MALB', name: 'Microalbuminurie des 24h ou ratio Alb/Créat', category: 'MICROBIOLOGIE' as const, normalRange: '< 30 mg/24h', fastingRequired: false },
  { id: 'lab-copro', code: 'COPRO', name: 'Coproculture & Examen Parasitologique des Selles', category: 'MICROBIOLOGIE' as const, fastingRequired: false },
];

export const DEFAULT_LAB_PANELS = [
  {
    id: 'panel-routine',
    name: 'Bilan de Routine / Santé générale',
    description: 'NFS, Glycémie, Urée, Créatinine, Bilan lipidique, CRP',
    testIds: ['lab-nfs', 'lab-glyc', 'lab-uree', 'lab-creat', 'lab-chol-tot', 'lab-trigly', 'lab-hdl-ldl', 'lab-crp'],
    isDefault: true,
  },
  {
    id: 'panel-diabete',
    name: 'Bilan Diabète & Métabolique',
    description: 'Glycémie, HbA1c, Créatinine, Bilan lipidique, Microalbuminurie',
    testIds: ['lab-glyc', 'lab-hba1c', 'lab-creat', 'lab-chol-tot', 'lab-trigly', 'lab-hdl-ldl', 'lab-microalb'],
    isDefault: true,
  },
  {
    id: 'panel-cardio',
    name: 'Bilan Cardiovasculaire & Risque',
    description: 'NFS, Glycémie, Bilan lipidique complet, Urée, Créatinine, Ionogramme',
    testIds: ['lab-nfs', 'lab-glyc', 'lab-chol-tot', 'lab-trigly', 'lab-hdl-ldl', 'lab-uree', 'lab-creat', 'lab-iono'],
    isDefault: true,
  },
  {
    id: 'panel-hepatique',
    name: 'Bilan Hépatique complet',
    description: 'ASAT, ALAT, GGT, Phosphatases alcalines, Bilirubines',
    testIds: ['lab-transa', 'lab-ggt-pal', 'lab-bili'],
    isDefault: true,
  },
  {
    id: 'panel-renal',
    name: 'Bilan Rénal & Électrolytique',
    description: 'Urée, Créatinine, DFG, Ionogramme, Acide urique, ECBU',
    testIds: ['lab-uree', 'lab-creat', 'lab-iono', 'lab-acide-uri', 'lab-ecbu'],
    isDefault: true,
  },
  {
    id: 'panel-preop',
    name: 'Bilan Préopératoire standard',
    description: 'NFS, TP/INR, TCA, Groupe/Rhésus, Glycémie, Urée, Créatinine',
    testIds: ['lab-nfs', 'lab-tp-inr', 'lab-tca', 'lab-gs-rh', 'lab-glyc', 'lab-uree', 'lab-creat'],
    isDefault: true,
  },
  {
    id: 'panel-thyroide',
    name: 'Bilan Thyroïdien',
    description: 'TSH us, FT4',
    testIds: ['lab-tsh', 'lab-ft4'],
    isDefault: true,
  },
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
  patientMedicalHistories: [],
  patientVitalEntries: [],
  clinicalTemplates: DEFAULT_CLINICAL_TEMPLATES,
  medicalAttachments: [],
  labCatalogues: DEFAULT_LAB_CATALOGUE,
  labPanels: DEFAULT_LAB_PANELS,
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
    callChimeStyle: 'hospital_pa',
    callVoiceAnnouncement: true,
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
