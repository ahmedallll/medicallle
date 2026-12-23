/**
 * MediFlow DZ — Cloudflare Worker AI & Multimodal Vision Backend
 * Uses the Gemini Interactions API via ./geminiAdapter.ts (zero legacy generateContent calls).
 *
 * Endpoints:
 *  1. POST /chat           - Medical administrative conversation, clinic analytics & guidance
 *  2. POST /vision/analyze - 3-stage multimodal vision extraction (Stage A structure, Stage B cells, Stage C verify)
 *  3. POST /vision/ask     - Ask a question about attached image(s) (FR / AR / Darija / EN, non-diagnostic)
 *
 * Deployment:
 *  wrangler deploy
 *  wrangler secret put GEMINI_API_KEY
 */

import {
  DEFAULT_MODELS,
  GeminiEnvConfig,
  GeminiStageDiagnostics,
  InteractionsContentBlock,
  callGeminiInteraction,
  extractInteractionsText,
  normalizeThinkingLevelForModel,
  resolveModelName,
} from './geminiAdapter';

export { extractInteractionsText, normalizeThinkingLevelForModel };

export type ThinkingMode = 'rapide' | 'approfondi' | 'maximum';

export interface Env extends GeminiEnvConfig {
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
  MAX_CHAT_BODY_BYTES: 128 * 1024,
  MAX_VISION_BODY_BYTES: 20 * 1024 * 1024,
  MAX_MESSAGE_LENGTH: 8000,
  MAX_HISTORY_ITEMS: 12,
  MAX_HISTORY_ITEM_LENGTH: 4000,
  MAX_IMAGES_COUNT: 24, // Supports up to 10 full pages + enlarged overlapping region crops
  MAX_SINGLE_IMAGE_BASE64_LENGTH: 14 * 1024 * 1024,
  MAX_TOTAL_IMAGES_BASE64_LENGTH: 20 * 1024 * 1024,
  DEFAULT_RATE_LIMIT_MAX: 30,
  DEFAULT_RATE_LIMIT_WINDOW_MS: 60 * 1000,
};

export const DEFAULT_THINKING_BUDGETS: Record<ThinkingMode, number> = {
  rapide: 0,
  approfondi: 2048,
  maximum: 24576,
};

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
 * Resolves model-appropriate thinking configuration.
 * - For Gemini 4 / Gemini Helium / Gemini 3 models, returns thinkingLevel (Interactions API compliant).
 * - Preserves thinkingBudget field for legacy unit test compatibility on 2.5 model names.
 */
export function resolveThinkingConfig(
  modelName: string,
  mode: ThinkingMode,
  env: Env = {}
): {
  thinkingConfig: Record<string, any>;
  thinkingLevel: 'minimal' | 'low' | 'medium' | 'high';
  maxOutputTokens: number;
} {
  const normalizedModel = (modelName || DEFAULT_MODELS.CHAT).trim().toLowerCase();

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

  const levelMap: Record<ThinkingMode, 'low' | 'medium' | 'high'> = {
    rapide: 'low',
    approfondi: 'medium',
    maximum: 'high',
  };
  const thinkingLevel = normalizeThinkingLevelForModel(normalizedModel, levelMap[mode]);

  if (
    normalizedModel.startsWith('gemini-3') ||
    normalizedModel.startsWith('gemini-4') ||
    normalizedModel.startsWith('gemini-helium')
  ) {
    return {
      thinkingConfig: {
        thinkingLevel: thinkingLevel.toUpperCase(),
        thinking_level: thinkingLevel,
      },
      thinkingLevel,
      maxOutputTokens: mode === 'rapide' ? 1024 : mode === 'approfondi' ? 2048 : 4096,
    };
  }

  return {
    thinkingConfig: {
      thinkingBudget: budgets[mode],
    },
    thinkingLevel,
    maxOutputTokens: mode === 'rapide' ? 1024 : mode === 'approfondi' ? 2048 : 4096,
  };
}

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
- Si une donnée est absente ou incomplète dans le contexte, signalez-le explicitement. N'inventez JAMAIS de statistiques, de dossiers patients ou d'historiques.
- N'affirmez JAMAIS avoir accédé à un dossier patient nominatif, modifié un rendez-vous, créé une ordonnance ou exécuté une action dans la base de données, sauf si cette opération a réellement été effectuée.
- N'exposez jamais votre raisonnement interne privé (chain-of-thought) ; présentez uniquement les conclusions, explications, calculs pertinents et limites éventuelles.

${modeGuidance}

SUPPORT MULTILINGUE (FRANÇAIS, ARABE, DARIJA ALGÉRIENNE, ANGLAIS) :
- Répondez toujours dans la langue utilisée par l'utilisateur (français, arabe standard, darija algérienne ou anglais).
- Pour les questions mixtes (arabe/français ou darija/français), répondez naturellement dans la langue dominante choisie par l'utilisateur.

SÉCURITÉ MÉDICALE ET DÉONTOLOGIE :
- N'inventez JAMAIS un diagnostic médical pour un patient.
- Ne prescrivez JAMAIS un traitement comme si vous étiez le médecin traitant responsable.
- Ne fabriquez JAMAIS de posologies, dosages ou contre-indications médicamenteuses.
- Indiquez clairement toute incertitude, renvoyez vers les sources officielles (ex: ministère algérien de la Santé) lorsque pertinent, et rappelez que toute décision clinique relève de la responsabilité du médecin praticien.`;
}

export function buildVisualQuestionSystemInstruction(): string {
  return `Vous êtes l'assistant d'analyse visuelle de MediFlow DZ (logiciel de gestion de cabinet médical en Algérie).
L'utilisateur vous envoie une ou plusieurs images accompagnées d'une question (mode question libre, PAS d'extraction de tableau forcée).

RÈGLES DE RÉPONSE :
- Répondez précisément à la question en vous appuyant UNIQUEMENT sur ce qui est réellement lisible dans l'image.
- Supportez le français, l'arabe standard, la darija algérienne et l'anglais : répondez dans la langue de la question.
- Préservez exactement le texte, les nombres, les dates, les unités et les noms lisibles. Si une zone est floue, coupée, masquée ou illisible, dites-le clairement sans deviner.
- N'inventez jamais de texte, de valeurs de laboratoire, de posologies ni de données absentes.

SÉCURITÉ MÉDICALE STRICTE :
- Ne posez JAMAIS de diagnostic médical définitif.
- Ne prescrivez JAMAIS de traitement ni de modification de posologie.
- Pour toute image clinique, ordonnance ou résultat d'analyse, rappelez brièvement que toute interprétation et décision clinique doivent être confirmées par un médecin qualifié.
- N'exposez jamais de raisonnement interne privé.`;
}

