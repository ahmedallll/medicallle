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

function sanitizeExtractedRowsArray(
  candidateArray: any[],
  schemaFields: Array<{ key: string }>
): Record<string, any>[] {
  const allowedKeys = new Set(
    Array.isArray(schemaFields) && schemaFields.length > 0
      ? schemaFields.map((f) => String(f.key))
      : []
  );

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

    if (typeof item._sourcePage === 'number' && Number.isFinite(item._sourcePage)) {
      cleanRow._sourcePage = item._sourcePage;
    }
    if (typeof item._sourceRowNumber === 'number' && Number.isFinite(item._sourceRowNumber)) {
      cleanRow._sourceRowNumber = item._sourceRowNumber;
    }

    if (hasNonEmptyField || (cleanRow._uncertainFields && cleanRow._uncertainFields.length > 0)) {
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
  schemaFields: Array<{ key: string }>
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
  schemaOverride?: Array<{ key: string }>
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
    scriptDirection,
    noTableReason:
      sanitizedRows.length === 0
        ? noTableReason || "Aucune ligne de données valide n'a pu être extraite du tableau."
        : noTableReason,
    rows: sanitizedRows,
  };
}

/**
 * Validates Stage C independent verification pass JSON output.
 */
export function validateVerificationResponseJson(
  rawJsonText: string,
  schemaFields: Array<{ key: string }>
): {
  valid: boolean;
  verified: boolean;
  discrepanciesFound: string[];
  correctionsApplied: string[];
  rows: Record<string, any>[];
} {
  const parsed = parseRawJsonSafely(rawJsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      verified: false,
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

  return {
    valid: true,
    verified: typeof parsed.verified === 'boolean' ? parsed.verified : true,
    discrepanciesFound,
    correctionsApplied,
    rows,
  };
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

        const categoryInstruction = requestedCategory
          ? `CATÉGORIE ATTENDUE PAR L'UTILISATEUR : "${requestedCategory}" (${CATEGORY_SCHEMAS[requestedCategory].labelFr}).
- Vérifiez d'abord si le tableau visible correspond bien à "${requestedCategory}".
- Si le tableau correspond clairement à "${requestedCategory}", extrayez selon son schéma et mettez "categoryMatchesHint": true, "detectedCategory": "${requestedCategory}".
- Si l'image montre clairement une AUTRE catégorie médicale parmi les 8 autorisées, indiquez la vraie catégorie dans "detectedCategory", mettez "categoryMatchesHint": false, et extrayez avec les colonnes du schéma de cette vraie catégorie (ou marquez "categoryAmbiguous": true avec "candidateCategories" si c'est ambigu).`
          : `MODE DÉTECTION AUTOMATIQUE DE CATÉGORIE :
- L'utilisateur n'a pas imposé de catégorie. Identifiez la catégorie exacte du tableau parmi les 8 catégories ci-dessous en analysant ses en-têtes visuels et le contenu des colonnes.
- Si le tableau correspond clairement à une catégorie, renseignez "detectedCategory" avec son identifiant exact et "categoryAmbiguous": false.
- Si le tableau est réellement ambigu entre 2+ catégories (ex: paiements vs actes), mettez "categoryAmbiguous": true, listez "candidateCategories", expliquez dans "noTableReason" et renvoyez "rows": [].`;

        const stageABPrompt = `VOUS ÊTES UN MOTEUR D'EXTRACTION DE TABLEAUX MÉDICAUX DE HAUTE PRÉCISION POUR MEDIFLOW DZ (ALGÉRIE).
Pages fournies : ${images.length} image(s) ordonnées séquentiellement.

SCHÉMAS MÉDICAUX AUTORISÉS (8 CATÉGORIES) :
${allSchemasDescription}

${categoryInstruction}

ÉTAPE A — RECONNAISSANCE VISUELLE DU TABLEAU AVANT TOUTE EXTRACTION :
1. Inspectez visuellement l'image EN PREMIER : repérez les bordures, lignes horizontales/verticales, alignement strict des colonnes et l'en-tête de colonnes.
2. N'extrayez JAMAIS le texte hors tableau :
   - Ignorez logos, noms de clinique/cabinet, coordonnées du médecin, titres du document, paragraphes libres, encadrés de statistiques/totaux ("Total", "Hommes/Femmes", "المجموع"), numéros de page ("Page 1/2"), cachets, tampons et signatures.
3. Si AUCUN véritable tableau de données médicales n'est visible (photo floue/hors sujet, texte narratif sans tableau, ordonnance sans liste structurée, page blanche) :
   - Renvoyez obligatoirement "tableFound": false, "rows": [], et expliquez pourquoi dans "noTableReason". N'INVENTEZ JAMAIS DE LIGNES.
4. Si l'image contient PLUSIEURS tableaux distincts de natures différentes qui ne doivent pas être fusionnés :
   - Renvoyez "tableFound": true, "multipleTablesAmbiguous": true, "rows": [], listez "candidateCategories" et expliquez l'ambiguïté dans "noTableReason".
   - Exception : s'il s'agit du MÊME tableau continuant sur plusieurs pages (${images.length} images), fusionnez toutes les pages dans l'ordre exact des pages et lignes, en supprimant uniquement les en-têtes répétés en haut de page suivante (SANS supprimer de vrais enregistrements légitimes).

ÉTAPE B — RECONSTRUCTION LIGNE PAR LIGNE & CELLULE PAR CELLULE :
1. Respectez STRICTEMENT les frontières visuelles des colonnes (de gauche à droite en LTR, ou de droite à gauche en RTL arabe) selon l'alignement réel de l'en-tête et des bordures.
2. PRÉSERVATION DES CELLULES VIDES : si une cellule au milieu d'une ligne est vide ou barrée d'un tiret "-", mettez "" pour sa colonne correspondante et NE DÉCALEZ JAMAIS les valeurs des colonnes suivantes vers la gauche !
3. CELLULES MULTI-LIGNES & FUSIONNÉES : si le texte d'une cellule s'enroule sur 2 ou 3 lignes visuelles dans une même ligne du tableau, concaténez ces morceaux par un seul espace dans LA MÊME cellule. Ne créez JAMAIS de fausse ligne supplémentaire.
4. INTERDICTION DE DÉCOUPER SUR LA PONCTUATION : ne séparez JAMAIS une cellule à cause des caractères ":", ".", "/", "-", ",", ou "()". Exemples : "Douleurs thoraciques : depuis 3 jours", "09:30", "12/05/2026", "0550-12-34-56", "1.500 DA" doivent rester intacts dans leur colonne.
5. LANGUES & CHIFFRES (FRANÇAIS, ARABE, ANGLAIS) :
   - Préservez fidèlement l'écriture arabe et française SANS traduire les noms, motifs, diagnostics ou médicaments d'une langue à l'autre.
   - Convertissez uniquement les chiffres arabes orientaux (٠١٢٣٤٥٦٧٨٩) en chiffres occidentaux (0123456789) dans les dates, heures, téléphones, âges et montants.
   - Normalisez les dates complètes lisibles au format YYYY-MM-DD (sinon laissez la valeur exacte lue ou "" si illisible et signalez dans _uncertainFields).
   - La colonne d'index visuel ("N°", "رقم" : 1, 2, 3...) sert uniquement d'ordre : ne l'utilisez JAMAIS comme référence patient ou nom.
6. CONFIANCE & ANTI-HALLUCINATION :
   - N'inventez JAMAIS de date ("1990-01-01"), de sexe ("M"), de montant ("2000"), de médicament ou de diagnostic manquant.
   - Si une cellule est illisible, floue, masquée par un tampon ou coupée au bord : laissez sa valeur à "" ET ajoutez exactement le nom de sa clé dans "_uncertainFields": ["nomChamp"].
   - Si une cellule contient une valeur partiellement lisible ou douteuse : ajoutez aussi cette clé dans "_uncertainFields".
   - Ajoutez "_sourcePage" (numéro de page à partir de 1) et "_sourceRowNumber" (numéro de ligne à partir de 1) sur chaque objet ligne.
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
  "scriptDirection": "ltr" | "rtl" | "mixed",
  "noTableReason": string,
  "rows": [
    {
      "...clés du schéma de detectedCategory...": "...",
      "_uncertainFields": ["..."],
      "_sourcePage": 1,
      "_sourceRowNumber": 1
    }
  ]
}`;

        const imageParts: any[] = [];
        for (const img of images) {
          imageParts.push({
            inlineData: {
              mimeType: String(img.type || 'image/png').trim().toLowerCase(),
              data: img.base64,
            },
          });
        }

        const modelName = (env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelName
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        // PASS 1: Stage A (Table Detection & Categorization) + Stage B (Structured Extraction)
        const stage1Res = await fetch(geminiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: stageABPrompt }, ...imageParts] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: 'application/json',
            },
          }),
        });

        if (!stage1Res.ok) {
          const status = stage1Res.status === 429 ? 429 : 502;
          return jsonResponse(
            {
              error:
                status === 429
                  ? "Le quota du service d'analyse visuelle est temporairement atteint."
                  : "Le service d'analyse visuelle n'a pas pu traiter l'image.",
              code: status === 429 ? 'UPSTREAM_RATE_LIMITED' : 'UPSTREAM_ERROR',
            },
            status
          );
        }

        const stage1Data: any = await stage1Res.json().catch(() => null);
        const rawStage1Text = extractGeminiReplyText(stage1Data) || '';
        const envelope = validateVisionExtractionEnvelope(rawStage1Text, requestedCategory, schemaOverride);

        if (!envelope.valid) {
          return jsonResponse(
            {
              error: envelope.error || "La réponse d'extraction visuelle est invalide.",
              code: 'INVALID_EXTRACTION_OUTPUT',
            },
            502
          );
        }

        // Return early (without hallucinating rows or running verification) if no table or unresolved ambiguity
        if (
          !envelope.tableFound ||
          envelope.multipleTablesAmbiguous ||
          (envelope.categoryAmbiguous && envelope.rows.length === 0) ||
          !envelope.detectedCategory
        ) {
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
            scriptDirection: envelope.scriptDirection,
            noTableReason: envelope.noTableReason,
            totalRows: 0,
            rows: [],
            verificationSummary: {
              verified: true,
              secondPassExecuted: false,
              discrepanciesFound: [],
              correctionsApplied: [],
            },
          });
        }

        const resolvedCategory = envelope.detectedCategory;
        const activeSchemaFields =
          requestedCategory === resolvedCategory && schemaOverride.length > 0
            ? schemaOverride
            : CATEGORY_SCHEMAS[resolvedCategory].fields;

        let finalRows = envelope.rows;
        const verificationSummary = {
          verified: false,
          secondPassExecuted: false,
          discrepanciesFound: [] as string[],
          correctionsApplied: [] as string[],
        };

        // PASS 2: Stage C Independent Verification against original images
        if (finalRows.length > 0) {
          const schemaKeysDesc = activeSchemaFields
            .map((f: any) => `"${f.key}" (${f.labelFr || f.key})`)
            .join(', ');

          const verificationPrompt = `VOUS ÊTES UN AUDITEUR INDÉPENDANT DE CONTRÔLE QUALITÉ POUR MEDIFLOW DZ.
Comparez directement l'extraction JSON provisoire ci-dessous aux ${images.length} image(s) originale(s) fournies pour le schéma "${resolvedCategory}".

CLÉS AUTORISÉES : ${schemaKeysDesc}
EN-TÊTES DÉTECTÉS : ${JSON.stringify(envelope.detectedHeaders)}
LIGNES EXTRAITES PROVISOIRES (${finalRows.length} ligne(s)) :
${JSON.stringify(finalRows)}

VÉRIFIEZ IMPÉRATIVEMENT LES 10 CRITÈRES SUIVANTS :
1. Aucune ligne réelle du tableau n'a été oubliée ni tronquée (vérifiez le début, le milieu et le bas de chaque page).
2. Aucune valeur n'est décalée vers la gauche ou la droite à cause d'une cellule vide (notamment en sens RTL arabe ou LTR français).
3. Chaque cellule vide dans l'image reste "" sans emprunter la colonne voisine.
4. Les cellules sur plusieurs lignes (texte enveloppé) et cellules fusionnées restent regroupées dans la même ligne sans créer de fausse ligne vide.
5. Aucun titre, en-tête répété, encadré statistique/total, cachet ou signature n'a fui dans "rows".
6. Aucune valeur manquante n'a été inventée ou corrigée silencieusement (dates, sexes, montants, références, médicaments).
7. Les caractères arabes et français sont fidèlement reproduits sans traduction ni altération, et les chiffres ٠-٩ sont convertis en 0-9 dans les champs numériques/dates/téléphones.
8. La ponctuation interne (":", ".", "/", "-", ",", "()") n'a pas découpé de cellules à tort.
9. Toute cellule floue, illisible, coupée ou douteuse est signalée dans "_uncertainFields" (avec valeur "" si illisible).
10. Le nombre final de lignes dans "correctedRows" correspond exactement au nombre réel de lignes de données du tableau.

Si tout est exact, renvoyez exactement les mêmes lignes. Si vous constatez un écart, corrigez "correctedRows" et décrivez-le dans "discrepanciesFound" / "correctionsApplied". En cas de doute réel entre deux lectures, laissez le champ à "" et ajoutez-le dans "_uncertainFields".

Répondez UNIQUEMENT en JSON valide :
{
  "verified": boolean,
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
                  responseMimeType: 'application/json',
                },
              }),
            });

            if (stage2Res.ok) {
              const stage2Data: any = await stage2Res.json().catch(() => null);
              const rawStage2Text = extractGeminiReplyText(stage2Data) || '';
              const verifiedCheck = validateVerificationResponseJson(rawStage2Text, activeSchemaFields);
              if (verifiedCheck.valid && verifiedCheck.rows.length > 0) {
                finalRows = verifiedCheck.rows;
                verificationSummary.verified = verifiedCheck.verified;
                verificationSummary.secondPassExecuted = true;
                verificationSummary.discrepanciesFound = verifiedCheck.discrepanciesFound;
                verificationSummary.correctionsApplied = verifiedCheck.correctionsApplied;
              }
            }
          } catch {
            // Transient verification failure falls back cleanly to verified Stage B output
            verificationSummary.discrepanciesFound.push(
              'La passe de vérification secondaire a expiré ; veuillez vérifier manuellement les lignes extraites.'
            );
          }
        }

        return jsonResponse({
          success: true,
          category: resolvedCategory,
          tableFound: envelope.tableFound,
          detectedCategory: resolvedCategory,
          categoryMatchesHint: envelope.categoryMatchesHint,
          categoryAmbiguous: envelope.categoryAmbiguous,
          candidateCategories: envelope.candidateCategories,
          multipleTablesAmbiguous: envelope.multipleTablesAmbiguous,
          detectedHeaders: envelope.detectedHeaders,
          detectedColumnCount: envelope.detectedColumnCount,
          detectedRowCount: finalRows.length,
          scriptDirection: envelope.scriptDirection,
          noTableReason: envelope.noTableReason,
          totalRows: finalRows.length,
          rows: finalRows,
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
