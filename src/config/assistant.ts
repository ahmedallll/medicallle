/**
 * MediFlow DZ — AI Assistant Configuration
 * Centralizes the Cloudflare Worker endpoints, thinking mode definitions,
 * vision payload batching limits, and local Excel safety limits.
 */

export type ThinkingMode = 'rapide' | 'approfondi' | 'maximum';

export interface ThinkingModeSpec {
  id: ThinkingMode;
  labelFr: string;
  labelAr: string;
  labelEn: string;
  descriptionFr: string;
  descriptionAr: string;
  thinkingLevel: 'low' | 'medium' | 'high';
  thinkingBudget: number; // kept for legacy compatibility
}

export const THINKING_MODES: Record<ThinkingMode, ThinkingModeSpec> = {
  rapide: {
    id: 'rapide',
    labelFr: 'Rapide',
    labelAr: 'سريع',
    labelEn: 'Fast',
    descriptionFr: 'Réponse directe et concise pour les questions simples',
    descriptionAr: 'إجابة سريعة ومباشرة للأسئلة البسيطة',
    thinkingLevel: 'low',
    thinkingBudget: 0,
  },
  approfondi: {
    id: 'approfondi',
    labelFr: 'Approfondi',
    labelAr: 'معمق',
    labelEn: 'Deep',
    descriptionFr: 'Analyse équilibrée avec calculs et interprétation structurée',
    descriptionAr: 'تحليل متوازن مع حسابات وتفسير منظم',
    thinkingLevel: 'medium',
    thinkingBudget: 2048,
  },
  maximum: {
    id: 'maximum',
    labelFr: 'Maximum',
    labelAr: 'أقصى',
    labelEn: 'Maximum',
    descriptionFr: 'Raisonnement approfondi maximal pour analyses complexes',
    descriptionAr: 'أقصى درجات التحليل والتفكير للحالات المعقدة',
    thinkingLevel: 'high',
    thinkingBudget: 24576,
  },
};

export const ASSISTANT_CONFIG = {
  ENDPOINT: 'https://techdesk-ai-api.ahmedmeraimi685.workers.dev/chat',
  VISION_ENDPOINT: 'https://techdesk-ai-api.ahmedmeraimi685.workers.dev/vision/analyze',
  VISION_ASK_ENDPOINT: 'https://techdesk-ai-api.ahmedmeraimi685.workers.dev/vision/ask',
  TIMEOUT_MS: 45000,
  VISION_TIMEOUT_MS: 180000,
  MAX_HISTORY_MESSAGES: 10,
  MAX_MESSAGE_LENGTH: 8000,
  MAX_IMAGES_COUNT: 10,
  MAX_VISION_CROPS_PER_PAGE: 3,
  MAX_IMAGE_SIZE_BYTES: 10 * 1024 * 1024,
  // Safe client batching ceiling below the 20 MB Cloudflare Worker limit (accounts for JSON + base64 overhead)
  MAX_VISION_REQUEST_BYTES: 15 * 1024 * 1024,
  ALLOWED_IMAGE_MIME_TYPES: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
  // Local-only Excel limits (NEVER uploaded to AI or cloud)
  MAX_EXCEL_SIZE_BYTES: 15 * 1024 * 1024,
  MAX_EXCEL_SHEETS: 20,
  MAX_EXCEL_ROWS: 10000,
  MAX_EXCEL_COLS: 100,
  MAX_EXCEL_CELLS: 200000,
  ALLOWED_EXCEL_EXTENSIONS: ['.xlsx', '.xls'],
  ALLOWED_EXCEL_MIME_TYPES: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'application/octet-stream',
  ],
};