export function sanitizeConversationHistory(
  rawHistory: unknown,
  currentMessage: string
): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  if (!Array.isArray(rawHistory)) return [];

  const sanitized: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];
  const trimmedCurrent = (currentMessage || '').trim();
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
 * Formats stateless multi-turn chat history + current question into a single Interactions API input string.
 */
function buildChatInteractionInput(
  history: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }>,
  currentMessage: string
): string {
  if (history.length === 0) return currentMessage;
  const transcript = history
    .map((h) => `${h.role === 'user' ? 'Utilisateur' : 'Assistant'}: ${h.parts[0]?.text || ''}`)
    .join('\n\n');
  return `HISTORIQUE RÉCENT DE LA CONVERSATION :\n${transcript}\n\nNOUVELLE DEMANDE :\n${currentMessage}`;
}

/**
 * Extracts only non-thought visible text from either:
 * - Gemini Interactions API responses (`steps` / `output_text`)
 * - Legacy candidate responses (`candidates[0].content.parts`, retained only for pure unit test compatibility)
 */
export function extractGeminiReplyText(geminiData: any): string {
  const interactionsText = extractInteractionsText(geminiData);
  if (interactionsText) return interactionsText;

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
        const strVal = String(val).replace(/\s*\r?\n\s*/g, ' ').replace(/\s{2,}/g, ' ').trim();
        cleanRow[key] = strVal;
        if (strVal !== '') hasNonEmptyField = true;
      } else {
        cleanRow[key] = '';
      }
    }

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
    if (typeof item._sourceRegion === 'string' && item._sourceRegion.trim()) {
      cleanRow._sourceRegion = item._sourceRegion.trim().slice(0, 64);
    }
    if (item._fieldConfidence && typeof item._fieldConfidence === 'object' && !Array.isArray(item._fieldConfidence)) {
      const cleanConf: Record<string, string> = {};
      for (const [k, v] of Object.entries(item._fieldConfidence)) {
        if ((allowedKeys.size === 0 || allowedKeys.has(k)) && typeof v === 'string') {
          const norm = v.trim().toLowerCase();
          if (norm === 'high' || norm === 'medium' || norm === 'low') {
            cleanConf[k] = norm;
          }
        }
      }
      if (Object.keys(cleanConf).length > 0) {
        cleanRow._fieldConfidence = cleanConf;
      }
    }
    cleanRow._extractionMethod = 'remote_ai';

    if (hasNonEmptyField || (cleanRow._uncertainFields && cleanRow._uncertainFields.length > 0)) {
      validRows.push(cleanRow);
    }
  }

  return validRows;
}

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
  expectedRowCount: number;
  scriptDirection: 'ltr' | 'rtl' | 'mixed';
  hasRepeatedHeaders: boolean;
  hasMergedCells: boolean;
  hasEmptyCells: boolean;
  ignoredNonTableElements: string[];
  pageRowCounts: Array<{ pageIndex: number; rowCount: number }>;
  noTableReason: string;
  error?: string;
}

/**
 * Validates Stage A structural recognition output (layout & structure only — no cell values).
 */
export function validateStageAStructureJson(
  rawJsonText: string,
  requestedCategory: VisionCategory | null
): StageAStructureResult {
  const emptyErr = (error: string): StageAStructureResult => ({
    valid: false,
    tableFound: false,
    detectedCategory: requestedCategory,
    categoryMatchesHint: true,
    categoryAmbiguous: false,
    candidateCategories: [],
    multipleTablesAmbiguous: false,
    detectedHeaders: [],
    detectedColumnCount: 0,
    expectedRowCount: 0,
    scriptDirection: 'ltr',
    hasRepeatedHeaders: false,
    hasMergedCells: false,
    hasEmptyCells: false,
    ignoredNonTableElements: [],
    pageRowCounts: [],
    noTableReason: '',
    error,
  });

  const parsed = parseRawJsonSafely(rawJsonText);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyErr('Structure JSON Stage A invalide.');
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

  const detectedColumnCount =
    typeof parsed.detectedColumnCount === 'number' && Number.isFinite(parsed.detectedColumnCount)
      ? Math.max(0, Math.round(parsed.detectedColumnCount))
      : detectedHeaders.length;

  const expectedRowCount =
    typeof parsed.expectedRowCount === 'number' && Number.isFinite(parsed.expectedRowCount)
      ? Math.max(0, Math.round(parsed.expectedRowCount))
      : typeof parsed.detectedRowCount === 'number' && Number.isFinite(parsed.detectedRowCount)
      ? Math.max(0, Math.round(parsed.detectedRowCount))
      : 0;

  const scriptDirRaw = String(parsed.scriptDirection || '').toLowerCase();
  const scriptDirection: 'ltr' | 'rtl' | 'mixed' =
    scriptDirRaw === 'rtl' || scriptDirRaw === 'mixed' ? scriptDirRaw : 'ltr';

  const pageRowCounts = Array.isArray(parsed.pageRowCounts)
    ? parsed.pageRowCounts
        .filter((p: any) => p && typeof p.pageIndex === 'number' && typeof p.rowCount === 'number')
        .map((p: any) => ({
          pageIndex: Math.max(1, Math.round(p.pageIndex)),
          rowCount: Math.max(0, Math.round(p.rowCount)),
        }))
    : [];

  const ignoredNonTableElements = Array.isArray(parsed.ignoredNonTableElements)
    ? parsed.ignoredNonTableElements
        .filter((x: any) => typeof x === 'string')
        .map((x: string) => x.trim())
        .filter(Boolean)
        .slice(0, 20)
    : [];

  const tableFound = Boolean(parsed.tableFound);
  const multipleTablesAmbiguous = Boolean(parsed.multipleTablesAmbiguous);
  const categoryAmbiguous = Boolean(parsed.categoryAmbiguous);
  const categoryMatchesHint =
    requestedCategory === null
      ? true
      : typeof parsed.categoryMatchesHint === 'boolean'
      ? parsed.categoryMatchesHint
      : !detectedCategory || detectedCategory === requestedCategory;

  const noTableReason = typeof parsed.noTableReason === 'string' ? parsed.noTableReason.trim() : '';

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
    expectedRowCount,
    scriptDirection,
    hasRepeatedHeaders: Boolean(parsed.hasRepeatedHeaders),
    hasMergedCells: Boolean(parsed.hasMergedCells),
    hasEmptyCells: Boolean(parsed.hasEmptyCells),
    ignoredNonTableElements,
    pageRowCounts,
    noTableReason:
      noTableReason ||
      (!tableFound
        ? "Aucun tableau médical structuré n'a été détecté sur cette image."
        : multipleTablesAmbiguous
        ? 'Plusieurs tableaux distincts ont été détectés sur cette image.'
        : categoryAmbiguous && !detectedCategory
        ? 'La catégorie du tableau est ambiguë et nécessite votre confirmation.'
        : ''),
  };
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
    verified: typeof parsed.verified === 'boolean' ? parsed.verified : false,
    discrepanciesFound,
    correctionsApplied,
    rows,
  };
}

