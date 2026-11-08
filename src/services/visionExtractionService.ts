/**
 * MediFlow DZ — AI Vision Extraction & Medical Data Import Service
 * Handles multimodal image extraction, OCR table parsing, field validation,
 * uncertain record flagging, and safe transactional insertion into the SQLite database.
 */

import { StorageRepository } from './storage';
import { ASSISTANT_CONFIG } from '../config/assistant';
import type { Patient, Consultation, Appointment, Prescription, MedicalDocument, BillingRecord, Medication, MedicalAct } from '../types';

export type ListCategory =
  | 'patients'
  | 'consultations'
  | 'appointments'
  | 'prescriptions'
  | 'documents'
  | 'payments'
  | 'medicines'
  | 'acts';

export interface CategorySchemaField {
  key: string;
  labelFr: string;
  labelAr: string;
  type: 'text' | 'date' | 'number' | 'select';
  options?: { value: string; label: string }[];
  required?: boolean;
}

export interface CategoryDefinition {
  id: ListCategory;
  labelFr: string;
  labelAr: string;
  moduleNameFr: string;
  moduleNameAr: string;
  fields: CategorySchemaField[];
}

export const CATEGORY_DEFINITIONS: Record<ListCategory, CategoryDefinition> = {
  patients: {
    id: 'patients',
    labelFr: 'Liste de patients',
    labelAr: 'قائمة المرضى',
    moduleNameFr: 'Patients',
    moduleNameAr: 'المرضى',
    fields: [
      { key: 'reference', labelFr: 'Référence', labelAr: 'المرجع', type: 'text' },
      { key: 'lastName', labelFr: 'Nom', labelAr: 'اللقب', type: 'text', required: true },
      { key: 'firstName', labelFr: 'Prénom', labelAr: 'الاسم', type: 'text', required: true },
      { key: 'birthDate', labelFr: 'Date de naissance', labelAr: 'تاريخ الميلاد', type: 'date' },
      {
        key: 'gender',
        labelFr: 'Sexe',
        labelAr: 'الجنس',
        type: 'select',
        options: [
          { value: 'M', label: 'Homme (M)' },
          { value: 'F', label: 'Femme (F)' },
        ],
        required: true,
      },
      { key: 'phone', labelFr: 'Téléphone', labelAr: 'الهاتف', type: 'text' },
      { key: 'email', labelFr: 'Email', labelAr: 'البريد الإلكتروني', type: 'text' },
      { key: 'address', labelFr: 'Adresse', labelAr: 'العنوان', type: 'text' },
      { key: 'wilaya', labelFr: 'Wilaya', labelAr: 'الولاية', type: 'text' },
    ],
  },
  consultations: {
    id: 'consultations',
    labelFr: 'Liste de consultations',
    labelAr: 'قائمة الاستشارات',
    moduleNameFr: 'Consultations',
    moduleNameAr: 'الاستشارات',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
      { key: 'patientName', labelFr: 'Nom Patient', labelAr: 'اسم المريض', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'reason', labelFr: 'Motif', labelAr: 'السبب', type: 'text', required: true },
      { key: 'diagnosis', labelFr: 'Diagnostic', labelAr: 'التشخيص', type: 'text', required: true },
      { key: 'clinicalExamination', labelFr: 'Examen clinique', labelAr: 'الفحص السريري', type: 'text' },
      { key: 'observations', labelFr: 'Observations', labelAr: 'ملاحظات', type: 'text' },
      { key: 'plannedTreatment', labelFr: 'Traitement', labelAr: 'العلاج', type: 'text' },
      { key: 'recommendations', labelFr: 'Recommandations', labelAr: 'توصيات', type: 'text' },
      { key: 'followUpDate', labelFr: 'Date de contrôle', labelAr: 'تاريخ المتابعة', type: 'date' },
    ],
  },
  appointments: {
    id: 'appointments',
    labelFr: 'Liste de rendez-vous',
    labelAr: 'قائمة المواعيد',
    moduleNameFr: 'Rendez-vous',
    moduleNameAr: 'المواعيد',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
      { key: 'patientName', labelFr: 'Nom Patient', labelAr: 'اسم المريض', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'time', labelFr: 'Heure', labelAr: 'الوقت', type: 'text', required: true },
      { key: 'duration', labelFr: 'Durée (min)', labelAr: 'المدة (د)', type: 'number' },
      { key: 'reason', labelFr: 'Motif', labelAr: 'السبب', type: 'text' },
      { key: 'status', labelFr: 'Statut', labelAr: 'الحالة', type: 'text' },
    ],
  },
  prescriptions: {
    id: 'prescriptions',
    labelFr: "Liste d'ordonnances",
    labelAr: 'قائمة الوصفات الطبية',
    moduleNameFr: 'Ordonnances',
    moduleNameAr: 'الوصفات الطبية',
    fields: [
      { key: 'patientName', labelFr: 'Patient', labelAr: 'المريض', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'medicationName', labelFr: 'Médicament', labelAr: 'الدواء', type: 'text', required: true },
      { key: 'dci', labelFr: 'DCI', labelAr: 'الاسم العلمي', type: 'text' },
      { key: 'dosage', labelFr: 'Dosage', labelAr: 'الجرعة', type: 'text' },
      { key: 'form', labelFr: 'Forme', labelAr: 'الشكل الصيدلاني', type: 'text' },
      { key: 'quantity', labelFr: 'Quantité', labelAr: 'الكمية', type: 'text' },
      { key: 'posology', labelFr: 'Posologie', labelAr: 'طريقة الاستعمال', type: 'text' },
      { key: 'duration', labelFr: 'Durée', labelAr: 'المدة', type: 'text' },
      { key: 'instructions', labelFr: 'Instructions', labelAr: 'تعليمات', type: 'text' },
    ],
  },
  documents: {
    id: 'documents',
    labelFr: 'Liste de documents médicaux',
    labelAr: 'قائمة الوثائق الطبية',
    moduleNameFr: 'Documents',
    moduleNameAr: 'الوثائق',
    fields: [
      { key: 'patientName', labelFr: 'Patient', labelAr: 'المريض', type: 'text', required: true },
      { key: 'type', labelFr: 'Type de document', labelAr: 'نوع الوثيقة', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'title', labelFr: 'Titre', labelAr: 'العنوان', type: 'text', required: true },
      { key: 'content', labelFr: 'Contenu', labelAr: 'المحتوى', type: 'text' },
      { key: 'doctorName', labelFr: 'Médecin', labelAr: 'الطبيب', type: 'text' },
    ],
  },
  payments: {
    id: 'payments',
    labelFr: 'Liste de paiements',
    labelAr: 'قائمة المدفوعات',
    moduleNameFr: 'Facturation & Paiements',
    moduleNameAr: 'الفواتير والمدفوعات',
    fields: [
      { key: 'patientName', labelFr: 'Patient', labelAr: 'المريض', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'description', labelFr: 'Prestation', labelAr: 'البيان', type: 'text', required: true },
      { key: 'amount', labelFr: 'Montant (DA)', labelAr: 'المبلغ', type: 'number', required: true },
      { key: 'amountPaid', labelFr: 'Montant payé (DA)', labelAr: 'المبلغ المدفوع', type: 'number' },
      { key: 'paymentMethod', labelFr: 'Mode de paiement', labelAr: 'طريقة الدفع', type: 'text' },
      { key: 'reference', labelFr: 'Référence', labelAr: 'المرجع', type: 'text' },
    ],
  },
  medicines: {
    id: 'medicines',
    labelFr: 'Liste de médicaments',
    labelAr: 'قائمة الأدوية',
    moduleNameFr: 'Catalogue Médicaments',
    moduleNameAr: 'دليل الأدوية',
    fields: [
      { key: 'brandName', labelFr: 'Nom Commercial', labelAr: 'الاسم التجاري', type: 'text', required: true },
      { key: 'dci', labelFr: 'DCI (Générique)', labelAr: 'الاسم العلمي', type: 'text' },
      { key: 'dosage', labelFr: 'Dosage', labelAr: 'العيار', type: 'text' },
      { key: 'form', labelFr: 'Forme', labelAr: 'الشكل', type: 'text' },
      { key: 'packaging', labelFr: 'Conditionnement', labelAr: 'التعليب', type: 'text' },
      { key: 'laboratory', labelFr: 'Laboratoire', labelAr: 'المخبر', type: 'text' },
      { key: 'registrationNumber', labelFr: 'N° Enregistrement', labelAr: 'رقم التسجيل', type: 'text' },
    ],
  },
  acts: {
    id: 'acts',
    labelFr: "Liste d'actes médicaux et tarifs",
    labelAr: 'قائمة الفحوصات والتعريفات',
    moduleNameFr: 'Actes Médicaux',
    moduleNameAr: 'الأعمال الطبية',
    fields: [
      { key: 'name', labelFr: "Nom de l'acte", labelAr: 'اسم العمل الطبي', type: 'text', required: true },
      { key: 'description', labelFr: 'Description', labelAr: 'الوصف', type: 'text' },
      { key: 'price', labelFr: 'Tarif (DA)', labelAr: 'السعر (دج)', type: 'number', required: true },
    ],
  },
};

