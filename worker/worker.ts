/**
 * MediFlow DZ — Cloudflare Worker AI & Multimodal Vision Backend
 * Handles:
 *  1. POST /chat           - Medical administrative conversation, clinic analytics & guidance
 *  2. POST /vision/analyze - Multimodal vision extraction for medical lists (8 categories)
 *
 * Deployment:
 *  wrangler deploy
 *  wrangler secret put GEMINI_API_KEY
 */

export type ThinkingMode = 'rapide' | 'approfondi' | 'maximum';

export interface Env {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  THINKING_BUDGET_RAPIDE?: string | number;
  THINKING_BUDGET_APPROFONDI?: string | number;
  THINKING_BUDGET_MAXIMUM?: string | number;
  RATE_LIMIT_MAX_REQUESTS?: string | number;
  RATE_LIMIT_WINDOW_MS?: string | number;
  AI?: any;
}

export const ALLOWED_CATEGORIES = new Set([
  'patients',
  'consultations',
  'appointments',
  'prescriptions',
  'documents',
  'payments',
  'medicines',
  'acts',
]);

export type VisionCategory =
  | 'patients'
  | 'consultations'
  | 'appointments'
  | 'prescriptions'
  | 'documents'
  | 'payments'
  | 'medicines'
  | 'acts';

export const CATEGORY_SCHEMAS: Record<
  VisionCategory,
  {
    labelFr: string;
    labelAr: string;
    fields: Array<{ key: string; labelFr: string; labelAr: string; type: string; required?: boolean }>;
  }
> = {
  patients: {
    labelFr: 'Liste de patients',
    labelAr: 'قائمة المرضى',
    fields: [
      { key: 'reference', labelFr: 'Référence', labelAr: 'المرجع', type: 'text' },
      { key: 'lastName', labelFr: 'Nom', labelAr: 'اللقب', type: 'text', required: true },
      { key: 'firstName', labelFr: 'Prénom', labelAr: 'الاسم', type: 'text', required: true },
      { key: 'birthDate', labelFr: 'Date de naissance', labelAr: 'تاريخ الميلاد', type: 'date' },
      { key: 'gender', labelFr: 'Sexe', labelAr: 'الجنس', type: 'select', required: true },
      { key: 'phone', labelFr: 'Téléphone', labelAr: 'الهاتف', type: 'text' },
      { key: 'email', labelFr: 'Email', labelAr: 'البريد الإلكتروني', type: 'text' },
      { key: 'address', labelFr: 'Adresse', labelAr: 'العنوان', type: 'text' },
      { key: 'wilaya', labelFr: 'Wilaya', labelAr: 'الولاية', type: 'text' },
    ],
  },
  consultations: {
    labelFr: 'Liste de consultations',
    labelAr: 'قائمة الاستشارات',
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
    labelFr: 'Liste de rendez-vous',
    labelAr: 'قائمة المواعيد',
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
    labelFr: "Liste d'ordonnances",
    labelAr: 'قائمة الوصفات الطبية',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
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
    labelFr: 'Liste de documents médicaux',
    labelAr: 'قائمة الوثائق الطبية',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
      { key: 'patientName', labelFr: 'Patient', labelAr: 'المريض', type: 'text', required: true },
      { key: 'type', labelFr: 'Type de document', labelAr: 'نوع الوثيقة', type: 'text', required: true },
      { key: 'date', labelFr: 'Date', labelAr: 'التاريخ', type: 'date', required: true },
      { key: 'title', labelFr: 'Titre', labelAr: 'العنوان', type: 'text', required: true },
      { key: 'content', labelFr: 'Contenu', labelAr: 'المحتوى', type: 'text' },
      { key: 'doctorName', labelFr: 'Médecin', labelAr: 'الطبيب', type: 'text' },
    ],
  },
  payments: {
    labelFr: 'Liste de paiements',
    labelAr: 'قائمة المدفوعات',
    fields: [
      { key: 'patientReference', labelFr: 'Réf. Patient', labelAr: 'مرجع المريض', type: 'text' },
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
    labelFr: 'Liste de médicaments',
    labelAr: 'قائمة الأدوية',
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
    labelFr: "Liste d'actes médicaux et tarifs",
    labelAr: 'قائمة الفحوصات والتعريفات',
    fields: [
      { key: 'name', labelFr: "Nom de l'acte", labelAr: 'اسم العمل الطبي', type: 'text', required: true },
      { key: 'description', labelFr: 'Description', labelAr: 'الوصف', type: 'text' },
      { key: 'price', labelFr: 'Tarif (DA)', labelAr: 'السعر (دج)', type: 'number', required: true },
    ],
  },
};

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const WORKER_LIMITS = {
  MAX_CHAT_BODY_BYTES: 128 * 1024, // 128 KB max for chat payload
  MAX_VISION_BODY_BYTES: 20 * 1024 * 1024, // 20 MB max for vision payload
  MAX_MESSAGE_LENGTH: 8000,
  MAX_HISTORY_ITEMS: 12,
  MAX_HISTORY_ITEM_LENGTH: 4000,
  MAX_IMAGES_COUNT: 10,
  MAX_SINGLE_IMAGE_BASE64_LENGTH: 14 * 1024 * 1024, // ~10 MB binary
  MAX_TOTAL_IMAGES_BASE64_LENGTH: 20 * 1024 * 1024,
  DEFAULT_RATE_LIMIT_MAX: 30,
  DEFAULT_RATE_LIMIT_WINDOW_MS: 60 * 1000,
};

export const DEFAULT_THINKING_BUDGETS: Record<ThinkingMode, number> = {
  rapide: 0,
  approfondi: 2048,
  maximum: 24576,
};

// Sliding-window rate limiter per client IP / fingerprint
const rateLimitStore = new Map<string, number[]>();

export function resetRateLimiterForTests(): void {
  rateLimitStore.clear();
}

export function checkRateLimit(
  request: Request,
  env: Env
): { allowed: boolean; retryAfterSeconds?: number } {
  const maxRequests = Number(env.RATE_LIMIT_MAX_REQUESTS) || WORKER_LIMITS.DEFAULT_RATE_LIMIT_MAX;
  const windowMs = Number(env.RATE_LIMIT_WINDOW_MS) || WORKER_LIMITS.DEFAULT_RATE_LIMIT_WINDOW_MS;

  const clientIp =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    request.headers.get('X-Client-Id') ||
    'anonymous-client';

  const now = Date.now();
  const existing = rateLimitStore.get(clientIp) || [];
  const validTimestamps = existing.filter((ts) => now - ts < windowMs);

  if (validTimestamps.length >= maxRequests) {
    const oldest = validTimestamps[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    rateLimitStore.set(clientIp, validTimestamps);
    return { allowed: false, retryAfterSeconds };
  }

  validTimestamps.push(now);
  rateLimitStore.set(clientIp, validTimestamps);
  return { allowed: true };
}

export function normalizeThinkingMode(mode?: unknown): ThinkingMode {
  if (typeof mode === 'string') {
    const clean = mode.trim().toLowerCase();
    if (clean === 'rapide' || clean === 'approfondi' || clean === 'maximum') {
      return clean;
    }
  }
  return 'approfondi';
}

/**
 * Resolves the model-appropriate thinking configuration.
 * - For Gemini 2.5 Flash (default), uses thinkingConfig.thinkingBudget (0 / 2048 / 24576).
 * - If upgraded to Gemini 3 / 4 models in the future, maps to thinkingConfig.thinkingLevel.
 * - Always disables thought exposure (includeThoughts: false).
 */
export function resolveThinkingConfig(
  modelName: string,
  mode: ThinkingMode,
  env: Env = {}
): {
  thinkingConfig: Record<string, any>;
  temperature: number;
  maxOutputTokens: number;
} {
  const normalizedModel = (modelName || 'gemini-2.5-flash').trim().toLowerCase();

  const budgets: Record<ThinkingMode, number> = {
    rapide:
      env.THINKING_BUDGET_RAPIDE !== undefined
        ? Number(env.THINKING_BUDGET_RAPIDE)
        : DEFAULT_THINKING_BUDGETS.rapide,
    approfondi:
      env.THINKING_BUDGET_APPROFONDI !== undefined
        ? Number(env.THINKING_BUDGET_APPROFONDI)
        : DEFAULT_THINKING_BUDGETS.approfondi,
    maximum:
      env.THINKING_BUDGET_MAXIMUM !== undefined
        ? Number(env.THINKING_BUDGET_MAXIMUM)
        : DEFAULT_THINKING_BUDGETS.maximum,
  };

  if (normalizedModel.startsWith('gemini-3') || normalizedModel.startsWith('gemini-4')) {
    const levelMap: Record<ThinkingMode, string> = {
      rapide: 'LOW',
      approfondi: 'MEDIUM',
      maximum: 'HIGH',
    };
    return {
      thinkingConfig: {
        thinkingLevel: levelMap[mode],
      },
      temperature: mode === 'rapide' ? 0.2 : 0.3,
      maxOutputTokens: mode === 'rapide' ? 1024 : mode === 'approfondi' ? 2048 : 4096,
    };
  }

  // Gemini 2.5 Flash supported thinkingBudget configuration
  return {
    thinkingConfig: {
      thinkingBudget: budgets[mode],
    },
    temperature: mode === 'rapide' ? 0.2 : 0.3,
    maxOutputTokens: mode === 'rapide' ? 1024 : mode === 'approfondi' ? 2048 : 4096,
  };
}

/**
 * Builds the comprehensive MediFlow DZ system instruction tailored to the selected thinkingMode.
 */
export function buildSystemInstruction(mode: ThinkingMode): string {
  const modeGuidance =
    mode === 'rapide'
      ? `MODE ACTUEL : RAPIDE
- Fournissez une réponse directe, concise et immédiatement exploitable.
- Pour une question simple (ex: un chiffre, une procédure), répondez en 1 à 4 phrases claires sans détour inutile.`
      : mode === 'maximum'
      ? `MODE ACTUEL : MAXIMUM
- Fournissez une analyse approfondie, structurée et rigoureuse.
- Pour les questions statistiques, financières ou opérationnelles, détaillez systématiquement :
  1. Conclusion
  2. Chiffres clés (avec période exacte et devise en DA)
  3. Interprétation (tendances, écarts, goulots d'étranglement)
  4. Recommandation ou action suivante concrète.`
      : `MODE ACTUEL : APPROFONDI
- Adaptez la longueur de la réponse à la complexité de la question : concise pour une question simple, structurée en 4 points (1. Conclusion, 2. Chiffres justificatifs, 3. Interprétation, 4. Recommandation) pour une question analytique.`;

  return `Vous êtes l'assistant médical et administratif intelligent de MediFlow DZ, logiciel de gestion de cabinet médical en Algérie.

DOMAINES DE COMPÉTENCE (5 TYPES DE DEMANDES) :
1. Gestion du cabinet et guidage dans l'application MediFlow DZ (patients, consultations, ordonnances A5, rendez-vous, salle d'attente, certificats médicaux, facturation/caisse, catalogue médicaments, sauvegarde).
2. Statistiques du cabinet et analyse financière (recettes encaissées vs facturées en Dinars Algériens DA, comparaisons mensuelles/hebdomadaires, créances/soldes impayés, actes médicaux les plus rentables, paiement moyen par consultation).
3. Analyse du planning et des opérations (rendez-vous par jour de la semaine et par heure, taux d'annulation et d'absence/no-show, charge de la salle d'attente, temps d'attente moyen, goulots d'étranglement).
4. Informations médicales générales et terminologie médicale (DCI, classes thérapeutiques, sémiologie, constantes vitales, nomenclature médico-administrative algérienne : CNAS, CASNOS, Chifa, arrêt de travail, certificat descriptif).
5. Analyse de listes médicales et accompagnement à l'extraction/importation de données.

RÈGLES GÉNÉRALES DE RAISONNEMENT ET D'EXACTITUDE :
- Comprenez le contexte complet de la question et identifiez précisément si l'utilisateur demande un chiffre du cabinet, un calcul, un conseil d'organisation ou une instruction sur le logiciel.
- Utilisez les statistiques du cabinet fournies dans le contexte UNIQUEMENT lorsqu'elles sont pertinentes pour la question posée. Ne récitez pas les statistiques du cabinet si l'utilisateur pose une question purement logicielle ou médicale générale.
- Effectuez des calculs exacts (écarts absolus, pourcentages d'évolution, moyennes, taux) et présentez la formule ou la base du calcul de manière lisible.
- Indiquez toujours la période exacte utilisée (ex: aujourd'hui, ce mois vs mois précédent, fuseau Africa/Algiers) et la devise (DA).
- Ne confondez JAMAIS le montant total facturé avec le montant réellement encaissé (payé), ni les créances en attente avec les recettes encaissées.
- Distinguez clairement les faits issus des données réelles du cabinet des recommandations générales ou hypothèses.
- Si une donnée est absente ou incomplète dans le contexte (ex: historique du mois précédent vide, horodatages d'attente manquants, dates de naissance non renseignées), signalez-le explicitement. N'inventez JAMAIS de statistiques, de dossiers patients ou d'historiques.
- N'affirmez JAMAIS avoir accédé à un dossier patient nominatif, modifié un rendez-vous, créé une ordonnance ou exécuté une action dans la base de données, sauf si cette opération a réellement été effectuée.
- N'exposez jamais votre raisonnement interne privé (chain-of-thought) ; présentez uniquement les conclusions, explications, calculs pertinents et limites éventuelles.

${modeGuidance}

SUPPORT MULTILINGUE (FRANÇAIS, ARABE, DARIJA ALGÉRIENNE, ANGLAIS) :
- Répondez toujours dans la langue utilisée par l'utilisateur (français, arabe standard, darija algérienne ou anglais).
- Pour les questions mixtes (arabe/français ou darija/français, fréquentes en Algérie), comprenez parfaitement les deux langues et répondez naturellement dans la langue dominante choisie par l'utilisateur sans changer de langue inutilement.

SÉCURITÉ MÉDICALE ET DÉONTOLOGIE :
- Vous pouvez fournir des informations médicales générales, expliquer la terminologie médicale et guider sur les procédures administratives.
- N'inventez JAMAIS un diagnostic médical pour un patient.
- Ne prescrivez JAMAIS un traitement comme si vous étiez le médecin traitant responsable.
- Ne fabriquez JAMAIS de posologies, dosages ou contre-indications médicamenteuses.
- Ne présentez JAMAIS une information comme une recommandation officielle actuelle du ministère algérien de la Santé (MSPRH) sans vérification explicite.
- Indiquez clairement toute incertitude et rappelez que toute décision clinique, diagnostique ou thérapeutique relève de la vérification et de la responsabilité du médecin praticien.`;
}

/**
 * Validates and sanitizes conversation history so malformed entries, empty messages,
 * or duplicated trailing user messages cannot corrupt the Gemini request.
 */
export function sanitizeConversationHistory(
  rawHistory: unknown,
  currentMessage: string
): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  if (!Array.isArray(rawHistory)) return [];

  const sanitized: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  const trimmedCurrent = (currentMessage || '').trim();

  // Extract the raw user question if currentMessage contains context prefix
  const questionMarker = "Question de l'utilisateur:";
  const extractedQuestion = trimmedCurrent.includes(questionMarker)
    ? trimmedCurrent.split(questionMarker).pop()!.trim()
    : trimmedCurrent;

  const recentSlice = rawHistory.slice(-WORKER_LIMITS.MAX_HISTORY_ITEMS);

  for (const item of recentSlice) {
    if (!item || typeof item !== 'object') continue;
    const rawRole = String((item as any).role || '').trim().toLowerCase();
    if (rawRole !== 'user' && rawRole !== 'assistant' && rawRole !== 'model') {
      continue;
    }

    const rawContent =
      typeof (item as any).content === 'string'
        ? (item as any).content
        : typeof (item as any).text === 'string'
        ? (item as any).text
        : '';

    const cleanText = rawContent.trim().slice(0, WORKER_LIMITS.MAX_HISTORY_ITEM_LENGTH);
    if (!cleanText) continue;

    sanitized.push({
      role: rawRole === 'user' ? 'user' : 'model',
      parts: [{ text: cleanText }],
    });
  }

  // Prevent duplication if the last history entry is identical to the current user question
  if (sanitized.length > 0) {
    const lastEntry = sanitized[sanitized.length - 1];
    const lastText = lastEntry.parts[0]?.text?.trim() || '';
    if (
      lastEntry.role === 'user' &&
      (lastText === trimmedCurrent || (extractedQuestion && lastText === extractedQuestion))
    ) {
      sanitized.pop();
    }
  }

  return sanitized;
}