function buildRowContentFingerprint(row: Record<string, any>): string {
  const pairs = Object.keys(row)
    .filter((k) => !k.startsWith('_'))
    .sort()
    .map((k) => `${k}:${String(row[k] ?? '').trim().toLowerCase()}`);
  return pairs.join('|');
}

/**
 * Safe reconciliation between Stage B rows and Stage C verified rows.
 * - Rejects silent row drops (unless explicitly justified as overlap/header cleanup in correctionsApplied).
 * - Rejects accidental duplicate provenance insertions.
 * - Falls back to Stage B rows with verified=false whenever Stage C output is unsafe.
 */
export function reconcileStageBAndStageC(params: {
  stageBRows: Record<string, any>[];
  stageC: {
    valid: boolean;
    verified: boolean;
    discrepanciesFound: string[];
    correctionsApplied: string[];
    rows: Record<string, any>[];
  };
  expectedRowCount?: number;
}): {
  rows: Record<string, any>[];
  verified: boolean;
  reconciliationSafe: boolean;
  discrepanciesFound: string[];
  correctionsApplied: string[];
} {
  const { stageBRows, stageC, expectedRowCount } = params;
  const discrepancies = [...stageC.discrepanciesFound];
  const corrections = [...stageC.correctionsApplied];

  if (!stageC.valid || stageC.rows.length === 0) {
    discrepancies.push(
      'La passe de vérification (Stage C) est invalide ou vide ; les lignes Stage B ont été conservées pour revue manuelle.'
    );
    return {
      rows: stageBRows,
      verified: false,
      reconciliationSafe: false,
      discrepanciesFound: discrepancies,
      correctionsApplied: corrections,
    };
  }

  // Check for silent row drops compared to Stage B
  const mentionsDropJustification = corrections.some((c) =>
    /doublon|duplicate|chevauchement|overlap|en-tête|header|total|footer|signature|fausse ligne|non-table/i.test(c)
  );
  if (stageC.rows.length < stageBRows.length && !mentionsDropJustification) {
    discrepancies.push(
      `Stage C a réduit le nombre de lignes (${stageBRows.length} → ${stageC.rows.length}) sans justification ; les lignes Stage B ont été conservées.`
    );
    return {
      rows: stageBRows,
      verified: false,
      reconciliationSafe: false,
      discrepanciesFound: discrepancies,
      correctionsApplied: corrections,
    };
  }

  // Check for severe unexplained row drop (> 50% removed even with justification)
  if (stageBRows.length >= 4 && stageC.rows.length < Math.ceil(stageBRows.length * 0.5)) {
    discrepancies.push(
      `Réduction excessive détectée entre Stage B (${stageBRows.length}) et Stage C (${stageC.rows.length}) ; les lignes Stage B ont été conservées.`
    );
    return {
      rows: stageBRows,
      verified: false,
      reconciliationSafe: false,
      discrepanciesFound: discrepancies,
      correctionsApplied: corrections,
    };
  }

  // Reject unverified duplicate provenance + identical content introduced by Stage C
  const seenProv = new Set<string>();
  const stageCProvDupes: string[] = [];
  for (const row of stageC.rows) {
    const p = row._sourcePage ?? '';
    const r = row._sourceRowNumber ?? '';
    const fp = buildRowContentFingerprint(row);
    const key = `${p}:${r}:${fp}`;
    if (p !== '' && r !== '' && seenProv.has(key)) {
      stageCProvDupes.push(`page ${p} ligne ${r}`);
    } else if (p !== '' && r !== '') {
      seenProv.add(key);
    }
  }
  if (stageCProvDupes.length > 0) {
    discrepancies.push(
      `Doublon de provenance détecté dans Stage C (${stageCProvDupes.slice(0, 3).join(', ')}) ; les lignes Stage B ont été conservées.`
    );
    return {
      rows: stageBRows,
      verified: false,
      reconciliationSafe: false,
      discrepanciesFound: discrepancies,
      correctionsApplied: corrections,
    };
  }

  // Carry over provenance from Stage B if Stage C omitted it on positional match
  const mergedRows = stageC.rows.map((cRow, idx) => {
    const bRow = stageBRows[idx];
    if (!bRow) return cRow;
    return {
      ...cRow,
      _sourcePage: cRow._sourcePage ?? bRow._sourcePage,
      _sourceRowNumber: cRow._sourceRowNumber ?? bRow._sourceRowNumber,
      _sourceRegion: cRow._sourceRegion ?? bRow._sourceRegion,
      _fieldConfidence: cRow._fieldConfidence ?? bRow._fieldConfidence,
      _extractionMethod: 'remote_ai',
    };
  });

  // Never claim verified if expectedRowCount disagrees with final row count
  let verified = Boolean(stageC.verified);
  if (typeof expectedRowCount === 'number' && expectedRowCount > 0 && expectedRowCount !== mergedRows.length) {
    verified = false;
    discrepancies.push(
      `Écart de comptage entre la reconnaissance de structure (Stage A: ${expectedRowCount}) et le résultat final (${mergedRows.length}). Vérification manuelle requise.`
    );
  }

  return {
    rows: mergedRows,
    verified,
    reconciliationSafe: true,
    discrepanciesFound: discrepancies,
    correctionsApplied: corrections,
  };
}