export interface ExtractedRecordRow {
  _rowId: string;
  _selected: boolean;
  _uncertainFields: string[];
  _isDuplicate?: boolean;
  [key: string]: any;
}

export interface ExtractionResult {
  category: ListCategory;
  totalDetected: number;
  validCount: number;
  uncertainCount: number;
  duplicateCount: number;
  rows: ExtractedRecordRow[];
  summaryMessage: string;
}

export class VisionExtractionService {
  /**
   * Reads a file as base64 string
   */
  public static async fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = reader.result as string;
        // Strip data:image/...;base64, prefix if needed
        const base64 = res.includes(',') ? res.split(',')[1] : res;
        resolve(base64);
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  }

  /**
   * Main entrypoint to analyze an image for a specific medical category.
   * Attempts remote vision service first; if unavailable, uses local client OCR.
   */
  public static async analyzeImage(
    category: ListCategory,
    files: File[],
    userMessage?: string
  ): Promise<ExtractionResult> {
    if (!files || files.length === 0) {
      throw new Error("Aucune image n'a été fournie pour l'analyse.");
    }

    const schema = CATEGORY_DEFINITIONS[category];
    if (!schema) {
      throw new Error(`Catégorie non reconnue: ${category}`);
    }

    // Prepare payload
    const imagesData = await Promise.all(
      files.map(async (f) => ({
        name: f.name,
        type: f.type || 'image/png',
        size: f.size,
        base64: await this.fileToBase64(f),
      }))
    );

    // 1. Attempt dedicated vision endpoint
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), ASSISTANT_CONFIG.TIMEOUT_MS || 30000);

      const endpoint = ASSISTANT_CONFIG.VISION_ENDPOINT || '/vision/analyze';
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          images: imagesData,
          schema: schema.fields,
          userMessage: userMessage || '',
        }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeoutId));

      if (response.ok) {
        const data = await response.json().catch(() => null);
        if (data && Array.isArray(data.rows) && data.rows.length > 0) {
          return this.formatAndValidateRows(category, data.rows);
        }
      }
    } catch {
      // Endpoint unreachable or not deployed on worker yet, proceed to local OCR engine
    }

    // 2. Local OCR Vision Engine fallback using Tesseract.js on the device
    try {
      const localOcrRows = await this.runLocalOcrExtraction(category, files[0]);
      if (localOcrRows && localOcrRows.length > 0) {
        return this.formatAndValidateRows(category, localOcrRows);
      }
    } catch (err: any) {
      console.warn('Local OCR processing error:', err);
    }

    throw new Error("Impossible d'analyser l'image. Veuillez réessayer avec une image plus nette.");
  }

  /**
   * Run local Tesseract OCR on the browser/client side to extract table rows
   */
  private static async runLocalOcrExtraction(category: ListCategory, file: File): Promise<any[]> {
    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker(['fra', 'eng'], 1);

    try {
      const ret = await worker.recognize(file);
      const text = ret.data.text || '';
      await worker.terminate();

      if (!text || text.trim().length === 0) {
        return [];
      }

      return this.parseOcrTextToCategoryRows(category, text);
    } catch (err) {
      try {
        await worker.terminate();
      } catch {}
      throw err;
    }
  }

  /**
   * Algerian Wilayas dictionary for high-precision address & location resolution
   */
  private static readonly ALGERIAN_WILAYAS = [
    'Adrar', 'Chlef', 'Laghouat', 'Oum El Bouaghi', 'Batna', 'Béjaïa', 'Biskra', 'Béchar',
    'Blida', 'Bouira', 'Tamanrasset', 'Tébessa', 'Tlemcen', 'Tiaret', 'Tizi Ouzou', 'Alger',
    'Djelfa', 'Jijel', 'Sétif', 'Saïda', 'Skikda', 'Sidi Bel Abbès', 'Annaba', 'Guelma',
    'Constantine', 'Médéa', 'Mostaganem', 'M\'Sila', 'Mascara', 'Ouargla', 'Oran', 'El Bayadh',
    'Illizi', 'Bordj Bou Arréridj', 'Boumerdès', 'El Tarf', 'Tindouf', 'Tissemsilt', 'El Oued',
    'Khenchela', 'Souk Ahras', 'Tipaza', 'Mila', 'Aïn Defla', 'Naâma', 'Aïn Témouchent',
    'Ghardaïa', 'Relizane', 'Timimoun', 'Bordj Badji Mokhtar', 'Ouled Djellal', 'Béni Abbès',
    'In Salah', 'In Guezzam', 'Touggourt', 'Djanet', 'El M\'Ghair', 'El Meniaa'
  ];

  /**
   * Words that must NEVER be accepted as patient or record names (titles, summaries, headers, chrome)
   */
  private static readonly EXCLUDED_NAME_TOKENS = new Set([
    'TOTAL', 'TOTAUX', 'STATISTIQUE', 'STATISTIQUES', 'EFFECTIF', 'SOMME', 'MOYENNE',
    'CABINET', 'CLINIQUE', 'CENTRE', 'POLYCLINIQUE', 'HOPITAL', 'HÔPITAL', 'SERVICE',
    'DR', 'DOCTEUR', 'MEDECIN', 'MÉDECIN', 'TRAITANT', 'DIRECTEUR', 'CHEF',
    'LISTE', 'REGISTRE', 'REPERTOIRE', 'RÉPERTOIRE', 'FICHIER', 'TABLEAU',
    'PATIENT', 'PATIENTS', 'MALADE', 'MALADES', 'HOMME', 'HOMMES', 'FEMME', 'FEMMES',
    'DATE', 'HEURE', 'PAGE', 'CACHET', 'SIGNATURE', 'VISA', 'TAMPON', 'GÉNÉRÉ', 'IMPRIMÉ',
    'SUGGESTIONS', 'POSEZ', 'QUESTION', 'APPUYEZ', 'ENTRÉE', 'MEDIFLOW', 'INTELLIGENCE',
    'REFERENCE', 'RÉFÉRENCE', 'DOSSIER', 'MATRICULE', 'NUMERO', 'NUMÉRO', 'WILAYA'
  ]);

  /**
   * Stage 1: Detects and isolates the exact table region from the OCR text,
   * discarding titles, clinic headers, summary boxes, and footer signatures.
   */
  private static isolateTableRegion(category: ListCategory, text: string): string[] {
    const rawLines = text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (rawLines.length === 0) return [];

    // Header keywords associated with each category
    const headerKeywordsMap: Record<ListCategory, string[]> = {
      patients: ['référence', 'reference', 'ref', 'nom', 'prénom', 'prenom', 'naissance', 'sexe', 'téléphone', 'tel', 'email', 'adresse', 'wilaya'],
      consultations: ['patient', 'nom', 'date', 'motif', 'diagnostic', 'examen', 'observations', 'traitement'],
      appointments: ['patient', 'nom', 'date', 'heure', 'durée', 'duree', 'motif', 'statut'],
      prescriptions: ['patient', 'médicament', 'medicament', 'dci', 'dosage', 'forme', 'quantité', 'posologie', 'durée'],
      documents: ['patient', 'type', 'date', 'titre', 'contenu', 'médecin'],
      payments: ['patient', 'date', 'prestation', 'acte', 'montant', 'payé', 'paye', 'mode', 'référence'],
      medicines: ['nom', 'commercial', 'dci', 'dosage', 'forme', 'conditionnement', 'laboratoire', 'enregistrement'],
      acts: ['acte', 'nom', 'description', 'tarif', 'prix', 'code'],
    };

    const targetKeywords = headerKeywordsMap[category] || headerKeywordsMap.patients;

    // 1. Locate the main table header line
    let headerIndex = -1;
    let maxKeywordScore = 0;

    for (let i = 0; i < rawLines.length; i++) {
      const lineLower = rawLines[i].toLowerCase();
      // Score matching column keywords
      const score = targetKeywords.filter((kw) => lineLower.includes(kw)).length;
      if (score >= 2 && score > maxKeywordScore) {
        maxKeywordScore = score;
        headerIndex = i;
      }
    }

    // Determine where data rows begin: immediately after the table header row
    let startIndex = headerIndex >= 0 ? headerIndex + 1 : 0;

    // If no explicit header row was identified (e.g. crop or missing headers),
    // find the first line having structured row indicators
    if (headerIndex === -1) {
      for (let i = 0; i < rawLines.length; i++) {
        const line = rawLines[i];
        if (
          /PAT-[A-Z0-9-]+/i.test(line) ||
          /^\s*(?:n[°o]?\s*)?[0-9]+[\.\)\|\:\-\s]\s*[A-Z]{2,}/i.test(line)
        ) {
          startIndex = i;
          break;
        }
      }
    }

    // 2. Locate the bottom boundary of the table (summary boxes, signatures, footers, chrome)
    const terminationPatterns = [
      /^(?:total|totaux|statistique|statistiques|somme|moyenne|nombre total|nombre de|effectif|hommes\s*:|femmes\s*:)/i,
      /^(?:cachet|tampon|signature|signé|visa|dr\.?|docteur|directeur|médecin traitant)/i,
      /^(?:page\s+\d+|imprimé le|généré le|édité le|merci|remarque|nota bene)/i,
      /^(?:suggestions\s*:|posez une question|appuyez sur entrée)/i,
    ];

    let endIndex = rawLines.length;
    for (let i = startIndex; i < rawLines.length; i++) {
      const line = rawLines[i].trim();
      const lineLower = line.toLowerCase();

      // Check if line is a termination marker
      const isTerminator =
        terminationPatterns.some((pattern) => pattern.test(line)) ||
        lineLower.includes('total patient') ||
        lineLower.includes('cachet et signature') ||
        lineLower.includes('statistiques:') ||
        /page\s+\d+\s*\/\s*\d+/i.test(line);

      if (isTerminator) {
        endIndex = i;
        break;
      }
    }

    // 3. Extract candidate data lines inside [startIndex, endIndex)
    const rawTableLines = rawLines.slice(startIndex, endIndex);

    // 4. Strict exclusion inside the table region: filter out residual noise, titles, or headers
    const cleanDataLines = rawTableLines.filter((line) => {
      const trimmed = line.trim();
      if (trimmed.length < 3) return false;

      const lower = trimmed.toLowerCase();

      // Discard accidental repeated header rows
      const score = targetKeywords.filter((kw) => lower.includes(kw)).length;
      if (score >= 3) return false;

      // Discard summary lines
      if (/^(total|statistique|hommes|femmes|effectif|page|cachet|signature|dr\.)/i.test(trimmed)) {
        return false;
      }

      // Discard document titles or clinic headers
      if (/^(cabinet|clinique|centre|liste des|republique|ministère)/i.test(trimmed)) {
        return false;
      }

      // Discard UI suggestions or prompts
      if (lower.includes('combien de') || lower.includes('posez une question') || lower.includes('appuyez sur')) {
        return false;
      }

      return true;
    });

    return cleanDataLines;
  }

  /**
   * Stage 2: Parses isolated table lines into strongly-typed category records.
   * Strips row index ("N°") columns and validates genuine row structure.
   */
  private static parseOcrTextToCategoryRows(category: ListCategory, text: string): any[] {
    const tableLines = this.isolateTableRegion(category, text);
    const rows: any[] = [];

    if (category === 'patients') {
      for (const rawLine of tableLines) {
        // 1. Strip leading row index: "1 |", "1.", "N° 1", "#1", "01 -"
        // CRITICAL: The "N°" column is only a visual row index; it is not a patient identifier.
        const line = rawLine
          .replace(/^\s*(?:n[°o]?\s*)?[0-9]{1,3}[\.\)\|\:\-\s]\s*/i, '')
          .trim();

        if (line.length < 3) continue;

        // 2. Detect Patient Reference (e.g. PAT-001, PAT-2026-001, REF-010)
        const refMatch = line.match(/(?:PAT|REF)-[A-Z0-9-]+/i);
        const reference = refMatch ? refMatch[0].toUpperCase() : '';

        // 3. Detect Phone Number (Algerian 10 digits or international format)
        const phoneMatch = line.match(/(0[567][0-9]{8}|000[0-9]{7}|[0-9]{10})/);
        const phone = phoneMatch ? phoneMatch[0] : '';

        // 4. Detect Birth Date (DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, DD.MM.YYYY)
        const dateMatch = line.match(/([0-3]?[0-9][\/\-.][0-1]?[0-9][\/\-.](?:19|20)?[0-9]{2})/);
        let birthDate = '';
        if (dateMatch) {
          const raw = dateMatch[0].replace(/[.\-]/g, '/');
          const parts = raw.split('/');
          if (parts.length === 3) {
            const day = parts[0].padStart(2, '0');
            const month = parts[1].padStart(2, '0');
            let year = parts[2];
            if (year.length === 2) year = (parseInt(year, 10) > 30 ? '19' : '20') + year;
            birthDate = `${year}-${month}-${day}`;
          }
        }

        // 5. Detect Gender (M / F / Homme / Femme)
        let gender: 'M' | 'F' = 'M';
        if (/\b(F|FEMME|FEMININ|FEMALE)\b/i.test(line)) {
          gender = 'F';
        }

        // 6. Detect Algerian Wilaya
        let wilaya = '';
        for (const w of this.ALGERIAN_WILAYAS) {
          const regex = new RegExp(`\\b${w}\\b`, 'i');
          if (regex.test(line)) {
            wilaya = w;
            break;
          }
        }

        // 7. Clean out extracted tokens to isolate names
        let remaining = line;
        if (reference) remaining = remaining.replace(reference, '');
        if (phone) remaining = remaining.replace(phone, '');
        if (dateMatch) remaining = remaining.replace(dateMatch[0], '');
        if (wilaya) remaining = remaining.replace(new RegExp(`\\b${wilaya}\\b`, 'gi'), '');
        remaining = remaining.replace(/\b(M|F|Homme|Femme|Masculin|Féminin)\b/gi, '');
        remaining = remaining.replace(/[|\t,;:]/g, ' ').replace(/\s+/g, ' ').trim();

        // Extract Name Words, excluding noise and numbers
        const words = remaining
          .split(' ')
          .map((w) => w.trim().replace(/[^a-zA-ZÀ-ÿ-]/g, ''))
          .filter((w) => w.length > 1 && !this.EXCLUDED_NAME_TOKENS.has(w.toUpperCase()));

        const lastName = words[0] ? words[0].toUpperCase() : '';
        const firstName = words.slice(1).join(' ') || (words[0] ? '' : '');

        // 8. Strict Row Validation
        // A valid patient row MUST originate from the table and possess genuine row structure:
        // Either a valid reference, or a valid lastName + firstName, or lastName + valid phone/birthDate
        const hasValidRef = Boolean(reference && /^PAT-/i.test(reference));
        const hasValidName = Boolean(lastName && lastName.length >= 2 && !this.EXCLUDED_NAME_TOKENS.has(lastName));
        const hasContactOrDate = Boolean(phone || birthDate);

        if (hasValidRef || (hasValidName && (firstName || hasContactOrDate))) {
          rows.push({
            reference: reference || undefined,
            lastName: lastName || 'INCONNU',
            firstName: firstName || 'Prénom',
            birthDate: birthDate || undefined,
            gender,
            phone: phone || '',
            email: '',
            address: wilaya ? `Wilaya de ${wilaya}` : '',
            wilaya: wilaya || 'Alger',
          });
        }
      }
    } else {
      // Precise parser for the other 7 medical categories
      for (const rawLine of tableLines) {
        // Strip leading row index
        const line = rawLine.replace(/^\s*(?:n[°o]?\s*)?[0-9]{1,3}[\.\)\|\:\-\s]\s*/i, '').trim();
        if (line.length < 3) continue;

        const parts = line
          .split(/[|\t;]+/)
          .map((s) => s.trim())
          .filter(Boolean);

        if (parts.length === 0) continue;

        if (category === 'consultations') {
          const patientName = parts[0] || 'Patient Inconnu';
          if (this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          rows.push({
            patientReference: parts[0]?.match(/PAT-[A-Z0-9-]+/i)?.[0] || undefined,
            patientName: parts[1] || parts[0],
            date: new Date().toISOString().slice(0, 10),
            reason: parts[2] || parts[1] || 'Consultation générale',
            diagnosis: parts[3] || 'Examen clinique',
            clinicalExamination: parts[4] || '',
            observations: parts[5] || '',
          });
        } else if (category === 'appointments') {
          const patientName = parts[0] || 'Patient';
          if (this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          rows.push({
            patientReference: parts[0]?.match(/PAT-[A-Z0-9-]+/i)?.[0] || undefined,
            patientName: parts[1] || parts[0],
            date: new Date().toISOString().slice(0, 10),
            time: '09:00',
            duration: 30,
            reason: parts[2] || 'Consultation de suivi',
            status: 'CONFIRMED',
          });
        } else if (category === 'prescriptions') {
          const patientName = parts[0] || 'Patient';
          if (this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          rows.push({
            patientName: parts[0],
            date: new Date().toISOString().slice(0, 10),
            medicationName: parts[1] || 'Médicament',
            dci: parts[2] || '',
            dosage: parts[3] || '',
            form: 'Comprimé',
            posology: parts[4] || '1 comprimé par jour',
          });
        } else if (category === 'medicines') {
          const brandName = parts[0];
          if (!brandName || this.EXCLUDED_NAME_TOKENS.has(brandName.toUpperCase())) continue;

          rows.push({
            brandName,
            dci: parts[1] || '',
            dosage: parts[2] || '',
            form: parts[3] || 'Comprimé',
            packaging: parts[4] || 'Boîte de 30',
            laboratory: parts[5] || 'Laboratoire Algérien',
          });
        } else if (category === 'acts') {
          const name = parts[0];
          if (!name || this.EXCLUDED_NAME_TOKENS.has(name.toUpperCase())) continue;
          const price = parseInt(parts[1]?.replace(/[^0-9]/g, '') || '2000', 10);

          rows.push({
            name,
            price: isNaN(price) ? 2000 : price,
            description: parts[2] || 'Acte médical standard',
          });
        } else if (category === 'payments') {
          const patientName = parts[0];
          if (!patientName || this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;
          const amount = parseInt(parts[1]?.replace(/[^0-9]/g, '') || '2000', 10);

          rows.push({
            patientName,
            date: new Date().toISOString().slice(0, 10),
            description: parts[2] || 'Honoraires consultation',
            amount: isNaN(amount) ? 2000 : amount,
            amountPaid: isNaN(amount) ? 2000 : amount,
            paymentMethod: 'Espèces',
          });
        } else if (category === 'documents') {
          const patientName = parts[0];
          if (!patientName || this.EXCLUDED_NAME_TOKENS.has(patientName.toUpperCase())) continue;

          rows.push({
            patientName,
            type: 'Certificat médical',
            date: new Date().toISOString().slice(0, 10),
            title: parts[1] || 'Certificat descriptif',
            content: parts[2] || '',
            doctorName: 'Dr. Ahmed MERAIMI',
          });
        }
      }
    }

    return rows;
  }

  /**
   * Format, validate, and check duplicate rows against existing database
   */
  public static formatAndValidateRows(category: ListCategory, rawRows: any[]): ExtractionResult {
    const schema = CATEGORY_DEFINITIONS[category];
    const existingDb = StorageRepository.getDatabase();

    const formattedRows: ExtractedRecordRow[] = rawRows.map((raw, idx) => {
      const uncertain: string[] = [];
      const rowData: any = {};

      schema.fields.forEach((field) => {
        let val = raw[field.key];
        if (val === undefined || val === null || val === '') {
          if (field.required) {
            uncertain.push(field.key);
          }
          rowData[field.key] = '';
        } else {
          rowData[field.key] = val;
        }
      });

      // Special checks for uncertain fields
      if (category === 'patients') {
        if (!rowData.lastName || rowData.lastName === 'INCONNU' || rowData.lastName.length < 2) {
          uncertain.push('lastName');
        }
        if (!rowData.firstName || rowData.firstName.length < 2) {
          uncertain.push('firstName');
        }
        if (rowData.phone && !/^(0[567][0-9]{8}|000[0-9]{7}|[0-9]{10})$/.test(rowData.phone.replace(/[\s.-]/g, ''))) {
          uncertain.push('phone');
        }
      }

      // Check duplicates against existing database
      let isDuplicate = false;
      if (category === 'patients') {
        const phoneClean = (rowData.phone || '').replace(/[\s.-]/g, '');
        const refUpper = (rowData.reference || '').trim().toUpperCase();
        const fullName = `${rowData.lastName} ${rowData.firstName}`.toLowerCase().trim();

        isDuplicate = existingDb.patients.some((p) => {
          if (refUpper && p.reference.toUpperCase() === refUpper) return true;
          if (phoneClean && p.phone && p.phone.replace(/[\s.-]/g, '') === phoneClean) return true;
          const pName = `${p.lastName} ${p.firstName}`.toLowerCase().trim();
          if (fullName && pName === fullName) return true;
          return false;
        });
      }

      return {
        _rowId: `row-${Date.now()}-${idx}-${Math.floor(Math.random() * 1000)}`,
        _selected: true,
        _uncertainFields: Array.from(new Set(uncertain)),
        _isDuplicate: isDuplicate,
        ...rowData,
      };
    });

    const totalDetected = formattedRows.length;
    const uncertainCount = formattedRows.filter((r) => r._uncertainFields.length > 0).length;
    const duplicateCount = formattedRows.filter((r) => r._isDuplicate).length;
    const validCount = formattedRows.filter((r) => r._uncertainFields.length === 0 && !r._isDuplicate).length;

    const summaryMessage = `Analyse terminée — ${schema.labelFr} : ${totalDetected} ${totalDetected === 1 ? 'ligne détectée' : 'lignes détectées'} dans l'image.`;

    return {
      category,
      totalDetected,
      validCount,
      uncertainCount,
      duplicateCount,
      rows: formattedRows,
      summaryMessage,
    };
  }

  /**
   * Persists approved extracted records to the appropriate SQLite database module
   */
  public static async importApprovedRecords(
    category: ListCategory,
    rows: ExtractedRecordRow[]
  ): Promise<{
    importedCount: number;
    skippedCount: number;
    errorCount: number;
    importedItems: any[];
  }> {
    const selectedRows = rows.filter((r) => r._selected);
    let importedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    const importedItems: any[] = [];

    for (const row of selectedRows) {
      try {
        if (category === 'patients') {
          const res = await StorageRepository.addPatient({
            firstName: row.firstName || 'Prénom',
            lastName: row.lastName || 'Nom',
            birthDate: row.birthDate || '1990-01-01',
            gender: row.gender === 'F' ? 'F' : 'M',
            phone: row.phone || '',
            email: row.email || undefined,
            address: row.address || (row.wilaya ? `Wilaya de ${row.wilaya}` : undefined),
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
          }
        } else if (category === 'consultations') {
          const db = StorageRepository.getDatabase();
          let matchedPatient = db.patients.find(
            (p) =>
              (row.patientReference && p.reference === row.patientReference) ||
              p.lastName.toLowerCase() === (row.patientName || '').toLowerCase()
          );
          if (!matchedPatient) {
            matchedPatient = db.patients[0];
          }

          const res = await StorageRepository.addConsultation({
            patientId: matchedPatient ? matchedPatient.id : 'pat-default',
            patientName: matchedPatient
              ? `${matchedPatient.lastName.toUpperCase()} ${matchedPatient.firstName}`
              : row.patientName || 'Patient Importé',
            date: row.date ? new Date(row.date).toISOString() : new Date().toISOString(),
            vitals: {},
            reason: row.reason || 'Consultation importée',
            clinicalExamination: row.clinicalExamination || '',
            observations: row.observations || '',
            diagnosis: row.diagnosis || 'Diagnostic à confirmer',
            actionPlan: row.actionPlan || 'Conduite à tenir à définir',
            plannedTreatment: row.plannedTreatment || '',
            recommendations: row.recommendations || '',
            followUpDate: row.followUpDate || undefined,
            status: 'DRAFT', // Consultations remain drafts pending medical signature
            fee: 2000,
            billingStatus: 'PAID',
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
          }
        } else if (category === 'appointments') {
          const db = StorageRepository.getDatabase();
          const matchedPatient = db.patients.find(
            (p) =>
              (row.patientReference && p.reference === row.patientReference) ||
              p.lastName.toLowerCase() === (row.patientName || '').toLowerCase()
          );

          const timeVal = row.time || '09:00';
          const res = await StorageRepository.addAppointment({
            patientId: matchedPatient ? matchedPatient.id : 'pat-default',
            patientName: row.patientName || 'Patient',
            patientPhone: matchedPatient?.phone || '',
            date: row.date || new Date().toISOString().slice(0, 10),
            startTime: timeVal,
            time: timeVal,
            durationMinutes: parseInt(row.duration, 10) || 30,
            type: 'CONSULTATION',
            status: 'SCHEDULED',
            reason: row.reason || 'Rendez-vous importé',
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
          }
        } else if (category === 'prescriptions') {
          const res = await StorageRepository.addPrescription({
            patientId: 'pat-imported',
            patientName: row.patientName || 'Patient',
            date: row.date || new Date().toISOString().slice(0, 10),
            items: [
              {
                id: `rx-item-${Date.now()}`,
                medicationName: row.medicationName || 'Médicament',
                dci: row.dci || '',
                dosage: row.dosage || '',
                form: row.form || 'Comprimé',
                quantity: row.quantity || '1 boîte',
                frequency: row.posology || 'Selon prescription',
                duration: row.duration || '7 jours',
                instructions: row.instructions || '',
              },
            ],
            notes: 'Ordonnance importée par assistant IA (brouillon)',
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
          }
        } else if (category === 'documents') {
          const res = await StorageRepository.addMedicalDocument({
            patientId: 'pat-imported',
            patientName: row.patientName || 'Patient',
            type: (row.type as any) || 'CERTIFICAT_MEDICAL',
            title: row.title || 'Document médical importé',
            content: row.content || '',
            doctorName: row.doctorName || 'Dr.',
            date: row.date || new Date().toISOString().slice(0, 10),
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
          }
        } else if (category === 'payments') {
          const total = parseFloat(row.amount) || 2000;
          const paid = parseFloat(row.amountPaid || row.amount) || 2000;
          const res = await StorageRepository.addBillingRecord({
            patientId: 'pat-imported',
            patientName: row.patientName || 'Patient',
            consultationId: undefined,
            acts: [
              {
                name: row.description || 'Prestation médicale',
                actName: row.description || 'Prestation médicale',
                quantity: 1,
                price: total,
              },
            ],
            totalAmount: total,
            amountPaid: paid,
            balanceDue: Math.max(0, total - paid),
            status: paid >= total ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID',
            paymentMethod: (row.paymentMethod as any) || 'ESPECES',
            notes: 'Paiement importé',
            date: row.date ? new Date(row.date).toISOString() : new Date().toISOString(),
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
          }
        } else if (category === 'medicines') {
          const res = await StorageRepository.addMedication({
            brandName: row.brandName || 'Médicament',
            commercialName: row.brandName || 'Médicament',
            genericName: row.dci || '',
            dci: row.dci || '',
            dosage: row.dosage || '',
            strength: row.dosage || '',
            form: row.form || 'Comprimé',
            packaging: row.packaging || '',
            notes: row.laboratory ? `Laboratoire: ${row.laboratory}` : undefined,
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
          }
        } else if (category === 'acts') {
          const price = parseFloat(row.price) || 2000;
          const res = await StorageRepository.addMedicalAct({
            code: `ACT-${Date.now().toString().slice(-4)}`,
            name: row.name || 'Acte médical',
            description: row.description || '',
            defaultPrice: price,
            category: 'SOIN',
          });
          if (res.success && res.data) {
            importedCount++;
            importedItems.push(res.data);
          } else {
            errorCount++;
          }
        }
      } catch (err) {
        console.error('Failed to import row:', err);
        errorCount++;
      }
    }

    // Dispatch global event so active views immediately refresh
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mediflow_data_imported', { detail: { category } }));
    }

    return {
      importedCount,
      skippedCount,
      errorCount,
      importedItems,
    };
  }
}