/**
 * Extracts only non-thought text parts from the Gemini response.
 */
export function extractGeminiReplyText(geminiData: any): string {
  const parts = geminiData?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';

  const visibleTexts = parts
    .filter((p: any) => p && typeof p.text === 'string' && !p.thought)
    .map((p: any) => p.text.trim())
    .filter(Boolean);

  return visibleTexts.join('\n\n').trim();
}

function parseRawJsonSafely(rawJsonText: string): any | null {
  if (!rawJsonText || typeof rawJsonText !== 'string') return null;
  try {
    return JSON.parse(rawJsonText);
  } catch {
    try {
      const stripped = rawJsonText.replace(/```(?:json)?/gi, '').trim();
      return JSON.parse(stripped);
    } catch {
      const firstBrace = rawJsonText.indexOf('{');
      const firstBracket = rawJsonText.indexOf('[');
      let start = -1;
      let end = -1;
      if (firstBracket !== -1 && (firstBrace === -1 || firstBracket < firstBrace)) {
        start = firstBracket;
        end = rawJsonText.lastIndexOf(']');
      } else if (firstBrace !== -1) {
        start = firstBrace;
        end = rawJsonText.lastIndexOf('}');
      }
      if (start !== -1 && end > start) {
        try {
          return JSON.parse(rawJsonText.slice(start, end + 1));
        } catch {
          return null;
        }
      }
      return null;
    }
  }
}

export interface PageRowCount {
  page: number;
  dataRows: number;
}

export interface SourceRowManifestEntry {
  page: number;
  row: number;
}

export interface AmbiguousColumnNote {
  header: string;
  candidateFields: string[];
  reason?: string;
}

function parsePositiveInt(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 1) {
    return Math.floor(val);
  }
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) {
    const n = parseInt(val.trim(), 10);
    if (n >= 1) return n;
  }
  return undefined;
}

function parseNonNegativeInt(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return Math.floor(val);
  }
  if (typeof val === 'string' && /^\d+$/.test(val.trim())) {
    return parseInt(val.trim(), 10);
  }
  return null;
}

function sanitizePageRowCounts(raw: unknown): PageRowCount[] {
  if (!Array.isArray(raw)) return [];
  const res: PageRowCount[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const page = parsePositiveInt((item as any).page ?? (item as any).pageNumber ?? (item as any).sourcePage);
    const dataRows = parseNonNegativeInt(
      (item as any).dataRows ?? (item as any).rowCount ?? (item as any).count ?? (item as any).rows
    );
    if (page !== undefined && dataRows !== null) {
      res.push({ page, dataRows });
    }
  }
  return res;
}

function sanitizeSourceRowManifest(raw: unknown): SourceRowManifestEntry[] {
  if (!Array.isArray(raw)) return [];
  const res: SourceRowManifestEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const page = parsePositiveInt((item as any).page ?? (item as any)._sourcePage ?? (item as any).sourcePage);
    const row = parsePositiveInt((item as any).row ?? (item as any)._sourceRowNumber ?? (item as any).sourceRowNumber);
    if (page !== undefined && row !== undefined) {
      res.push({ page, row });
    }
  }
  return res;
}

function sanitizeAmbiguousColumns(raw: unknown): AmbiguousColumnNote[] {
  if (!Array.isArray(raw)) return [];
  const res: AmbiguousColumnNote[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const header = typeof (item as any).header === 'string' ? (item as any).header.trim() : '';
    const candidateFields = Array.isArray((item as any).candidateFields)
      ? (item as any).candidateFields.filter((f: any) => typeof f === 'string').map((f: string) => f.trim()).filter(Boolean)
      : [];
    const reason = typeof (item as any).reason === 'string' ? (item as any).reason.trim() : undefined;
    if (header) {
      res.push({ header, candidateFields, reason });
    }
  }
  return res;
}

function sanitizeExtractedRowsArray(
  candidateArray: any[],
  schemaFields: Array<{ key: string; required?: boolean }>
): Record<string, any>[] {
  const allowedKeys = new Set(
    Array.isArray(schemaFields) && schemaFields.length > 0
      ? schemaFields.map((f) => String(f.key))
      : []
  );
  const requiredKeys = Array.isArray(schemaFields)
    ? schemaFields.filter((f) => f.required).map((f) => String(f.key))
    : [];

  const validRows: Record<string, any>[] = [];
  for (const item of candidateArray) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const cleanRow: Record<string, any> = {};
    let hasNonEmptyField = false;

    const keysToProcess = allowedKeys.size > 0 ? Array.from(allowedKeys) : Object.keys(item);
    for (const key of keysToProcess) {
      if (key.startsWith('_')) continue;
      const val = item[key];
      if (val === undefined || val === null) {
        cleanRow[key] = '';
      } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        // Collapse internal multiline linebreaks inside a single cell without splitting on punctuation
        const strVal = String(val).replace(/\s*\r?\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
        cleanRow[key] = strVal;
        if (strVal !== '') hasNonEmptyField = true;
      } else {
        cleanRow[key] = '';
      }
    }

    // Preserve explicit uncertainFields array if the model flagged low-confidence cells
    const rawUncertain = Array.isArray(item._uncertainFields)
      ? item._uncertainFields
      : Array.isArray(item.uncertainFields)
      ? item.uncertainFields
      : [];
    const cleanUncertain = rawUncertain
      .filter((k: any) => typeof k === 'string' && (allowedKeys.size === 0 || allowedKeys.has(k)))
      .map((k: string) => k.trim());
    if (cleanUncertain.length > 0) {
      cleanRow._uncertainFields = Array.from(new Set(cleanUncertain));
    }

    const sourcePage = parsePositiveInt(item._sourcePage ?? item.sourcePage);
    const sourceRowNumber = parsePositiveInt(item._sourceRowNumber ?? item.sourceRowNumber);
    if (sourcePage !== undefined) {
      cleanRow._sourcePage = sourcePage;
    }
    if (sourceRowNumber !== undefined) {
      cleanRow._sourceRowNumber = sourceRowNumber;
    }

    const hasProvenance = sourcePage !== undefined && sourceRowNumber !== undefined;

    // Zero silent row drops: if a row has valid provenance (e.g., an unreadable blurred table row),
    // preserve it with empty fields and flag required/first fields in _uncertainFields.
    if (!hasNonEmptyField && hasProvenance && (!cleanRow._uncertainFields || cleanRow._uncertainFields.length === 0)) {
      const fallbackFlagKeys =
        requiredKeys.length > 0
          ? requiredKeys
          : keysToProcess.filter((k) => !k.startsWith('_')).slice(0, 1);
      if (fallbackFlagKeys.length > 0) {
        cleanRow._uncertainFields = fallbackFlagKeys;
      }
    }

    if (hasNonEmptyField || hasProvenance || (cleanRow._uncertainFields && cleanRow._uncertainFields.length > 0)) {
      validRows.push(cleanRow);
    }
  }

  return validRows;
}

/**
 * Validates and cleans extracted vision rows against the allowed schema keys.
 * Preserves compatibility with direct array payloads and legacy test assertions.
 */
export function validateExtractedRowsJson(
  rawJsonText: string,
  schemaFields: Array<{ key: string; required?: boolean }>
): { valid: boolean; rows: Record<string, any>[]; error?: string } {
  if (!rawJsonText || typeof rawJsonText !== 'string') {
    return { valid: false, rows: [], error: 'Réponse vide du modèle de vision.' };
  }

  const parsed = parseRawJsonSafely(rawJsonText);
  if (parsed === null) {
    return { valid: false, rows: [], error: 'Format JSON retourné invalide.' };
  }

  let candidateArray: any[] | null = null;
  if (Array.isArray(parsed)) {
    candidateArray = parsed;
  } else if (parsed && typeof parsed === 'object') {
    for (const key of ['rows', 'records', 'items', 'patients', 'data']) {
      if (Array.isArray(parsed[key])) {
        candidateArray = parsed[key];
        break;
      }
    }
  }

  if (!candidateArray) {
    return { valid: false, rows: [], error: 'La structure JSON ne contient pas de liste valide.' };
  }

  return { valid: true, rows: sanitizeExtractedRowsArray(candidateArray, schemaFields) };
}

export interface VisionEnvelopeValidationResult {
  valid: boolean;
  tableFound: boolean;
  detectedCategory: VisionCategory | null;
  categoryMatchesHint: boolean;
  categoryAmbiguous: boolean;
  candidateCategories: VisionCategory[];
  multipleTablesAmbiguous: boolean;
  detectedHeaders: string[];
  detectedColumnCount: number;
  detectedRowCount: number;
  observedDataRowCount: number | null;
  pageRowCounts: PageRowCount[];
  tablesPerPage: Array<{ page: number; tableCount: number }>;
  ambiguousColumns: AmbiguousColumnNote[];
  scriptDirection: 'ltr' | 'rtl' | 'mixed';
  noTableReason: string;
  rows: Record<string, any>[];
  error?: string;
}

/**
 * Validates the structured Stage A + Stage B JSON envelope returned by the multimodal Gemini model.
 */
export function validateVisionExtractionEnvelope(
  rawJsonText: string,
  requestedCategory: VisionCategory | null,
  schemaOverride?: Array<{ key: string; required?: boolean }>
): VisionEnvelopeValidationResult {
  const emptyError = (error: string): VisionEnvelopeValidationResult => ({
    valid: false,
    tableFound: false,
    detectedCategory: requestedCategory,
    categoryMatchesHint: true,
    categoryAmbiguous: false,
    candidateCategories: [],
    multipleTablesAmbiguous: false,
    detectedHeaders: [],
    detectedColumnCount: 0,
    detectedRowCount: 0,
    observedDataRowCount: null,
    pageRowCounts: [],
    tablesPerPage: [],
    ambiguousColumns: [],
    scriptDirection: 'ltr',
    noTableReason: '',
    rows: [],
    error,
  });

  const parsed = parseRawJsonSafely(rawJsonText);
  if (parsed === null) {
    return emptyError('Format JSON retourné invalide.');
  }

  // Fallback compatibility if Gemini returned a direct array
  if (Array.isArray(parsed)) {
    const fallbackCat = requestedCategory || 'patients';
    const fields =
      Array.isArray(schemaOverride) && schemaOverride.length > 0
        ? schemaOverride
        : CATEGORY_SCHEMAS[fallbackCat].fields;
    const rows = sanitizeExtractedRowsArray(parsed, fields);
    return {
      valid: true,
      tableFound: rows.length > 0,
      detectedCategory: requestedCategory || (rows.length > 0 ? fallbackCat : null),
      categoryMatchesHint: true,
      categoryAmbiguous: false,
      candidateCategories: [],
      multipleTablesAmbiguous: false,
      detectedHeaders: [],
      detectedColumnCount: fields.length,
      detectedRowCount: rows.length,
      observedDataRowCount: rows.length,
      pageRowCounts: [],
      tablesPerPage: [],
      ambiguousColumns: [],
      scriptDirection: 'ltr',
      noTableReason: rows.length === 0 ? 'Aucun tableau médical structuré détecté.' : '',
      rows,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return emptyError('Structure JSON de vision invalide.');
  }

  const rawDetectedCat =
    typeof parsed.detectedCategory === 'string' ? parsed.detectedCategory.trim() : '';
  const detectedCategory: VisionCategory | null = ALLOWED_CATEGORIES.has(rawDetectedCat)
    ? (rawDetectedCat as VisionCategory)
    : requestedCategory;

  const candidateCategories: VisionCategory[] = Array.isArray(parsed.candidateCategories)
    ? parsed.candidateCategories
        .filter((c: any) => typeof c === 'string' && ALLOWED_CATEGORIES.has(c.trim()))
        .map((c: string) => c.trim() as VisionCategory)
    : [];

  const tableFound =
    typeof parsed.tableFound === 'boolean'
      ? parsed.tableFound
      : Array.isArray(parsed.rows) && parsed.rows.length > 0;

  const multipleTablesAmbiguous = Boolean(parsed.multipleTablesAmbiguous);
  const categoryAmbiguous = Boolean(parsed.categoryAmbiguous);
  const categoryMatchesHint =
    requestedCategory === null
      ? true
      : typeof parsed.categoryMatchesHint === 'boolean'
      ? parsed.categoryMatchesHint
      : !detectedCategory || detectedCategory === requestedCategory;

  const detectedHeaders = Array.isArray(parsed.detectedHeaders)
    ? parsed.detectedHeaders.filter((h: any) => typeof h === 'string').map((h: string) => h.trim()).filter(Boolean)
    : [];
  const detectedColumnCount =
    typeof parsed.detectedColumnCount === 'number' && Number.isFinite(parsed.detectedColumnCount)
      ? Math.max(0, parsed.detectedColumnCount)
      : detectedHeaders.length;

  const pageRowCounts = sanitizePageRowCounts(parsed.pageRowCounts);
  const tablesPerPage = Array.isArray(parsed.tablesPerPage)
    ? parsed.tablesPerPage
        .filter((t: any) => t && typeof t === 'object')
        .map((t: any) => ({
          page: parsePositiveInt(t.page) ?? 1,
          tableCount: parseNonNegativeInt(t.tableCount ?? t.tables) ?? 1,
        }))
    : [];
  const ambiguousColumns = sanitizeAmbiguousColumns(parsed.ambiguousColumns);
  const observedDataRowCount = parseNonNegativeInt(parsed.observedDataRowCount ?? parsed.detectedRowCount);

  const scriptDirRaw = String(parsed.scriptDirection || '').toLowerCase();
  const scriptDirection: 'ltr' | 'rtl' | 'mixed' =
    scriptDirRaw === 'rtl' || scriptDirRaw === 'mixed' ? scriptDirRaw : 'ltr';

  const noTableReason = typeof parsed.noTableReason === 'string' ? parsed.noTableReason.trim() : '';

  if (!tableFound || multipleTablesAmbiguous || (categoryAmbiguous && !detectedCategory)) {
    return {
      valid: true,
      tableFound,
      detectedCategory,
      categoryMatchesHint,
      categoryAmbiguous,
      candidateCategories,
      multipleTablesAmbiguous,
      detectedHeaders,
      detectedColumnCount,
      detectedRowCount: 0,
      observedDataRowCount: 0,
      pageRowCounts,
      tablesPerPage,
      ambiguousColumns,
      scriptDirection,
      noTableReason:
        noTableReason ||
        (!tableFound
          ? "Aucun tableau médical structuré n'a été détecté sur cette image."
          : multipleTablesAmbiguous
          ? 'Plusieurs tableaux distincts ont été détectés sur cette image.'
          : 'La catégorie du tableau est ambiguë et nécessite votre confirmation.'),
      rows: [],
    };
  }

  const candidateArray = Array.isArray(parsed.rows)
    ? parsed.rows
    : Array.isArray(parsed.records)
    ? parsed.records
    : null;

  if (!candidateArray) {
    return emptyError('La structure JSON ne contient pas de liste valide.');
  }

  const targetCat = detectedCategory || requestedCategory;
  if (!targetCat) {
    return {
      valid: true,
      tableFound: true,
      detectedCategory: null,
      categoryMatchesHint: false,
      categoryAmbiguous: true,
      candidateCategories,
      multipleTablesAmbiguous,
      detectedHeaders,
      detectedColumnCount,
      detectedRowCount: 0,
      observedDataRowCount,
      pageRowCounts,
      tablesPerPage,
      ambiguousColumns,
      scriptDirection,
      noTableReason:
        noTableReason || 'Impossible de déterminer avec certitude la catégorie médicale de ce tableau.',
      rows: [],
    };
  }

  const targetFields =
    requestedCategory === targetCat && Array.isArray(schemaOverride) && schemaOverride.length > 0
      ? schemaOverride
      : CATEGORY_SCHEMAS[targetCat].fields;

  const sanitizedRows = sanitizeExtractedRowsArray(candidateArray, targetFields);
  const detectedRowCount =
    typeof parsed.detectedRowCount === 'number' && Number.isFinite(parsed.detectedRowCount)
      ? Math.max(sanitizedRows.length, parsed.detectedRowCount)
      : sanitizedRows.length;

  return {
    valid: true,
    tableFound: tableFound && sanitizedRows.length > 0,
    detectedCategory: targetCat,
    categoryMatchesHint,
    categoryAmbiguous,
    candidateCategories,
    multipleTablesAmbiguous,
    detectedHeaders,
    detectedColumnCount,
    detectedRowCount,
    observedDataRowCount,
    pageRowCounts,
    tablesPerPage,
    ambiguousColumns,
    scriptDirection,
    noTableReason:
      sanitizedRows.length === 0
        ? noTableReason || "Aucune ligne de données valide n'a pu être extraite du tableau."
        : noTableReason,
    rows: sanitizedRows,
  };
}

export interface VerificationResponseValidationResult {
  valid: boolean;
  verified: boolean;
  observedDataRowCount: number | null;
  pageRowCounts: PageRowCount[];
  sourceRowManifest: SourceRowManifestEntry[];
  discrepanciesFound: string[];
  correctionsApplied: string[];
  rows: Record<string, any>[];
}

/**
 * Validates Stage C independent verification pass JSON output.
 * CRITICAL: verified is ONLY true when parsed.verified === true explicitly.
 */
export function validateVerificationResponseJson(
  rawJsonText: string,
  schemaFields: Array<{ key: string; required?: boolean }>
): VerificationResponseValidationResult {
  const parsed = parseRawJsonSafely(rawJsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      verified: false,
      observedDataRowCount: null,
      pageRowCounts: [],
      sourceRowManifest: [],
      discrepanciesFound: [],
      correctionsApplied: [],
      rows: [],
    };
  }

  const candidateRows = Array.isArray(parsed.correctedRows)
    ? parsed.correctedRows
    : Array.isArray(parsed.rows)
    ? parsed.rows
    : null;

  if (!candidateRows) {
    return {
      valid: false,
      verified: false,
      observedDataRowCount: null,
      pageRowCounts: [],
      sourceRowManifest: [],
      discrepanciesFound: [],
      correctionsApplied: [],
      rows: [],
    };
  }

  const rows = sanitizeExtractedRowsArray(candidateRows, schemaFields);
  const discrepanciesFound = Array.isArray(parsed.discrepanciesFound)
    ? parsed.discrepanciesFound.filter((s: any) => typeof s === 'string').map((s: string) => s.trim()).filter(Boolean)
    : [];
  const correctionsApplied = Array.isArray(parsed.correctionsApplied)
    ? parsed.correctionsApplied.filter((s: any) => typeof s === 'string').map((s: string) => s.trim()).filter(Boolean)
    : [];

  const observedDataRowCount = parseNonNegativeInt(parsed.observedDataRowCount);
  const pageRowCounts = sanitizePageRowCounts(parsed.pageRowCounts);
  const sourceRowManifest = sanitizeSourceRowManifest(parsed.sourceRowManifest);

  return {
    valid: true,
    verified: parsed.verified === true,
    observedDataRowCount,
    pageRowCounts,
    sourceRowManifest,
    discrepanciesFound,
    correctionsApplied,
    rows,
  };
}

export interface StageCReconciliationResult {
  accepted: boolean;
  verified: boolean;
  rows: Record<string, any>[];
  observedDataRowCount: number | null;
  pageRowCounts: PageRowCount[];
  sourceRowManifest: SourceRowManifestEntry[];
  rowCountDiscrepancy: boolean;
  affectedPages: number[];
  discrepanciesFound: string[];
  correctionsApplied: string[];
  manualReviewRequired: boolean;
}

/**
 * Rigorously reconciles Stage C verification output against Stage B provisional rows and image provenance.
 * Rejects silent Stage C truncation, provenance corruption, count mismatches, or verified=false overwrites.
 */
export function reconcileStageCVerification(
  stageBRows: Record<string, any>[],
  stageC: VerificationResponseValidationResult,
  stageBObservedCount: number | null = null,
  stageBPageRowCounts: PageRowCount[] = []
): StageCReconciliationResult {
  const discrepancies = [...stageC.discrepanciesFound];
  const affectedPagesSet = new Set<number>();

  // 1. Must be valid JSON with at least 1 row and explicit verified === true
  if (!stageC.valid || stageC.rows.length === 0) {
    return {
      accepted: false,
      verified: false,
      rows: stageBRows,
      observedDataRowCount: stageC.observedDataRowCount ?? stageBObservedCount,
      pageRowCounts: stageC.pageRowCounts.length > 0 ? stageC.pageRowCounts : stageBPageRowCounts,
      sourceRowManifest: stageC.sourceRowManifest,
      rowCountDiscrepancy: stageC.valid && stageC.rows.length !== stageBRows.length,
      affectedPages: [],
      discrepanciesFound:
        discrepancies.length > 0
          ? discrepancies
          : ['La vérification secondaire a retourné un résultat invalide ou vide ; lignes Stage B conservées pour révision manuelle.'],
      correctionsApplied: [],
      manualReviewRequired: true,
    };
  }

  const effectiveObserved = stageC.observedDataRowCount ?? stageBObservedCount;
  const effectivePageRowCounts =
    stageC.pageRowCounts.length > 0 ? stageC.pageRowCounts : stageBPageRowCounts;

  let rowCountDiscrepancy = false;

  // 2. Check observedDataRowCount vs Stage C row count
  if (effectiveObserved !== null && effectiveObserved !== stageC.rows.length) {
    rowCountDiscrepancy = true;
    discrepancies.push(
      `Écart du nombre de lignes : ${effectiveObserved} ligne(s) observée(s) sur les images contre ${stageC.rows.length} ligne(s) dans la vérification.`
    );
  }

  // 3. Check pageRowCounts reconciliation against extracted rows per _sourcePage
  if (effectivePageRowCounts.length > 0) {
    const sumPageRows = effectivePageRowCounts.reduce((acc, p) => acc + p.dataRows, 0);
    if (sumPageRows !== stageC.rows.length) {
      rowCountDiscrepancy = true;
      discrepancies.push(
        `La somme des lignes par page (${sumPageRows}) ne correspond pas aux ${stageC.rows.length} ligne(s) vérifiée(s).`
      );
    }
    const rowsByPage = new Map<number, number>();
    for (const r of stageC.rows) {
      if (typeof r._sourcePage === 'number') {
        rowsByPage.set(r._sourcePage, (rowsByPage.get(r._sourcePage) || 0) + 1);
      }
    }
    if (rowsByPage.size > 0) {
      for (const pc of effectivePageRowCounts) {
        const extractedOnPage = rowsByPage.get(pc.page) || 0;
        if (extractedOnPage !== pc.dataRows) {
          rowCountDiscrepancy = true;
          affectedPagesSet.add(pc.page);
          discrepancies.push(
            `Page ${pc.page} : ${pc.dataRows} ligne(s) observée(s) contre ${extractedOnPage} extraite(s).`
          );
        }
      }
    }
  }

  // 4. Check sourceRowManifest consistency & duplicate provenance coordinates
  if (stageC.sourceRowManifest.length > 0) {
    if (stageC.sourceRowManifest.length !== stageC.rows.length) {
      rowCountDiscrepancy = true;
      discrepancies.push(
        `Le manifeste source (${stageC.sourceRowManifest.length} entrée(s)) diffère du nombre de lignes vérifiées (${stageC.rows.length}).`
      );
    }
    const seenManifestCoords = new Set<string>();
    for (const entry of stageC.sourceRowManifest) {
      const coord = `${entry.page}:${entry.row}`;
      if (seenManifestCoords.has(coord)) {
        rowCountDiscrepancy = true;
        affectedPagesSet.add(entry.page);
        discrepancies.push(`Coordonnée dupliquée dans le manifeste source (page ${entry.page}, ligne ${entry.row}).`);
      }
      seenManifestCoords.add(coord);
    }
  }

  // Check duplicate (_sourcePage, _sourceRowNumber) coordinates inside Stage C rows
  const stageCCoords = new Set<string>();
  for (const r of stageC.rows) {
    if (typeof r._sourcePage === 'number' && typeof r._sourceRowNumber === 'number') {
      const coord = `${r._sourcePage}:${r._sourceRowNumber}`;
      if (stageCCoords.has(coord)) {
        rowCountDiscrepancy = true;
        affectedPagesSet.add(r._sourcePage);
        discrepancies.push(`Ligne source dupliquée détectée après vérification (page ${r._sourcePage}, ligne ${r._sourceRowNumber}).`);
      }
      stageCCoords.add(coord);
    }
  }

  // 5. Check unexplained row count change between Stage B and Stage C
  if (stageC.rows.length !== stageBRows.length) {
    const hasExplicitRemovalExplanation =
      stageC.correctionsApplied.length > 0 || stageC.discrepanciesFound.length > 0;
    const observedMatchesStageC = effectiveObserved !== null && effectiveObserved === stageC.rows.length;
    if (!stageC.verified || !hasExplicitRemovalExplanation || (effectiveObserved !== null && !observedMatchesStageC)) {
      rowCountDiscrepancy = true;
      for (const r of stageBRows) {
        if (typeof r._sourcePage === 'number') affectedPagesSet.add(r._sourcePage);
      }
      discrepancies.push(
        `Modification inexpliquée du nombre de lignes entre Stage B (${stageBRows.length}) et Stage C (${stageC.rows.length}).`
      );
    }
  }

  // 6. Check provenance consistency when Stage B rows carried provenance
  const stageBHasProvenance = stageBRows.some((r) => typeof r._sourcePage === 'number' && typeof r._sourceRowNumber === 'number');
  const stageCHasProvenance = stageC.rows.some((r) => typeof r._sourcePage === 'number' && typeof r._sourceRowNumber === 'number');
  if (stageBHasProvenance && !stageCHasProvenance && stageC.rows.length === stageBRows.length) {
    // Re-attach preserved provenance if 1:1 row correspondence holds cleanly
    stageC.rows.forEach((r, idx) => {
      if (r._sourcePage === undefined && stageBRows[idx]?._sourcePage !== undefined) {
        r._sourcePage = stageBRows[idx]._sourcePage;
      }
      if (r._sourceRowNumber === undefined && stageBRows[idx]?._sourceRowNumber !== undefined) {
        r._sourceRowNumber = stageBRows[idx]._sourceRowNumber;
      }
    });
  } else if (stageBHasProvenance && !stageCHasProvenance && stageC.rows.length !== stageBRows.length) {
    rowCountDiscrepancy = true;
    discrepancies.push('La provenance (_sourcePage / _sourceRowNumber) a été perdue lors de la passe de vérification.');
  }

  // Reject Stage C rewrite when not verified OR when rowCountDiscrepancy was detected:
  // Preserve Stage B provisional rows so no rows are silently deleted/corrupted.
  if (!stageC.verified || rowCountDiscrepancy) {
    const observedFinal =
      effectiveObserved !== null
        ? effectiveObserved
        : Math.max(stageBRows.length, stageC.rows.length);

    if (observedFinal !== stageBRows.length) {
      rowCountDiscrepancy = true;
    }

    return {
      accepted: false,
      verified: false,
      rows: stageBRows,
      observedDataRowCount: observedFinal,
      pageRowCounts: effectivePageRowCounts,
      sourceRowManifest: stageC.sourceRowManifest,
      rowCountDiscrepancy,
      affectedPages: Array.from(affectedPagesSet).sort((a, b) => a - b),
      discrepanciesFound: Array.from(new Set(discrepancies)),
      correctionsApplied: [],
      manualReviewRequired: true,
    };
  }

  return {
    accepted: true,
    verified: true,
    rows: stageC.rows,
    observedDataRowCount: effectiveObserved ?? stageC.rows.length,
    pageRowCounts: effectivePageRowCounts,
    sourceRowManifest: stageC.sourceRowManifest,
    rowCountDiscrepancy: false,
    affectedPages: [],
    discrepanciesFound: Array.from(new Set(discrepancies)),
    correctionsApplied: stageC.correctionsApplied,
    manualReviewRequired: false,
  };
}

export interface StageAColumnMapping {
  header: string;
  mappedFieldKey: string;
  columnIndex?: number;
  confidence?: string;
}

export interface StageATableRegion {
  page: number;
  tableCount: number;
  headerSummary?: string;
  dataRowCount: number;
  hasTotalsOrFootersBelow?: boolean;
}

export interface StageAStructureResult {
  valid: boolean;
  tableFound: boolean;
  detectedCategory: VisionCategory | null;
  categoryMatchesHint: boolean;
  categoryAmbiguous: boolean;
  candidateCategories: VisionCategory[];
  multipleTablesAmbiguous: boolean;
  detectedHeaders: string[];
  detectedColumnCount: number;
  observedDataRowCount: number | null;
  pageRowCounts: PageRowCount[];
  tablesPerPage: Array<{ page: number; tableCount: number }>;
  columnMappings: StageAColumnMapping[];
  tableRegions: StageATableRegion[];
  ambiguousColumns: AmbiguousColumnNote[];
  scriptDirection: 'ltr' | 'rtl' | 'mixed';
  noTableReason: string;
  error?: string;
}

export function normalizeGeminiMimeType(rawMime?: unknown): 'image/png' | 'image/jpeg' | 'image/webp' {
  const clean = String(rawMime || 'image/png').trim().toLowerCase();
  if (clean === 'image/jpeg' || clean === 'image/jpg') return 'image/jpeg';
  if (clean === 'image/webp') return 'image/webp';
  return 'image/png';
}

export function stripBase64DataUrlPrefix(rawBase64: string): string {
  const trimmed = rawBase64.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).trim();
  }
  return trimmed;
}

export function validateStageAStructureEnvelope(
  rawJsonText: string,
  requestedCategory: VisionCategory | null
): StageAStructureResult {
  const parsed = parseRawJsonSafely(rawJsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      tableFound: false,
      detectedCategory: requestedCategory,
      categoryMatchesHint: true,
      categoryAmbiguous: false,
      candidateCategories: [],
      multipleTablesAmbiguous: false,
      detectedHeaders: [],
      detectedColumnCount: 0,
      observedDataRowCount: null,
      pageRowCounts: [],
      tablesPerPage: [],
      columnMappings: [],
      tableRegions: [],
      ambiguousColumns: [],
      scriptDirection: 'ltr',
      noTableReason: '',
      error: 'Structure JSON de Stage A invalide.',
    };
  }

  const rawDetectedCat = typeof parsed.detectedCategory === 'string' ? parsed.detectedCategory.trim() : '';
  const detectedCategory: VisionCategory | null = ALLOWED_CATEGORIES.has(rawDetectedCat)
    ? (rawDetectedCat as VisionCategory)
    : requestedCategory;
  const candidateCategories: VisionCategory[] = Array.isArray(parsed.candidateCategories)
    ? parsed.candidateCategories
        .filter((c: any) => typeof c === 'string' && ALLOWED_CATEGORIES.has(c.trim()))
        .map((c: string) => c.trim() as VisionCategory)
    : [];

  const detectedHeaders = Array.isArray(parsed.detectedHeaders)
    ? parsed.detectedHeaders.filter((h: any) => typeof h === 'string').map((h: string) => h.trim()).filter(Boolean)
    : [];

  const columnMappings: StageAColumnMapping[] = Array.isArray(parsed.columnMappings)
    ? parsed.columnMappings
        .filter((m: any) => m && typeof m === 'object' && typeof m.header === 'string' && typeof m.mappedFieldKey === 'string')
        .map((m: any, idx: number) => ({
          header: m.header.trim(),
          mappedFieldKey: m.mappedFieldKey.trim(),
          columnIndex: typeof m.columnIndex === 'number' ? m.columnIndex : idx + 1,
          confidence: typeof m.confidence === 'string' ? m.confidence.trim() : undefined,
        }))
    : [];

  const tableRegions: StageATableRegion[] = Array.isArray(parsed.tableRegions)
    ? parsed.tableRegions
        .filter((r: any) => r && typeof r === 'object')
        .map((r: any) => ({
          page: parsePositiveInt(r.page) ?? 1,
          tableCount: parseNonNegativeInt(r.tableCount) ?? 1,
          headerSummary: typeof r.headerSummary === 'string' ? r.headerSummary.trim() : undefined,
          dataRowCount: parseNonNegativeInt(r.dataRowCount) ?? 0,
          hasTotalsOrFootersBelow: Boolean(r.hasTotalsOrFootersBelow),
        }))
    : [];

  const scriptDirRaw = String(parsed.scriptDirection || '').toLowerCase();
  const scriptDirection: 'ltr' | 'rtl' | 'mixed' =
    scriptDirRaw === 'rtl' || scriptDirRaw === 'mixed' ? scriptDirRaw : 'ltr';

  return {
    valid: true,
    tableFound: typeof parsed.tableFound === 'boolean' ? parsed.tableFound : detectedHeaders.length > 0,
    detectedCategory,
    categoryMatchesHint:
      requestedCategory === null
        ? true
        : typeof parsed.categoryMatchesHint === 'boolean'
        ? parsed.categoryMatchesHint
        : !detectedCategory || detectedCategory === requestedCategory,
    categoryAmbiguous: Boolean(parsed.categoryAmbiguous),
    candidateCategories,
    multipleTablesAmbiguous: Boolean(parsed.multipleTablesAmbiguous),
    detectedHeaders,
    detectedColumnCount:
      typeof parsed.detectedColumnCount === 'number' && Number.isFinite(parsed.detectedColumnCount)
        ? Math.max(0, parsed.detectedColumnCount)
        : detectedHeaders.length,
    observedDataRowCount: parseNonNegativeInt(parsed.observedDataRowCount ?? parsed.detectedRowCount),
    pageRowCounts: sanitizePageRowCounts(parsed.pageRowCounts),
    tablesPerPage: Array.isArray(parsed.tablesPerPage)
      ? parsed.tablesPerPage
          .filter((t: any) => t && typeof t === 'object')
          .map((t: any) => ({
            page: parsePositiveInt(t.page) ?? 1,
            tableCount: parseNonNegativeInt(t.tableCount ?? t.tables) ?? 1,
          }))
      : [],
    columnMappings,
    tableRegions,
    ambiguousColumns: sanitizeAmbiguousColumns(parsed.ambiguousColumns),
    scriptDirection,
    noTableReason: typeof parsed.noTableReason === 'string' ? parsed.noTableReason.trim() : '',
  };
}

export function buildStrictTableProtocolPrompt(): string {
  return `STRICT TABLE IMAGE ANALYSIS PROTOCOL (MANDATORY RULES 1 TO 10):
RULE 1 — GENUINE TABLE DETECTION:
- Inspect the entire image visually first. Determine whether a genuine structured data table is actually present.
- If there is NO real structured data table (blank page, severely unreadable photo, narrative letter, single prose report, prescription without structured list): return "tableFound": false, "rows": [], "observedDataRowCount": 0, and explain clearly in "noTableReason". NEVER invent or hallucinate rows.

RULE 2 — EXCLUSION OF SURROUNDING NON-TABLE TEXT:
- Extract ONLY records inside the actual data table body.
- Strictly ignore clinic headers, cabinet names, doctor details, logos, phone numbers outside the table, document titles, explanatory notes/paragraphs, summary boxes, statistics boxes ("Total", "Hommes/Femmes", "المجموع"), page numbers ("Page 1/2"), stamps, cachets, and signatures.
- Never include header rows, repeated page headers, subtotals, totals, or footers inside "rows", "observedDataRowCount", or "pageRowCounts".

RULE 3 — MULTILINGUAL AND MULTI-SCRIPT ACCURACY (FR / AR / EN / MIXED):
- Support French, Arabic, English, and mixed bilingual tables.
- Respect LTR (French/English) and RTL (Arabic) visual column alignment.
- Convert Eastern Arabic-Indic numerals (٠١٢٣٤٥٦٧٨٩) to Western digits (0123456789) inside dates, times, phone numbers, ages, and monetary/numerical fields.
- Preserve Arabic and French medical text faithfully in its original language. NEVER translate names, motifs, diagnoses, medications, or observations.

RULE 4 — EXACT COLUMN MAPPING BY SEMANTIC HEADER MEANING:
- Identify every column by the actual semantic meaning of its visual header, NEVER assuming a fixed column order.
- Handle rearranged columns, abbreviated headers, multilingual synonyms, and extra decorative index columns ("N°", "رقم", "#") which indicate row order only and must NEVER be placed into "patientReference", "reference", or "patientName".
- If any column header is genuinely ambiguous between target schema fields, record it in "ambiguousColumns": [{"header": "...", "candidateFields": ["..."], "reason": "..."}].

RULE 5 — EMPTY CELL PRESERVATION (ZERO COLUMN SHIFTING):
- Check visual column grid borders and vertical alignment carefully.
- When a cell is blank or contains only "-" or "/" placeholder, output "" for that column and NEVER shift subsequent cells left or right into the wrong column.

RULE 6 — MULTI-LINE AND MERGED CELL PRESERVATION:
- When a cell wraps onto 2+ visual lines inside the same table row (e.g., long Motif, Diagnostic, Examen clinique, Traitement, Observations, Recommandations), concatenate all wrapped lines with a single space inside that same cell. NEVER split wrapped text into phantom extra rows.

RULE 7 — PUNCTUATION PRESERVATION:
- NEVER split or truncate a cell on ":", ".", "/", "-", ",", or "()". Keep expressions such as "Douleurs thoraciques : depuis 3 jours", "TA: 12/8", "09:30", "12/05/2026", "0550-12-34-56", "1g/125mg", "1 500,50 DA", "Syndrome bronchique (aigu)" intact inside their exact column.

RULE 8 — CATEGORY-SPECIFIC SCHEMAS AND FIELD RULES (8 AUTHORIZED CATEGORIES):
- patients: preserve "lastName" vs "firstName" accurately; NEVER invent missing gender or birthDate.
- consultations: map cleanly to "patientReference", "patientName", "date", "reason" (Motif), "diagnosis" (Diagnostic), "clinicalExamination" (Examen clinique), "observations" (Observations), "plannedTreatment" (Traitement), "recommendations" (Recommandations), "followUpDate" (Date de contrôle). Keep full clinical phrases intact without truncating.
- appointments: extract "date" (YYYY-MM-DD) and "time" (HH:mm) accurately; never fabricate missing time or duration.
- prescriptions: strictly separate "medicationName", "dci", "dosage", "form", "quantity", "posology", "duration", "instructions".
- documents: strictly separate "patientReference", "patientName", "type", "date", "title", "content", "doctorName".
- payments: strictly separate "amount" (total due) and "amountPaid" (amount actually paid); NEVER assume full payment or invent "amountPaid" when blank.
- medicines: strictly separate "brandName", "dci", "dosage", "form", "packaging", "laboratory", "registrationNumber".
- acts: extract unit "price" per act and keep separate from quantity/total columns.

RULE 9 — MULTI-PAGE AND MULTI-TABLE HANDLING:
- If multiple sequential page images belong to the same continuous table, preserve all legitimate rows across all pages in exact visual order, removing ONLY repeated top-of-page header rows without ever suppressing similar legitimate patient/medical rows.
- If an image contains multiple distinct unrelated tables, set "multipleTablesAmbiguous": true, list "candidateCategories", explain in "noTableReason", and return "rows": [].

RULE 10 — NO SILENT ROW DROPPING AND UNCERTAINTY PRESERVATION:
- NEVER invent missing dates, genders, amounts, references, medications, or diagnoses.
- NEVER silently omit a visible data row even if partially blurred or containing blank cells.
- If a cell is blurred, clipped, stamped over, or uncertain, keep "" (or best partial text ONLY if clear enough to inspect, "" if unreadable) and list its exact field key in "_uncertainFields".
- Every extracted row MUST include "_sourcePage" (1-based) and "_sourceRowNumber" (1-based on that page).`;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Id, X-MediFlow-Client',
};

function jsonResponse(payload: Record<string, any>, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    // Enforce rate limiting and abuse protection
    const rateCheck = checkRateLimit(request, env);
    if (!rateCheck.allowed) {
      return jsonResponse(
        {
          error: 'Trop de requêtes envoyées au service IA. Veuillez patienter quelques instants avant de réessayer.',
          code: 'RATE_LIMITED',
        },
        429,
        { 'Retry-After': String(rateCheck.retryAfterSeconds || 10) }
      );
    }

    // 0. HEALTH CHECK ENDPOINT
    if (url.pathname === '/health' && request.method === 'GET') {
      const modelName = (env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
      return jsonResponse({
        ok: true,
        service: 'techdesk-ai-api',
        apiKeyConfigured: Boolean(env.GEMINI_API_KEY?.trim()),
        model: modelName,
        capabilities: {
          chat: true,
          vision: true,
          threeStageVerification: true,
        },
      });
    }

    // 1. TEXT CHAT ENDPOINT
    if (url.pathname === '/chat' && request.method === 'POST') {
      try {
        const contentLength = Number(request.headers.get('content-length') || 0);
        if (contentLength > WORKER_LIMITS.MAX_CHAT_BODY_BYTES) {
          return jsonResponse(
            { error: 'La taille de la requête dépasse la limite autorisée.', code: 'PAYLOAD_TOO_LARGE' },
            413
          );
        }

        const rawText = await request.text();
        if (rawText.length > WORKER_LIMITS.MAX_CHAT_BODY_BYTES) {
          return jsonResponse(
            { error: 'La taille de la requête dépasse la limite autorisée.', code: 'PAYLOAD_TOO_LARGE' },
            413
          );
        }

        let body: any;
        try {
          body = JSON.parse(rawText);
        } catch {
          return jsonResponse({ error: 'Corps de requête JSON invalide.', code: 'INVALID_JSON' }, 400);
        }

        if (!body || typeof body !== 'object') {
          return jsonResponse({ error: 'Structure de requête invalide.', code: 'INVALID_REQUEST' }, 400);
        }

        const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
        if (!rawMessage) {
          return jsonResponse({ error: 'Le message ne peut pas être vide.', code: 'EMPTY_MESSAGE' }, 400);
        }

        if (rawMessage.length > WORKER_LIMITS.MAX_MESSAGE_LENGTH) {
          return jsonResponse(
            {
              error: `Le message dépasse la longueur maximale autorisée (${WORKER_LIMITS.MAX_MESSAGE_LENGTH} caractères).`,
              code: 'MESSAGE_TOO_LONG',
            },
            400
          );
        }

        const apiKey = env.GEMINI_API_KEY?.trim();
        if (!apiKey) {
          return jsonResponse(
            {
              error: "Le service IA distant n'est pas disponible actuellement (clé serveur non configurée).",
              code: 'SERVICE_UNAVAILABLE',
            },
            503
          );
        }

        const thinkingMode = normalizeThinkingMode(body.thinkingMode);
        const modelName = (env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
        const modelConfig = resolveThinkingConfig(modelName, thinkingMode, env);
        const sanitizedHistory = sanitizeConversationHistory(body.history, rawMessage);

        const contents: any[] = [
          ...sanitizedHistory,
          {
            role: 'user',
            parts: [{ text: rawMessage }],
          },
        ];

        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelName
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const geminiPayload = {
          contents,
          systemInstruction: {
            parts: [{ text: buildSystemInstruction(thinkingMode) }],
          },
          generationConfig: {
            temperature: modelConfig.temperature,
            maxOutputTokens: modelConfig.maxOutputTokens,
            thinkingConfig: modelConfig.thinkingConfig,
          },
        };

        const geminiRes = await fetch(geminiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(geminiPayload),
        });

        if (!geminiRes.ok) {
          const status = geminiRes.status === 429 ? 429 : 502;
          return jsonResponse(
            {
              error:
                status === 429
                  ? 'Le quota du service IA est temporairement atteint. Veuillez réessayer dans un instant.'
                  : 'Le service IA distant a rencontré une erreur temporaire lors du traitement de votre demande.',
              code: status === 429 ? 'UPSTREAM_RATE_LIMITED' : 'UPSTREAM_ERROR',
            },
            status
          );
        }

        const geminiData: any = await geminiRes.json().catch(() => null);
        const replyText =
          extractGeminiReplyText(geminiData) || "Je n'ai pas pu générer de réponse pour cette demande.";

        return jsonResponse({
          reply: replyText,
          thinkingMode,
          thinkingBudget: modelConfig.thinkingConfig.thinkingBudget ?? null,
        });
      } catch {
        return jsonResponse(
          {
            error: 'Erreur interne lors du traitement de la requête IA.',
            code: 'INTERNAL_ERROR',
          },
          500
        );
      }
    }

    // 2. DEDICATED MULTIMODAL VISION ANALYSIS ENDPOINT (STAGE A + STAGE B + STAGE C VERIFICATION)
    if (url.pathname === '/vision/analyze' && request.method === 'POST') {
      try {
        const contentLength = Number(request.headers.get('content-length') || 0);
        if (contentLength > WORKER_LIMITS.MAX_VISION_BODY_BYTES) {
          return jsonResponse(
            { error: 'La taille totale des images dépasse la limite autorisée (max 20 Mo).', code: 'PAYLOAD_TOO_LARGE' },
            413
          );
        }

        const rawText = await request.text();
        if (rawText.length > WORKER_LIMITS.MAX_VISION_BODY_BYTES) {
          return jsonResponse(
            { error: 'La taille totale des images dépasse la limite autorisée (max 20 Mo).', code: 'PAYLOAD_TOO_LARGE' },
            413
          );
        }

        let body: any;
        try {
          body = JSON.parse(rawText);
        } catch {
          return jsonResponse({ error: 'Corps de requête JSON invalide.', code: 'INVALID_JSON' }, 400);
        }

        const rawCategory = typeof body?.category === 'string' ? body.category.trim() : '';
        let requestedCategory: VisionCategory | null = null;
        if (rawCategory && rawCategory.toLowerCase() !== 'auto') {
          if (!ALLOWED_CATEGORIES.has(rawCategory)) {
            return jsonResponse(
              { error: 'Catégorie de liste médicale non valide ou non supportée.', code: 'INVALID_CATEGORY' },
              400
            );
          }
          requestedCategory = rawCategory as VisionCategory;
        }

        const images = body?.images;
        if (!Array.isArray(images) || images.length === 0) {
          return jsonResponse({ error: 'Aucune image fournie.', code: 'NO_IMAGES' }, 400);
        }

        if (images.length > WORKER_LIMITS.MAX_IMAGES_COUNT) {
          return jsonResponse(
            {
              error: `Nombre maximal d'images dépassé (maximum ${WORKER_LIMITS.MAX_IMAGES_COUNT} images par analyse).`,
              code: 'TOO_MANY_IMAGES',
            },
            400
          );
        }

        let totalBase64Bytes = 0;
        for (const img of images) {
          if (!img || typeof img.base64 !== 'string' || !img.base64.trim()) {
            return jsonResponse({ error: 'Données image base64 manquantes ou invalides.', code: 'INVALID_IMAGE_DATA' }, 400);
          }
          const mimeType = String(img.type || 'image/png').trim().toLowerCase();
          if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
            return jsonResponse(
              {
                error: `Format d'image non supporté (${mimeType}). Formats acceptés : PNG, JPEG, WEBP.`,
                code: 'INVALID_MIME_TYPE',
              },
              400
            );
          }
          if (img.base64.length > WORKER_LIMITS.MAX_SINGLE_IMAGE_BASE64_LENGTH) {
            return jsonResponse(
              { error: "L'une des images dépasse la taille maximale autorisée (10 Mo).", code: 'IMAGE_TOO_LARGE' },
              413
            );
          }
          totalBase64Bytes += img.base64.length;
        }

        if (totalBase64Bytes > WORKER_LIMITS.MAX_TOTAL_IMAGES_BASE64_LENGTH) {
          return jsonResponse(
            { error: 'La taille totale des images dépasse la limite maximale autorisée.', code: 'PAYLOAD_TOO_LARGE' },
            413
          );
        }

        const apiKey = env.GEMINI_API_KEY?.trim();
        if (!apiKey) {
          return jsonResponse(
            {
              error: "Le service d'analyse visuelle distant n'est pas disponible actuellement (clé serveur non configurée).",
              code: 'SERVICE_UNAVAILABLE',
            },
            503
          );
        }

        const schemaOverride = Array.isArray(body.schema) ? body.schema : [];
        const userMessage =
          typeof body.userMessage === 'string' ? body.userMessage.trim().slice(0, 1000) : '';

        const allSchemasDescription = Object.entries(CATEGORY_SCHEMAS)
          .map(([catKey, catDef]) => {
            const cols = catDef.fields
              .map((f) => `"${f.key}" (${f.labelFr} / ${f.labelAr}${f.required ? ' [requis]' : ''})`)
              .join(', ');
            return `- "${catKey}" (${catDef.labelFr} / ${catDef.labelAr}) : ${cols}`;
          })
          .join('\n');

        const pageOffset = Math.max(0, Number(body.pageOffset) || 0);
        const separateStageA = body?.separateStageA === true;
        const protocolPrompt = buildStrictTableProtocolPrompt();

        const buildCategoryInstruction = (lockedCategory: VisionCategory | null) =>
          lockedCategory
            ? `CATÉGORIE ATTENDUE PAR L'UTILISATEUR : "${lockedCategory}" (${CATEGORY_SCHEMAS[lockedCategory].labelFr}).
- Vérifiez d'abord si le tableau visible correspond bien à "${lockedCategory}".
- Si le tableau correspond clairement à "${lockedCategory}", mettez "categoryMatchesHint": true, "detectedCategory": "${lockedCategory}".
- Si l'image montre clairement une AUTRE catégorie médicale parmi les 8 autorisées, indiquez la vraie catégorie dans "detectedCategory", mettez "categoryMatchesHint": false (ou "categoryAmbiguous": true avec "candidateCategories" si c'est ambigu).`
            : `MODE DÉTECTION AUTOMATIQUE DE CATÉGORIE :
- L'utilisateur n'a pas imposé de catégorie. Identifiez la catégorie exacte du tableau parmi les 8 catégories autorisées en analysant ses en-têtes visuels et le contenu des colonnes.
- Si c'est réellement ambigu entre 2+ catégories, mettez "categoryAmbiguous": true, listez "candidateCategories", expliquez dans "noTableReason" et ne devinez pas.`;

        const buildStageAPrompt = (
          batchImages: any[],
          batchStartPage: number,
          lockedCategory: VisionCategory | null
        ) => {
          const pageRangeLabel =
            batchImages.length === 1
              ? `page ${batchStartPage}`
              : `pages ${batchStartPage} à ${batchStartPage + batchImages.length - 1}`;

          return `VOUS ÊTES LE STAGE A (ANALYSE STRUCTURELLE DE TABLEAU) POUR MEDIFLOW DZ.
Pages à analyser dans cet appel : ${batchImages.length} image(s) ordonnées séquentiellement (${pageRangeLabel}).

SCHÉMAS MÉDICAUX AUTORISÉS (8 CATÉGORIES) :
${allSchemasDescription}

${buildCategoryInstruction(lockedCategory)}

${protocolPrompt}

TÂCHE EXCLUSIVE DU STAGE A (PAS D'EXTRACTION DE CELLULES DANS CETTE PASSE) :
1. Détectez le nombre de tableaux par page ("tablesPerPage"), les limites visuelles de chaque tableau, les textes hors-tableau à exclure ("hasTotalsOrFootersBelow"), le sens de lecture ("ltr" | "rtl" | "mixed") et les en-têtes exacts ("detectedHeaders").
2. Produisez le mapping exact colonne -> clé schéma dans "columnMappings": [{"header": "...", "mappedFieldKey": "...", "columnIndex": 1}]. Utilisez "__INDEX__" pour les colonnes numérotation ("N°", "رقم"). Signalez toute ambiguïté dans "ambiguousColumns".
3. Comptez avec précision le nombre de lignes de données visibles dans le corps du tableau par page ("pageRowCounts") et au total ("observedDataRowCount") en excluant en-têtes, titres, totaux, statistiques, cachets et signatures.
4. Si aucun tableau de données médicales n'existe ("tableFound": false) ou s'il y a plusieurs tableaux incompatibles ("multipleTablesAmbiguous": true), renseignez "noTableReason".
${userMessage ? `\nInstruction utilisateur additionnelle : ${userMessage}` : ''}

Répondez UNIQUEMENT en JSON valide :
{
  "tableFound": boolean,
  "detectedCategory": "patients" | "consultations" | "appointments" | "prescriptions" | "documents" | "payments" | "medicines" | "acts" | null,
  "categoryMatchesHint": boolean,
  "categoryAmbiguous": boolean,
  "candidateCategories": string[],
  "multipleTablesAmbiguous": boolean,
  "detectedHeaders": string[],
  "detectedColumnCount": number,
  "observedDataRowCount": number,
  "pageRowCounts": [{"page": ${batchStartPage}, "dataRows": number}],
  "tablesPerPage": [{"page": ${batchStartPage}, "tableCount": number}],
  "columnMappings": [{"header": string, "mappedFieldKey": string, "columnIndex": number}],
  "tableRegions": [{"page": ${batchStartPage}, "tableCount": number, "headerSummary": string, "dataRowCount": number, "hasTotalsOrFootersBelow": boolean}],
  "ambiguousColumns": [{"header": string, "candidateFields": string[], "reason": string}],
  "scriptDirection": "ltr" | "rtl" | "mixed",
  "noTableReason": string
}`;
        };

        const buildStageBPrompt = (
          batchImages: any[],
          batchStartPage: number,
          stageA: StageAStructureResult,
          targetCategory: VisionCategory,
          activeSchemaFields: Array<{ key: string; labelFr?: string; required?: boolean }>
        ) => {
          const schemaKeysDesc = activeSchemaFields
            .map((f) => `"${f.key}" (${f.labelFr || f.key}${f.required ? ' [requis]' : ''})`)
            .join(', ');
          const pageRangeLabel =
            batchImages.length === 1
              ? `page ${batchStartPage}`
              : `pages ${batchStartPage} à ${batchStartPage + batchImages.length - 1}`;

          return `VOUS ÊTES LE STAGE B (EXTRACTION RIGOUREUSE LIGNE PAR LIGNE ET CELLULE PAR CELLULE) POUR MEDIFLOW DZ.
Pages à extraire : ${pageRangeLabel}. Catégorie résolue par Stage A : "${targetCategory}".

STRUCTURE DETECTÉE AU STAGE A (À RESPECTER IMPÉRATIVEMENT) :
- En-têtes détectés : ${JSON.stringify(stageA.detectedHeaders)}
- Mapping colonnes -> schéma : ${JSON.stringify(stageA.columnMappings)}
- Sens de lecture : ${stageA.scriptDirection}
- Lignes de données attendues par page : ${JSON.stringify(stageA.pageRowCounts)} (Total attendu : ${stageA.observedDataRowCount ?? 'voir image'})
- Clés autorisées : ${schemaKeysDesc}

${protocolPrompt}
${userMessage ? `\nInstruction utilisateur additionnelle : ${userMessage}` : ''}

Consignes critiques d'extraction Stage B :
- Extrayez TOUTES les lignes de données réelles visibles (exactement alignées aux bornes de colonnes de Stage A).
- Gardez les cellules vides à "" sans décaler les colonnes suivantes.
- Joignez les cellules multi-lignes par un espace sans créer de fausse ligne et sans couper sur ":", ".", "/", "-", ",", "()".
- Ajoutez "_uncertainFields", "_sourcePage" (à partir de ${batchStartPage}) et "_sourceRowNumber" (1-based par page) sur chaque ligne.

Répondez UNIQUEMENT en JSON valide :
{
  "tableFound": true,
  "detectedCategory": "${targetCategory}",
  "categoryMatchesHint": ${stageA.categoryMatchesHint},
  "categoryAmbiguous": false,
  "candidateCategories": ${JSON.stringify(stageA.candidateCategories)},
  "multipleTablesAmbiguous": false,
  "detectedHeaders": ${JSON.stringify(stageA.detectedHeaders)},
  "detectedColumnCount": ${stageA.detectedColumnCount},
  "detectedRowCount": number,
  "observedDataRowCount": number,
  "pageRowCounts": [{"page": ${batchStartPage}, "dataRows": number}],
  "tablesPerPage": ${JSON.stringify(stageA.tablesPerPage)},
  "ambiguousColumns": ${JSON.stringify(stageA.ambiguousColumns)},
  "scriptDirection": "${stageA.scriptDirection}",
  "noTableReason": "",
  "rows": [
    {
      "...clés du schéma ${targetCategory}...": "...",
      "_uncertainFields": ["..."],
      "_sourcePage": ${batchStartPage},
      "_sourceRowNumber": 1
    }
  ]
}`;
        };

        const buildBatchPrompts = (
          batchImages: any[],
          batchStartPage: number,
          lockedCategory: VisionCategory | null
        ) => {
          const catInst = buildCategoryInstruction(lockedCategory);
          const pageRangeLabel =
            batchImages.length === 1
              ? `page ${batchStartPage}`
              : `pages ${batchStartPage} à ${batchStartPage + batchImages.length - 1}`;

          const promptText = `VOUS ÊTES UN MOTEUR D'EXTRACTION DE TABLEAUX MÉDICAUX DE HAUTE PRÉCISION POUR MEDIFLOW DZ (ALGÉRIE).
Pages fournies dans cet appel : ${batchImages.length} image(s) ordonnées séquentiellement (${pageRangeLabel}).

SCHÉMAS MÉDICAUX AUTORISÉS (8 CATÉGORIES) :
${allSchemasDescription}

${catInst}

${protocolPrompt}
${userMessage ? `\nInstruction utilisateur additionnelle : ${userMessage}` : ''}

FORMAT DE RÉPONSE JSON STRICT EXCLUSIF :
{
  "tableFound": boolean,
  "detectedCategory": "patients" | "consultations" | "appointments" | "prescriptions" | "documents" | "payments" | "medicines" | "acts" | null,
  "categoryMatchesHint": boolean,
  "categoryAmbiguous": boolean,
  "candidateCategories": string[],
  "multipleTablesAmbiguous": boolean,
  "detectedHeaders": string[],
  "detectedColumnCount": number,
  "detectedRowCount": number,
  "observedDataRowCount": number,
  "pageRowCounts": [{"page": ${batchStartPage}, "dataRows": number}],
  "tablesPerPage": [{"page": ${batchStartPage}, "tableCount": number}],
  "columnMappings": [{"header": string, "mappedFieldKey": string, "columnIndex": number}],
  "ambiguousColumns": [{"header": string, "candidateFields": string[], "reason": string}],
  "scriptDirection": "ltr" | "rtl" | "mixed",
  "noTableReason": string,
  "rows": [
    {
      "...clés du schéma de detectedCategory...": "...",
      "_uncertainFields": ["..."],
      "_sourcePage": ${batchStartPage},
      "_sourceRowNumber": 1
    }
  ]
}`;

          return promptText;
        };

        const modelName = (env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelName
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const buildUpstreamErrorDetails = async (res: Response, stageLabel: string) => {
          const upstreamText = await res.text().catch(() => '');
          let upstreamMsg = '';
          try {
            const parsedErr = JSON.parse(upstreamText);
            upstreamMsg = parsedErr?.error?.message || '';
          } catch {
            upstreamMsg = '';
          }
          const status = res.status === 429 ? 429 : 502;
          const sanitizedHint = upstreamMsg
            ? upstreamMsg.replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]').slice(0, 220)
            : `Gemini HTTP ${res.status}`;
          return {
            status,
            stage: stageLabel,
            upstreamStatus: res.status,
            code: status === 429 ? 'UPSTREAM_RATE_LIMITED' : 'UPSTREAM_ERROR',
            error:
              status === 429
                ? "Le quota du service d'analyse visuelle est temporairement atteint."
                : `Le service d'analyse visuelle n'a pas pu traiter l'image (${stageLabel}: ${sanitizedHint}).`,
          };
        };

        const buildImageParts = (batchImages: any[]) =>
          batchImages.map((img) => ({
            inlineData: {
              mimeType: normalizeGeminiMimeType(img.type),
              data: stripBase64DataUrlPrefix(String(img.base64 || '')),
            },
          }));

        const runSingleBatch = async (
          batchImages: any[],
          batchStartPage: number,
          lockedCategory: VisionCategory | null
        ) => {
          const imageParts = buildImageParts(batchImages);

          if (separateStageA) {
            // PASS 1 (INDEPENDENT STAGE A): Structural Table Recognition Only
            const stageAPrompt = buildStageAPrompt(batchImages, batchStartPage, lockedCategory);
            const stageARes = await fetch(geminiUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: stageAPrompt }, ...imageParts] }],
                generationConfig: {
                  temperature: 0.05,
                  maxOutputTokens: 8192,
                  responseMimeType: 'application/json',
                },
              }),
            });

            if (!stageARes.ok) {
              return { httpError: await buildUpstreamErrorDetails(stageARes, 'Stage A') };
            }

            const stageAData: any = await stageARes.json().catch(() => null);
            const rawStageAText = extractGeminiReplyText(stageAData) || '';
            const stageAStructure = validateStageAStructureEnvelope(rawStageAText, lockedCategory);

            if (!stageAStructure.valid) {
              return {
                stageAStructure,
                stage1FinishReason: stageAData?.candidates?.[0]?.finishReason || '',
                envelope: validateVisionExtractionEnvelope(rawStageAText, lockedCategory, schemaOverride),
                imageParts,
                structureExecuted: true,
                extractionExecuted: false,
              };
            }

            if (
              !stageAStructure.tableFound ||
              stageAStructure.multipleTablesAmbiguous ||
              stageAStructure.categoryAmbiguous ||
              !stageAStructure.detectedCategory
            ) {
              const nonTableEnvelope: VisionEnvelopeValidationResult = {
                valid: true,
                tableFound: stageAStructure.tableFound,
                detectedCategory: stageAStructure.detectedCategory,
                categoryMatchesHint: stageAStructure.categoryMatchesHint,
                categoryAmbiguous: stageAStructure.categoryAmbiguous,
                candidateCategories: stageAStructure.candidateCategories,
                multipleTablesAmbiguous: stageAStructure.multipleTablesAmbiguous,
                detectedHeaders: stageAStructure.detectedHeaders,
                detectedColumnCount: stageAStructure.detectedColumnCount,
                detectedRowCount: 0,
                observedDataRowCount: stageAStructure.observedDataRowCount ?? 0,
                pageRowCounts: stageAStructure.pageRowCounts,
                tablesPerPage: stageAStructure.tablesPerPage,
                ambiguousColumns: stageAStructure.ambiguousColumns,
                scriptDirection: stageAStructure.scriptDirection,
                noTableReason: stageAStructure.noTableReason,
                rows: [],
              };
              return {
                stageAStructure,
                stage1FinishReason: stageAData?.candidates?.[0]?.finishReason || '',
                envelope: nonTableEnvelope,
                imageParts,
                structureExecuted: true,
                extractionExecuted: false,
              };
            }

            // PASS 2 (INDEPENDENT STAGE B): Schema-Aligned Row & Cell Extraction
            const resolvedStageACat = stageAStructure.detectedCategory;
            const activeFields =
              requestedCategory === resolvedStageACat && schemaOverride.length > 0
                ? schemaOverride
                : CATEGORY_SCHEMAS[resolvedStageACat].fields;

            const stageBPrompt = buildStageBPrompt(
              batchImages,
              batchStartPage,
              stageAStructure,
              resolvedStageACat,
              activeFields
            );

            const stageBRes = await fetch(geminiUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ parts: [{ text: stageBPrompt }, ...imageParts] }],
                generationConfig: {
                  temperature: 0.08,
                  maxOutputTokens: 32768,
                  responseMimeType: 'application/json',
                },
              }),
            });

            if (!stageBRes.ok) {
              return { httpError: await buildUpstreamErrorDetails(stageBRes, 'Stage B') };
            }

            const stageBData: any = await stageBRes.json().catch(() => null);
            const stageBFinishReason = stageBData?.candidates?.[0]?.finishReason || '';
            const rawStageBText = extractGeminiReplyText(stageBData) || '';
            const envelope = validateVisionExtractionEnvelope(rawStageBText, resolvedStageACat, schemaOverride);

            // Preserve Stage A metadata if Stage B omitted any structure fields
            if (envelope.valid) {
              if (envelope.detectedHeaders.length === 0) envelope.detectedHeaders = stageAStructure.detectedHeaders;
              if (envelope.detectedColumnCount === 0) envelope.detectedColumnCount = stageAStructure.detectedColumnCount;
              if (envelope.observedDataRowCount === null) envelope.observedDataRowCount = stageAStructure.observedDataRowCount;
              if (envelope.pageRowCounts.length === 0) envelope.pageRowCounts = stageAStructure.pageRowCounts;
              if (envelope.tablesPerPage.length === 0) envelope.tablesPerPage = stageAStructure.tablesPerPage;
              if (envelope.ambiguousColumns.length === 0) envelope.ambiguousColumns = stageAStructure.ambiguousColumns;
            }

            return {
              stageAStructure,
              stage1FinishReason: stageBFinishReason,
              envelope,
              imageParts,
              structureExecuted: true,
              extractionExecuted: envelope.valid && envelope.rows.length > 0,
            };
          }

          // Combined Stage A + Stage B pass (legacy compatibility mode when separateStageA is omitted)
          const promptText = buildBatchPrompts(batchImages, batchStartPage, lockedCategory);
          const stage1Res = await fetch(geminiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: promptText }, ...imageParts] }],
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 32768,
                responseMimeType: 'application/json',
              },
            }),
          });

          if (!stage1Res.ok) {
            return { httpError: await buildUpstreamErrorDetails(stage1Res, 'Stage A+B') };
          }

          const stage1Data: any = await stage1Res.json().catch(() => null);
          const stage1FinishReason = stage1Data?.candidates?.[0]?.finishReason || '';
          const rawStage1Text = extractGeminiReplyText(stage1Data) || '';
          const envelope = validateVisionExtractionEnvelope(rawStage1Text, lockedCategory, schemaOverride);

          return {
            stageAStructure: null as StageAStructureResult | null,
            stage1FinishReason,
            envelope,
            imageParts,
            structureExecuted: envelope.valid,
            extractionExecuted: envelope.valid && envelope.rows.length > 0,
          };
        };

        // Process images in manageable batches when > 2 pages, or retry single-page on MAX_TOKENS truncation (preserving strict page order)
        const batchSize = images.length > 2 ? 2 : images.length;
        const pageChunks: Array<{ startPage: number; imgs: any[] }> = [];
        for (let i = 0; i < images.length; i += batchSize) {
          pageChunks.push({
            startPage: pageOffset + i + 1,
            imgs: images.slice(i, i + batchSize),
          });
        }

        let firstValidEnvelope: VisionEnvelopeValidationResult | null = null;
        let lockedCat: VisionCategory | null = requestedCategory;
        const allProvisionalRows: Record<string, any>[] = [];
        const allDetectedHeaders = new Set<string>();
        const allPageRowCounts: PageRowCount[] = [];
        const allTablesPerPage: Array<{ page: number; tableCount: number }> = [];
        const allColumnMappings: StageAColumnMapping[] = [];
        const allTableRegions: StageATableRegion[] = [];
        const allAmbiguousColumns: AmbiguousColumnNote[] = [];
        const unprocessedPages: number[] = [];
        const batchDiscrepancies: string[] = [];
        const batchCorrections: string[] = [];
        let allObservedDataRowCount = 0;
        let anyObservedCountProvided = false;
        let allBatchesVerified = true;
        let anySecondPassExecuted = false;
        let anyStructureDetected = false;
        let anyDataExtracted = false;
        let anyRowCountDiscrepancy = false;
        const allAffectedPages = new Set<number>();

        for (let chunkIdx = 0; chunkIdx < pageChunks.length; chunkIdx++) {
          const chunk = pageChunks[chunkIdx];
          const batchRes = await runSingleBatch(chunk.imgs, chunk.startPage, lockedCat);

          if ('httpError' in batchRes && batchRes.httpError) {
            if (pageChunks.length === 1) {
              return jsonResponse(
                {
                  error: batchRes.httpError.error,
                  code: batchRes.httpError.code,
                  stage: batchRes.httpError.stage,
                  upstreamStatus: batchRes.httpError.upstreamStatus,
                },
                batchRes.httpError.status
              );
            }
            for (let p = 0; p < chunk.imgs.length; p++) {
              unprocessedPages.push(chunk.startPage + p);
              allAffectedPages.add(chunk.startPage + p);
            }
            allBatchesVerified = false;
            batchDiscrepancies.push(
              `Page(s) ${chunk.startPage}–${chunk.startPage + chunk.imgs.length - 1} non traitée(s) suite à une erreur réseau/service.`
            );
            continue;
          }

          const { stageAStructure, stage1FinishReason, envelope, imageParts, structureExecuted, extractionExecuted } = batchRes;
          if (structureExecuted && envelope.tableFound) anyStructureDetected = true;
          if (extractionExecuted) anyDataExtracted = true;

          // If a multi-page batch truncated due to MAX_TOKENS, insert single-page subchunks IMMEDIATELY next to preserve order
          if (stage1FinishReason === 'MAX_TOKENS' && chunk.imgs.length > 1) {
            const singlePageChunks = chunk.imgs.map((img, subIdx) => ({
              startPage: chunk.startPage + subIdx,
              imgs: [img],
            }));
            pageChunks.splice(chunkIdx + 1, 0, ...singlePageChunks);
            continue;
          }

          if (!envelope.valid) {
            if (pageChunks.length === 1) {
              return jsonResponse(
                {
                  error: envelope.error || "La réponse d'extraction visuelle est invalide.",
                  code: 'INVALID_EXTRACTION_OUTPUT',
                  stage: separateStageA ? 'Stage B' : 'Stage A+B',
                },
                502
              );
            }
            for (let p = 0; p < chunk.imgs.length; p++) {
              unprocessedPages.push(chunk.startPage + p);
              allAffectedPages.add(chunk.startPage + p);
            }
            allBatchesVerified = false;
            batchDiscrepancies.push(
              `Réponse JSON invalide pour la page ${chunk.startPage} ; pages ignorées marquées incomplètes.`
            );
            continue;
          }

          if (!firstValidEnvelope) {
            firstValidEnvelope = envelope;
          }

          if (stageAStructure) {
            allColumnMappings.push(...stageAStructure.columnMappings);
            allTableRegions.push(...stageAStructure.tableRegions);
          }

          // Return early if single chunk finds no table or unresolved ambiguity
          if (
            pageChunks.length === 1 &&
            (!envelope.tableFound ||
              envelope.multipleTablesAmbiguous ||
              (envelope.categoryAmbiguous && envelope.rows.length === 0) ||
              !envelope.detectedCategory)
          ) {
            const earlyManualReview = Boolean(envelope.multipleTablesAmbiguous || envelope.categoryAmbiguous);
            return jsonResponse({
              success: true,
              category: envelope.detectedCategory,
              tableFound: envelope.tableFound,
              detectedCategory: envelope.detectedCategory,
              categoryMatchesHint: envelope.categoryMatchesHint,
              categoryAmbiguous: envelope.categoryAmbiguous,
              candidateCategories: envelope.candidateCategories,
              multipleTablesAmbiguous: envelope.multipleTablesAmbiguous,
              detectedHeaders: envelope.detectedHeaders,
              detectedColumnCount: envelope.detectedColumnCount,
              detectedRowCount: 0,
              observedDataRowCount: 0,
              uploadedPages: images.length,
              pageRowCounts: envelope.pageRowCounts,
              tablesPerPage: envelope.tablesPerPage,
              columnMappings: allColumnMappings,
              tableRegions: allTableRegions,
              ambiguousColumns: envelope.ambiguousColumns,
              scriptDirection: envelope.scriptDirection,
              noTableReason: envelope.noTableReason,
              totalRows: 0,
              rows: [],
              stageStates: {
                structureDetected: Boolean(envelope.tableFound),
                dataExtracted: false,
                independentVerificationCompleted: false,
                manualReviewRequired: earlyManualReview,
              },
              verificationSummary: {
                verified: false,
                secondPassExecuted: false,
                discrepanciesFound: envelope.noTableReason ? [envelope.noTableReason] : [],
                correctionsApplied: [],
                observedDataRowCount: 0,
                pageRowCounts: envelope.pageRowCounts,
                sourceRowManifest: [],
                rowCountDiscrepancy: false,
                affectedPages: [],
                manualReviewRequired: earlyManualReview,
                processingIncomplete: false,
                unprocessedPages: [],
              },
            });
          }

          if (!envelope.tableFound || envelope.rows.length === 0) {
            continue;
          }

          if (!lockedCat && envelope.detectedCategory) {
            lockedCat = envelope.detectedCategory;
          }

          const batchCategory = envelope.detectedCategory || lockedCat || 'patients';
          const activeSchemaFields =
            requestedCategory === batchCategory && schemaOverride.length > 0
              ? schemaOverride
              : CATEGORY_SCHEMAS[batchCategory].fields;

          envelope.detectedHeaders.forEach((h) => allDetectedHeaders.add(h));
          allPageRowCounts.push(...envelope.pageRowCounts);
          allTablesPerPage.push(...envelope.tablesPerPage);
          allAmbiguousColumns.push(...envelope.ambiguousColumns);

          if (stage1FinishReason === 'MAX_TOKENS') {
            allBatchesVerified = false;
            for (let p = 0; p < chunk.imgs.length; p++) {
              allAffectedPages.add(chunk.startPage + p);
            }
            batchDiscrepancies.push(
              `Sortie tronquée détectée (MAX_TOKENS) sur la page ${chunk.startPage} ; révision manuelle requise.`
            );
          }

          // Normalize missing _sourcePage / _sourceRowNumber for single-page batch if needed
          envelope.rows.forEach((r, idx) => {
            if (r._sourcePage === undefined) r._sourcePage = chunk.startPage;
            if (r._sourceRowNumber === undefined) r._sourceRowNumber = idx + 1;
          });

          // STAGE C: Independent Visual Verification against batch images
          let batchRows = envelope.rows;
          let batchObserved = envelope.observedDataRowCount;

          if (batchRows.length > 0) {
            const schemaKeysDesc = activeSchemaFields
              .map((f: any) => `"${f.key}" (${f.labelFr || f.key})`)
              .join(', ');

            const verificationPrompt = `VOUS ÊTES UN AUDITEUR INDÉPENDANT DE CONTRÔLE QUALITÉ (STAGE C) POUR MEDIFLOW DZ.
Inspectez indépendamment les ${chunk.imgs.length} image(s) originale(s) (page(s) ${chunk.startPage} à ${
              chunk.startPage + chunk.imgs.length - 1
            }) et comparez-les à l'extraction JSON provisoire ci-dessous pour le schéma "${batchCategory}".

CLÉS AUTORISÉES : ${schemaKeysDesc}
EN-TÊTES DÉTECTÉS : ${JSON.stringify(envelope.detectedHeaders)}
LIGNES EXTRAITES PROVISOIRES (${batchRows.length} ligne(s)) :
${JSON.stringify(batchRows)}

VÉRIFIEZ IMPÉRATIVEMENT LES 12 CRITÈRES SUIVANTS :
1. COMPTAGE INDÉPENDANT : Comptez vous-même le nombre réel de lignes de données visibles sur chaque page (en excluant en-têtes, titres, totaux, cachets et signatures) et indiquez-le dans "observedDataRowCount" et "pageRowCounts".
2. MANIFESTE DE PROVENANCE : Listez chaque ligne réelle observée dans "sourceRowManifest": [{"page": <numéro>, "row": <index sur page>}], et assurez-vous que chaque élément de "correctedRows" conserve "_sourcePage" et "_sourceRowNumber".
3. AUCUNE OMISSION NI TRONCATURE : Aucune ligne réelle du tableau n'a été oubliée ni tronquée (début, milieu, bas de page), y compris les lignes similaires légitimes ou partiellement illisibles.
4. AUCUN DÉCALAGE DE COLONNE : Aucune valeur n'est décalée vers la gauche ou la droite à cause d'une cellule vide (notamment en RTL arabe ou LTR français).
5. CELLULES VIDES : Chaque cellule vide dans l'image reste "" sans emprunter la colonne voisine.
6. CELLULES MULTI-LIGNES & FUSIONNÉES : Les morceaux d'une cellule sur plusieurs lignes restent regroupés dans la même ligne sans créer de fausse ligne vide.
7. ZÉRO BRUIT HORS TABLEAU : Aucun titre, en-tête répété, total, cachet ou signature n'a fui dans "correctedRows".
8. ZÉRO HALLUCINATION : Aucune valeur manquante n'a été inventée (dates, sexes, montants, montants payés, références, médicaments).
9. FIDÉLITÉ MULTILINGUE & CHIFFRES : Les textes arabes et français ne sont ni traduits ni altérés ; les chiffres ٠-٩ sont convertis en 0-9 dans les dates/téléphones/montants.
10. PONCTUATION INTACTE : La ponctuation interne (":", ".", "/", "-", ",", "()") n'a pas découpé de cellules.
11. CHAMPS DOUTEUX : Toute cellule floue, illisible, coupée ou douteuse est signalée dans "_uncertainFields" (avec valeur "" si illisible).
12. CONDITION STRICTE DE "verified" : Mettez "verified": true UNIQUEMENT si toutes les lignes correspondent exactement aux images, sans écart de comptage ni anomalie non résolue. Sinon mettez "verified": false et détaillez dans "discrepanciesFound".

Répondez UNIQUEMENT en JSON valide :
{
  "verified": boolean,
  "observedDataRowCount": number,
  "pageRowCounts": [{"page": ${chunk.startPage}, "dataRows": number}],
  "sourceRowManifest": [{"page": ${chunk.startPage}, "row": 1}],
  "discrepanciesFound": string[],
  "correctionsApplied": string[],
  "correctedRows": [ ... ]
}`;

            try {
              const stage2Res = await fetch(geminiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  contents: [{ parts: [{ text: verificationPrompt }, ...imageParts] }],
                  generationConfig: {
                    temperature: 0.05,
                    maxOutputTokens: 32768,
                    responseMimeType: 'application/json',
                  },
                }),
              });

              if (stage2Res.ok) {
                const stage2Data: any = await stage2Res.json().catch(() => null);
                const rawStage2Text = extractGeminiReplyText(stage2Data) || '';
                const verifiedCheck = validateVerificationResponseJson(rawStage2Text, activeSchemaFields);
                anySecondPassExecuted = true;

                const reconciled = reconcileStageCVerification(
                  batchRows,
                  verifiedCheck,
                  envelope.observedDataRowCount,
                  envelope.pageRowCounts
                );

                batchRows = reconciled.rows;
                if (reconciled.observedDataRowCount !== null) {
                  batchObserved = reconciled.observedDataRowCount;
                }
                if (!reconciled.verified) {
                  allBatchesVerified = false;
                }
                if (reconciled.rowCountDiscrepancy) {
                  anyRowCountDiscrepancy = true;
                }
                reconciled.affectedPages.forEach((p) => allAffectedPages.add(p));
                batchDiscrepancies.push(...reconciled.discrepanciesFound);
                batchCorrections.push(...reconciled.correctionsApplied);
              } else {
                allBatchesVerified = false;
                batchDiscrepancies.push(
                  `La passe de vérification secondaire a échoué (HTTP ${stage2Res.status}) pour la page ${chunk.startPage}.`
                );
              }
            } catch {
              allBatchesVerified = false;
              batchDiscrepancies.push(
                'La passe de vérification secondaire a expiré ; veuillez vérifier manuellement les lignes extraites.'
              );
            }
          }

          if (batchObserved !== null) {
            anyObservedCountProvided = true;
            allObservedDataRowCount += batchObserved;
          } else {
            allObservedDataRowCount += batchRows.length;
          }
          allProvisionalRows.push(...batchRows);
        }

        if (!firstValidEnvelope) {
          return jsonResponse(
            {
              error: "Aucune page n'a pu être analysée avec succès.",
              code: 'EXTRACTION_FAILED',
              stage: separateStageA ? 'Stage B' : 'Stage A+B',
            },
            502
          );
        }

        const resolvedCategory = lockedCat || firstValidEnvelope.detectedCategory || 'patients';
        const finalObservedCount = anyObservedCountProvided
          ? allObservedDataRowCount
          : allProvisionalRows.length;

        if (finalObservedCount !== allProvisionalRows.length) {
          anyRowCountDiscrepancy = true;
          allBatchesVerified = false;
          batchDiscrepancies.push(
            `Écart global du nombre de lignes : ${finalObservedCount} ligne(s) observée(s) contre ${allProvisionalRows.length} extraite(s).`
          );
        }

        const processingIncomplete = unprocessedPages.length > 0;
        if (processingIncomplete || allAmbiguousColumns.length > 0) {
          allBatchesVerified = false;
        }

        const finalManualReviewRequired =
          !anySecondPassExecuted ||
          !allBatchesVerified ||
          anyRowCountDiscrepancy ||
          processingIncomplete ||
          allAmbiguousColumns.length > 0;

        const verificationSummary = {
          verified: anySecondPassExecuted && allBatchesVerified && !anyRowCountDiscrepancy && !processingIncomplete,
          secondPassExecuted: anySecondPassExecuted,
          discrepanciesFound: Array.from(new Set(batchDiscrepancies)),
          correctionsApplied: Array.from(new Set(batchCorrections)),
          observedDataRowCount: finalObservedCount,
          pageRowCounts: allPageRowCounts,
          sourceRowManifest: allProvisionalRows
            .filter((r) => typeof r._sourcePage === 'number' && typeof r._sourceRowNumber === 'number')
            .map((r) => ({ page: r._sourcePage, row: r._sourceRowNumber })),
          rowCountDiscrepancy: anyRowCountDiscrepancy,
          affectedPages: Array.from(allAffectedPages).sort((a, b) => a - b),
          manualReviewRequired: finalManualReviewRequired,
          processingIncomplete,
          unprocessedPages,
        };

        const stageStates = {
          structureDetected: anyStructureDetected || firstValidEnvelope.tableFound,
          dataExtracted: anyDataExtracted || allProvisionalRows.length > 0,
          independentVerificationCompleted: anySecondPassExecuted,
          manualReviewRequired: finalManualReviewRequired,
        };

        return jsonResponse({
          success: true,
          category: resolvedCategory,
          tableFound: firstValidEnvelope.tableFound && allProvisionalRows.length > 0,
          detectedCategory: resolvedCategory,
          categoryMatchesHint: firstValidEnvelope.categoryMatchesHint,
          categoryAmbiguous: firstValidEnvelope.categoryAmbiguous,
          candidateCategories: firstValidEnvelope.candidateCategories,
          multipleTablesAmbiguous: firstValidEnvelope.multipleTablesAmbiguous,
          detectedHeaders:
            allDetectedHeaders.size > 0
              ? Array.from(allDetectedHeaders)
              : firstValidEnvelope.detectedHeaders,
          detectedColumnCount: firstValidEnvelope.detectedColumnCount,
          detectedRowCount: allProvisionalRows.length,
          observedDataRowCount: finalObservedCount,
          uploadedPages: images.length,
          pageRowCounts: allPageRowCounts,
          tablesPerPage: allTablesPerPage,
          columnMappings: allColumnMappings,
          tableRegions: allTableRegions,
          ambiguousColumns: allAmbiguousColumns,
          scriptDirection: firstValidEnvelope.scriptDirection,
          noTableReason: firstValidEnvelope.noTableReason,
          totalRows: allProvisionalRows.length,
          rows: allProvisionalRows,
          stageStates,
          verificationSummary,
        });
      } catch {
        return jsonResponse(
          {
            error: "Erreur interne lors de l'analyse visuelle.",
            code: 'INTERNAL_ERROR',
          },
          500
        );
      }
    }

    return jsonResponse({ error: 'Endpoint not found.', code: 'NOT_FOUND' }, 404);
  },
};