interface ValidatedImagePayload {
  base64: string;
  mimeType: string;
  pageIndex: number;
  isCrop: boolean;
  regionId: string;
  cropBounds?: { x: number; y: number; width: number; height: number };
}

function validateImagesPayload(
  images: unknown
): { ok: true; items: ValidatedImagePayload[]; fullPageCount: number; cropCount: number; totalBase64Bytes: number } | { ok: false; status: number; code: string; error: string } {
  if (!Array.isArray(images) || images.length === 0) {
    return { ok: false, status: 400, code: 'NO_IMAGES', error: 'Aucune image fournie.' };
  }
  if (images.length > WORKER_LIMITS.MAX_IMAGES_COUNT) {
    return {
      ok: false,
      status: 400,
      code: 'TOO_MANY_IMAGES',
      error: `Nombre maximal d'images dépassé (maximum ${WORKER_LIMITS.MAX_IMAGES_COUNT} entrées par lot).`,
    };
  }

  const items: ValidatedImagePayload[] = [];
  let totalBase64Bytes = 0;
  let fullPageCount = 0;
  let cropCount = 0;

  for (let i = 0; i < images.length; i++) {
    const img = images[i] as any;
    if (!img || typeof img.base64 !== 'string' || !img.base64.trim()) {
      return { ok: false, status: 400, code: 'INVALID_IMAGE_DATA', error: 'Données image base64 manquantes ou invalides.' };
    }
    const mimeType = String(img.type || 'image/png').trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_MIME_TYPE',
        error: `Format d'image non supporté (${mimeType}). Formats acceptés : PNG, JPEG, WEBP.`,
      };
    }
    if (img.base64.length > WORKER_LIMITS.MAX_SINGLE_IMAGE_BASE64_LENGTH) {
      return {
        ok: false,
        status: 413,
        code: 'IMAGE_TOO_LARGE',
        error: "L'une des images dépasse la taille maximale autorisée (10 Mo).",
      };
    }
    totalBase64Bytes += img.base64.length;

    const isCrop = Boolean(img.isCrop);
    if (isCrop) cropCount++;
    else fullPageCount++;

    const rawPageIndex = typeof img.pageIndex === 'number' && Number.isFinite(img.pageIndex) ? Math.max(1, Math.round(img.pageIndex)) : fullPageCount || i + 1;
    const regionId = typeof img.regionId === 'string' && img.regionId.trim()
      ? img.regionId.trim().slice(0, 64)
      : isCrop
      ? `page-${rawPageIndex}-crop`
      : `page-${rawPageIndex}-full`;

    let cropBounds: ValidatedImagePayload['cropBounds'];
    if (img.cropBounds && typeof img.cropBounds === 'object') {
      const { x, y, width, height } = img.cropBounds;
      if ([x, y, width, height].every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1)) {
        cropBounds = { x, y, width, height };
      }
    }

    items.push({
      base64: img.base64,
      mimeType,
      pageIndex: rawPageIndex,
      isCrop,
      regionId,
      cropBounds,
    });
  }

  if (totalBase64Bytes > WORKER_LIMITS.MAX_TOTAL_IMAGES_BASE64_LENGTH) {
    return {
      ok: false,
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'La taille totale des images dépasse la limite maximale autorisée (20 Mo).',
    };
  }

  return { ok: true, items, fullPageCount, cropCount, totalBase64Bytes };
}

function buildLabeledImageBlocks(items: ValidatedImagePayload[]): InteractionsContentBlock[] {
  const blocks: InteractionsContentBlock[] = [];
  for (const item of items) {
    const label = item.isCrop
      ? `[Image — Page ${item.pageIndex}, Zoom/Crop région "${item.regionId}"${
          item.cropBounds
            ? ` (y: ${Math.round(item.cropBounds.y * 100)}%-${Math.round((item.cropBounds.y + item.cropBounds.height) * 100)}%)`
            : ''
        } — utilisez ce zoom pour lire les petits caractères et réconciliez tout chevauchement avec la page complète]`
      : `[Image — Page ${item.pageIndex} (vue complète, région "${item.regionId}")]`;
    blocks.push({ type: 'text', text: label });
    blocks.push({ type: 'image', mime_type: item.mimeType, data: item.base64 });
  }
  return blocks;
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

async function handleVisualQuestionRequest(body: any, env: Env): Promise<Response> {
  const validation = validateImagesPayload(body?.images);
  if (!validation.ok) {
    return jsonResponse({ error: validation.error, code: validation.code }, validation.status);
  }

  const question = typeof body?.question === 'string' ? body.question.trim() : typeof body?.userMessage === 'string' ? body.userMessage.trim() : '';
  if (!question) {
    return jsonResponse({ error: 'Veuillez poser une question sur l’image.', code: 'EMPTY_QUESTION' }, 400);
  }
  if (question.length > WORKER_LIMITS.MAX_MESSAGE_LENGTH) {
    return jsonResponse({ error: 'La question dépasse la longueur maximale autorisée.', code: 'MESSAGE_TOO_LONG' }, 400);
  }

  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return jsonResponse(
      { error: "Le service d'analyse visuelle distant n'est pas disponible actuellement (clé serveur non configurée).", code: 'SERVICE_UNAVAILABLE' },
      503
    );
  }

  const modelRes = resolveModelName(env.GEMINI_VISION_MODEL, DEFAULT_MODELS.VISION, env.GEMINI_MODEL);
  const timeoutMs = Number(env.GEMINI_VISION_TIMEOUT_MS) || 180000;
  const thinkingLevel = normalizeThinkingLevelForModel(modelRes.model, env.GEMINI_VISION_EXTRACT_THINKING || 'medium');

  const inputBlocks: InteractionsContentBlock[] = [
    { type: 'text', text: `Question de l'utilisateur sur l'image :\n${question}` },
    ...buildLabeledImageBlocks(validation.items),
  ];

  const result = await callGeminiInteraction({
    apiKey,
    model: modelRes.model,
    requestedModel: env.GEMINI_VISION_MODEL || DEFAULT_MODELS.VISION,
    fallbackUsed: modelRes.fallbackUsed,
    stage: 'vision_ask',
    input: inputBlocks,
    systemInstruction: buildVisualQuestionSystemInstruction(),
    thinkingLevel,
    timeoutMs,
    imageCount: validation.fullPageCount,
    cropCount: validation.cropCount,
  });

  if (!result.ok) {
    const httpStatus = result.status === 429 ? 429 : result.status === 413 ? 413 : result.status === 504 ? 504 : 502;
    return jsonResponse(
      {
        error: result.errorMessage || "Le service d'analyse visuelle n'a pas pu répondre.",
        code: result.errorCode || 'UPSTREAM_ERROR',
        diagnostics: [result.diagnostics],
      },
      httpStatus
    );
  }

  return jsonResponse({
    success: true,
    mode: 'question',
    answer: result.text || "Je n'ai pas pu lire suffisamment d'informations sur cette image pour répondre.",
    diagnostics: [result.diagnostics],
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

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
          return jsonResponse({ error: 'La taille de la requête dépasse la limite autorisée.', code: 'PAYLOAD_TOO_LARGE' }, 413);
        }

        const rawText = await request.text();
        if (rawText.length > WORKER_LIMITS.MAX_CHAT_BODY_BYTES) {
          return jsonResponse({ error: 'La taille de la requête dépasse la limite autorisée.', code: 'PAYLOAD_TOO_LARGE' }, 413);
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
            { error: "Le service IA distant n'est pas disponible actuellement (clé serveur non configurée).", code: 'SERVICE_UNAVAILABLE' },
            503
          );
        }

        const thinkingMode = normalizeThinkingMode(body.thinkingMode);
        const modelRes = resolveModelName(env.GEMINI_CHAT_MODEL, DEFAULT_MODELS.CHAT, env.GEMINI_MODEL);
        const modelConfig = resolveThinkingConfig(modelRes.model, thinkingMode, env);
        const sanitizedHistory = sanitizeConversationHistory(body.history, rawMessage);
        const chatInput = buildChatInteractionInput(sanitizedHistory, rawMessage);
        const timeoutMs = Number(env.GEMINI_CHAT_TIMEOUT_MS) || 45000;

        const interactionResult = await callGeminiInteraction({
          apiKey,
          model: modelRes.model,
          requestedModel: env.GEMINI_CHAT_MODEL || DEFAULT_MODELS.CHAT,
          fallbackUsed: modelRes.fallbackUsed,
          stage: 'chat',
          input: chatInput,
          systemInstruction: buildSystemInstruction(thinkingMode),
          thinkingLevel: modelConfig.thinkingLevel,
          timeoutMs,
        });

        if (!interactionResult.ok) {
          const status = interactionResult.status === 429 ? 429 : interactionResult.status === 504 ? 504 : 502;
          return jsonResponse(
            {
              error:
                interactionResult.errorMessage ||
                'Le service IA distant a rencontré une erreur temporaire lors du traitement de votre demande.',
              code: interactionResult.errorCode || 'UPSTREAM_ERROR',
              diagnostics: [interactionResult.diagnostics],
            },
            status
          );
        }

        const replyText = interactionResult.text || "Je n'ai pas pu générer de réponse pour cette demande.";

        return jsonResponse({
          reply: replyText,
          thinkingMode,
          thinkingLevel: modelConfig.thinkingLevel,
          thinkingBudget: modelConfig.thinkingConfig.thinkingBudget ?? null,
          diagnostics: [interactionResult.diagnostics],
        });
      } catch {
        return jsonResponse({ error: 'Erreur interne lors du traitement de la requête IA.', code: 'INTERNAL_ERROR' }, 500);
      }
    }

    // 2. VISUAL QUESTION ENDPOINT (Ask a question about an image)
    if (url.pathname === '/vision/ask' && request.method === 'POST') {
      try {
        const contentLength = Number(request.headers.get('content-length') || 0);
        if (contentLength > WORKER_LIMITS.MAX_VISION_BODY_BYTES) {
          return jsonResponse({ error: 'La taille totale des images dépasse la limite autorisée (max 20 Mo).', code: 'PAYLOAD_TOO_LARGE' }, 413);
        }
        const rawText = await request.text();
        if (rawText.length > WORKER_LIMITS.MAX_VISION_BODY_BYTES) {
          return jsonResponse({ error: 'La taille totale des images dépasse la limite autorisée (max 20 Mo).', code: 'PAYLOAD_TOO_LARGE' }, 413);
        }
        let body: any;
        try {
          body = JSON.parse(rawText);
        } catch {
          return jsonResponse({ error: 'Corps de requête JSON invalide.', code: 'INVALID_JSON' }, 400);
        }
        return await handleVisualQuestionRequest(body, env);
      } catch {
        return jsonResponse({ error: "Erreur interne lors de l'analyse de la question visuelle.", code: 'INTERNAL_ERROR' }, 500);
      }
    }

    // 3. 3-STAGE MULTIMODAL VISION EXTRACTION ENDPOINT (Stage A + Stage B + Stage C)
    if (url.pathname === '/vision/analyze' && request.method === 'POST') {
      try {
        const contentLength = Number(request.headers.get('content-length') || 0);
        if (contentLength > WORKER_LIMITS.MAX_VISION_BODY_BYTES) {
          return jsonResponse({ error: 'La taille totale des images dépasse la limite autorisée (max 20 Mo).', code: 'PAYLOAD_TOO_LARGE' }, 413);
        }

        const rawText = await request.text();
        if (rawText.length > WORKER_LIMITS.MAX_VISION_BODY_BYTES) {
          return jsonResponse({ error: 'La taille totale des images dépasse la limite autorisée (max 20 Mo).', code: 'PAYLOAD_TOO_LARGE' }, 413);
        }

        let body: any;
        try {
          body = JSON.parse(rawText);
        } catch {
          return jsonResponse({ error: 'Corps de requête JSON invalide.', code: 'INVALID_JSON' }, 400);
        }

        // Allow mode: 'question' to route through visual Q&A seamlessly
        if (body?.mode === 'question') {
          return await handleVisualQuestionRequest(body, env);
        }

        const rawCategory = typeof body?.category === 'string' ? body.category.trim() : '';
        let requestedCategory: VisionCategory | null = null;
        if (rawCategory && rawCategory.toLowerCase() !== 'auto') {
          if (!ALLOWED_CATEGORIES.has(rawCategory)) {
            return jsonResponse({ error: 'Catégorie de liste médicale non valide ou non supportée.', code: 'INVALID_CATEGORY' }, 400);
          }
          requestedCategory = rawCategory as VisionCategory;
        }

        const imgValidation = validateImagesPayload(body?.images);
        if (!imgValidation.ok) {
          return jsonResponse({ error: imgValidation.error, code: imgValidation.code }, imgValidation.status);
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
        const userMessage = typeof body.userMessage === 'string' ? body.userMessage.trim().slice(0, 1000) : '';

        const visionModelRes = resolveModelName(env.GEMINI_VISION_MODEL, DEFAULT_MODELS.VISION, env.GEMINI_MODEL);
        const verifyModelRes = resolveModelName(
          env.GEMINI_VISION_VERIFY_MODEL,
          visionModelRes.model || DEFAULT_MODELS.VISION_VERIFY
        );
        const timeoutMs = Number(env.GEMINI_VISION_TIMEOUT_MS) || 180000;
        const stageAThinking = normalizeThinkingLevelForModel(visionModelRes.model, env.GEMINI_VISION_STRUCTURE_THINKING || 'high');
        const stageBThinking = normalizeThinkingLevelForModel(visionModelRes.model, env.GEMINI_VISION_EXTRACT_THINKING || 'medium');
        const stageCThinking = normalizeThinkingLevelForModel(verifyModelRes.model, env.GEMINI_VISION_VERIFY_THINKING || 'high');

        const labeledImages = buildLabeledImageBlocks(imgValidation.items);
        const diagnostics: GeminiStageDiagnostics[] = [];

        const allSchemasDescription = Object.entries(CATEGORY_SCHEMAS)
          .map(([catKey, catDef]) => {
            const cols = catDef.fields
              .map((f) => `"${f.key}" (${f.labelFr} / ${f.labelAr}${f.required ? ' [requis]' : ''})`)
              .join(', ');
            return `- "${catKey}" (${catDef.labelFr} / ${catDef.labelAr}) : ${cols}`;
          })
          .join('\n');

        const categoryInstruction = requestedCategory
          ? `CATÉGORIE ATTENDUE : "${requestedCategory}" (${CATEGORY_SCHEMAS[requestedCategory].labelFr}). Vérifiez si le tableau correspond vraiment à cette catégorie; sinon indiquez la vraie catégorie et mettez "categoryMatchesHint": false.`
          : `MODE DÉTECTION AUTOMATIQUE : identifiez exactement laquelle des 8 catégories correspond au tableau. En cas d'ambiguïté réelle entre 2+ catégories, mettez "categoryAmbiguous": true et listez "candidateCategories".`;

        // ==================== STAGE A: STRUCTURAL RECOGNITION ONLY ====================
        const stageAPrompt = `ÉTAPE A — RECONNAISSANCE DE STRUCTURE UNIQUEMENT (MediFlow DZ, Algérie).
Nombre de pages complètes : ${imgValidation.fullPageCount} ; zooms/crops : ${imgValidation.cropCount}.
NE PAS extraire le contenu détaillé des cellules à cette étape. Analysez UNIQUEMENT la structure visuelle.

SCHÉMAS MÉDICAUX AUTORISÉS (8 CATÉGORIES) :
${allSchemasDescription}

${categoryInstruction}

Identifiez :
1. "tableFound" : true uniquement s'il existe un vrai tableau de données médicales structuré (sinon false + "noTableReason").
2. "detectedHeaders" : intitulés exacts des en-têtes de colonnes dans l'ordre visuel de lecture.
3. "detectedColumnCount" : nombre réel de colonnes du tableau.
4. "expectedRowCount" : nombre EXACT de lignes de données distinctes (hors en-têtes répétés, titres, totaux, cachets, signatures et doublons de zones zoomées/chevauchées).
5. "scriptDirection" : "ltr", "rtl" ou "mixed".
6. "hasRepeatedHeaders", "hasMergedCells", "hasEmptyCells".
7. "ignoredNonTableElements" : éléments hors tableau repérés et exclus (ex: titre, logo, total, tampon, signature, pied de page).
8. "pageRowCounts" : tableau [{ "pageIndex": 1, "rowCount": ... }].
9. "multipleTablesAmbiguous" : true si plusieurs tableaux de types différents ne doivent pas être fusionnés.

Répondez UNIQUEMENT en JSON valide.`;

        const stageARes = await callGeminiInteraction({
          apiKey,
          model: visionModelRes.model,
          requestedModel: env.GEMINI_VISION_MODEL || DEFAULT_MODELS.VISION,
          fallbackUsed: visionModelRes.fallbackUsed,
          stage: 'vision_structure',
          input: [{ type: 'text', text: stageAPrompt }, ...labeledImages],
          thinkingLevel: stageAThinking,
          responseFormat: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                tableFound: { type: 'boolean' },
                detectedCategory: { type: ['string', 'null'] },
                categoryMatchesHint: { type: 'boolean' },
                categoryAmbiguous: { type: 'boolean' },
                candidateCategories: { type: 'array', items: { type: 'string' } },
                multipleTablesAmbiguous: { type: 'boolean' },
                detectedHeaders: { type: 'array', items: { type: 'string' } },
                detectedColumnCount: { type: 'number' },
                expectedRowCount: { type: 'number' },
                scriptDirection: { type: 'string', enum: ['ltr', 'rtl', 'mixed'] },
                hasRepeatedHeaders: { type: 'boolean' },
                hasMergedCells: { type: 'boolean' },
                hasEmptyCells: { type: 'boolean' },
                ignoredNonTableElements: { type: 'array', items: { type: 'string' } },
                pageRowCounts: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { pageIndex: { type: 'number' }, rowCount: { type: 'number' } },
                    required: ['pageIndex', 'rowCount'],
                  },
                },
                noTableReason: { type: 'string' },
              },
              required: ['tableFound', 'detectedHeaders', 'detectedColumnCount', 'expectedRowCount', 'scriptDirection'],
            },
          },
          timeoutMs,
          imageCount: imgValidation.fullPageCount,
          cropCount: imgValidation.cropCount,
        });
        diagnostics.push(stageARes.diagnostics);

        if (!stageARes.ok) {
          const status = stageARes.status === 429 ? 429 : stageARes.status === 413 ? 413 : stageARes.status === 504 ? 504 : 502;
          return jsonResponse(
            {
              error: stageARes.errorMessage || "Échec de l'étape de reconnaissance de structure (Stage A).",
              code: stageARes.errorCode || 'STAGE_A_FAILED',
              diagnostics,
            },
            status
          );
        }

        const structure = validateStageAStructureJson(stageARes.text, requestedCategory);
        if (!structure.valid) {
          return jsonResponse(
            {
              error: structure.error || 'Structure Stage A invalide.',
              code: 'INVALID_STRUCTURE_OUTPUT',
              diagnostics,
            },
            502
          );
        }

        if (
          !structure.tableFound ||
          structure.multipleTablesAmbiguous ||
          (structure.categoryAmbiguous && !structure.detectedCategory) ||
          !structure.detectedCategory
        ) {
          return jsonResponse({
            success: true,
            category: structure.detectedCategory,
            tableFound: structure.tableFound,
            detectedCategory: structure.detectedCategory,
            categoryMatchesHint: structure.categoryMatchesHint,
            categoryAmbiguous: structure.categoryAmbiguous,
            candidateCategories: structure.candidateCategories,
            multipleTablesAmbiguous: structure.multipleTablesAmbiguous,
            detectedHeaders: structure.detectedHeaders,
            detectedColumnCount: structure.detectedColumnCount,
            detectedRowCount: 0,
            expectedRowCount: 0,
            scriptDirection: structure.scriptDirection,
            noTableReason: structure.noTableReason,
            totalRows: 0,
            rows: [],
            verificationSummary: {
              verified: false,
              secondPassExecuted: false,
              discrepanciesFound: [],
              correctionsApplied: [],
            },
            diagnostics,
          });
        }

        const resolvedCategory = structure.detectedCategory;
        const activeSchemaFields =
          requestedCategory === resolvedCategory && schemaOverride.length > 0
            ? schemaOverride
            : CATEGORY_SCHEMAS[resolvedCategory].fields;
        const schemaKeysList = activeSchemaFields
          .map((f: any) => `"${f.key}" (${f.labelFr || f.key} / ${f.labelAr || f.key}${f.required ? ' [requis]' : ''})`)
          .join(', ');

        // ==================== STAGE B: CELL EXTRACTION USING STAGE A STRUCTURE ====================
        const stageBPrompt = `ÉTAPE B — EXTRACTION CELLULE PAR CELLULE HAUTE PRÉCISION (MediFlow DZ).
Appuyez-vous STRICTEMENT sur la structure reconnue à l'Étape A :
- Catégorie : "${resolvedCategory}"
- Colonnes autorisées : ${schemaKeysList}
- En-têtes détectés : ${JSON.stringify(structure.detectedHeaders)}
- Nombre de colonnes : ${structure.detectedColumnCount}
- Nombre de lignes attendu : ${structure.expectedRowCount}
- Direction d'écriture : ${structure.scriptDirection}
- En-têtes répétés : ${structure.hasRepeatedHeaders}
- Cellules fusionnées : ${structure.hasMergedCells}
- Cellules vides présentes : ${structure.hasEmptyCells}
- Éléments hors tableau à ignorer : ${JSON.stringify(structure.ignoredNonTableElements)}

RÈGLES ABSOLUES :
1. Alignement strict des colonnes : une cellule vide ou "-" reste "" SANS décaler les colonnes voisines.
2. Utilisez les images zoomées/crops pour lire précisément les petits caractères, mais NE DUPLIQUEZ JAMAIS une ligne visible à la fois sur la page complète et sur un zoom (ou sur deux crops qui se chevauchent).
3. Préservez fidèlement l'orthographe arabe et française sans traduire. Convertissez uniquement les chiffres arabes orientaux (٠-٩) en chiffres occidentaux (0-9) pour dates, heures, téléphones et montants.
4. Normalisez les dates complètes lisibles en YYYY-MM-DD (laissez la valeur brute ou "" + "_uncertainFields" si ambiguë ou illisible).
5. Ne coupez jamais une cellule sur ":", ".", "/", "-", "," ou "()".
6. N'inventez JAMAIS de valeur manquante. Toute cellule douteuse, floue, coupée ou masquée va dans "_uncertainFields".
7. Renseignez sur CHAQUE ligne : "_sourcePage" (entier >= 1), "_sourceRowNumber" (entier >= 1 sur cette page), "_sourceRegion" (ex: "page-1-full" ou id du crop), "_fieldConfidence" ({ cleChamp: "high" | "medium" | "low" }).
${userMessage ? `\nInstruction additionnelle : ${userMessage}` : ''}

Répondez UNIQUEMENT en JSON valide :
{
  "tableFound": true,
  "detectedCategory": "${resolvedCategory}",
  "detectedHeaders": ${JSON.stringify(structure.detectedHeaders)},
  "detectedColumnCount": ${structure.detectedColumnCount},
  "detectedRowCount": number,
  "scriptDirection": "${structure.scriptDirection}",
  "rows": [ { ...champs..., "_uncertainFields": [], "_sourcePage": 1, "_sourceRowNumber": 1, "_sourceRegion": "page-1-full", "_fieldConfidence": {} } ]
}`;

        const stageBRes = await callGeminiInteraction({
          apiKey,
          model: visionModelRes.model,
          requestedModel: env.GEMINI_VISION_MODEL || DEFAULT_MODELS.VISION,
          fallbackUsed: visionModelRes.fallbackUsed,
          stage: 'vision_extract',
          input: [{ type: 'text', text: stageBPrompt }, ...labeledImages],
          thinkingLevel: stageBThinking,
          responseFormat: {
            type: 'text',
            mime_type: 'application/json',
          },
          timeoutMs,
          imageCount: imgValidation.fullPageCount,
          cropCount: imgValidation.cropCount,
        });
        diagnostics.push(stageBRes.diagnostics);

        if (!stageBRes.ok) {
          const status = stageBRes.status === 429 ? 429 : stageBRes.status === 413 ? 413 : stageBRes.status === 504 ? 504 : 502;
          return jsonResponse(
            {
              error: stageBRes.errorMessage || "Échec de l'extraction des lignes (Stage B).",
              code: stageBRes.errorCode || 'STAGE_B_FAILED',
              diagnostics,
            },
            status
          );
        }

        const envelope = validateVisionExtractionEnvelope(stageBRes.text, resolvedCategory, activeSchemaFields);
        if (!envelope.valid) {
          return jsonResponse(
            {
              error: envelope.error || "La réponse d'extraction (Stage B) est invalide.",
              code: 'INVALID_EXTRACTION_OUTPUT',
              diagnostics,
            },
            502
          );
        }

        let finalRows = envelope.rows;
        const verificationSummary = {
          verified: false,
          secondPassExecuted: false,
          discrepanciesFound: [] as string[],
          correctionsApplied: [] as string[],
          expectedRowCount: structure.expectedRowCount,
        };

        // ==================== STAGE C: INDEPENDENT VERIFICATION ====================
        if (finalRows.length > 0) {
          const stageCPrompt = `ÉTAPE C — VÉRIFICATION INDÉPENDANTE (AUDITEUR QUALITÉ MEDIFLOW DZ).
Comparez les ${finalRows.length} ligne(s) extraites à l'Étape B directement aux images originales et aux zooms/crops.

CATÉGORIE : "${resolvedCategory}"
CLÉS AUTORISÉES : ${schemaKeysList}
STRUCTURE STAGE A : ${structure.expectedRowCount} ligne(s) attendues, ${structure.detectedColumnCount} colonnes, en-têtes=${JSON.stringify(structure.detectedHeaders)}
LIGNES STAGE B :
${JSON.stringify(finalRows)}

CONTRÔLES OBLIGATOIRES (12 POINTS) :
1. Nombre de lignes exact : aucune omission silencieuse ni troncature (début, milieu, fin de chaque page).
2. Aucune ligne dupliquée provenant de crops/zooms qui se chevauchent ou d'un en-tête répété.
3. Aucun décalage de colonne autour des cellules vides (LTR ou RTL).
4. Dates valides et exactes (YYYY-MM-DD si sans ambiguïté, sinon valeur brute + _uncertainFields).
5. Numéros de téléphone préservés avec zéros initiaux.
6. Montants/tarifs/chiffres exacts en chiffres occidentaux 0-9.
7. Orthographe arabe et française intacte sans traduction.
8. Cellules multi-lignes fusionnées proprement dans leur ligne d'origine.
9. Aucun total/cachet/signature/titre hors tableau infiltré.
10. Aucune valeur manquante inventée.
11. Toute cellule douteuse ou floue marquée dans "_uncertainFields".
12. Provenance conservée ("_sourcePage", "_sourceRowNumber", "_sourceRegion").

Si vous supprimez une ligne (doublon de crop, total ou en-tête), expliquez-le EXPLICITEMENT dans "correctionsApplied".
Ne marquez "verified": true QUE si tous les contrôles passent sans écart non résolu.

Répondez UNIQUEMENT en JSON valide :
{
  "verified": boolean,
  "discrepanciesFound": string[],
  "correctionsApplied": string[],
  "correctedRows": [ ... ]
}`;

          const stageCRes = await callGeminiInteraction({
            apiKey,
            model: verifyModelRes.model,
            requestedModel: env.GEMINI_VISION_VERIFY_MODEL || DEFAULT_MODELS.VISION_VERIFY,
            fallbackUsed: verifyModelRes.fallbackUsed,
            stage: 'vision_verify',
            input: [{ type: 'text', text: stageCPrompt }, ...labeledImages],
            thinkingLevel: stageCThinking,
            responseFormat: {
              type: 'text',
              mime_type: 'application/json',
            },
            timeoutMs,
            imageCount: imgValidation.fullPageCount,
            cropCount: imgValidation.cropCount,
          });
          diagnostics.push(stageCRes.diagnostics);

          if (stageCRes.ok) {
            const parsedStageC = validateVerificationResponseJson(stageCRes.text, activeSchemaFields);
            const reconciled = reconcileStageBAndStageC({
              stageBRows: finalRows,
              stageC: parsedStageC,
              expectedRowCount: structure.expectedRowCount,
            });
            finalRows = reconciled.rows;
            verificationSummary.verified = reconciled.verified;
            verificationSummary.secondPassExecuted = parsedStageC.valid;
            verificationSummary.discrepanciesFound = reconciled.discrepanciesFound;
            verificationSummary.correctionsApplied = reconciled.correctionsApplied;
          } else {
            verificationSummary.verified = false;
            verificationSummary.secondPassExecuted = false;
            verificationSummary.discrepanciesFound.push(
              `La vérification indépendante (Stage C) n'a pas pu aboutir (${stageCRes.errorCode || 'ERROR'}). Veuillez vérifier manuellement les lignes.`
            );
          }
        }

        return jsonResponse({
          success: true,
          category: resolvedCategory,
          tableFound: finalRows.length > 0,
          detectedCategory: resolvedCategory,
          categoryMatchesHint: structure.categoryMatchesHint,
          categoryAmbiguous: structure.categoryAmbiguous,
          candidateCategories: structure.candidateCategories,
          multipleTablesAmbiguous: structure.multipleTablesAmbiguous,
          detectedHeaders: structure.detectedHeaders,
          detectedColumnCount: structure.detectedColumnCount,
          detectedRowCount: finalRows.length,
          expectedRowCount: structure.expectedRowCount,
          scriptDirection: structure.scriptDirection,
          noTableReason: envelope.noTableReason,
          totalRows: finalRows.length,
          rows: finalRows,
          verificationSummary,
          diagnostics,
        });
      } catch {
        return jsonResponse({ error: "Erreur interne lors de l'analyse visuelle.", code: 'INTERNAL_ERROR' }, 500);
      }
    }

    return jsonResponse({ error: 'Endpoint not found.', code: 'NOT_FOUND' }, 404);
  },
};
