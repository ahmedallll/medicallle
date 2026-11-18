/**
 * MediFlow DZ — AI Assistant Configuration
 * Centralizes the Cloudflare Worker endpoints, thinking mode definitions,
 * and request validation limits for the medical administrative assistant.
 */

export type ThinkingMode = 'rapide' | 'approfondi' | 'maximum';

export interface ThinkingModeSpec {
  id: ThinkingMode;
  labelFr: string;
  labelAr: string;
  descriptionFr: string;
  descriptionAr: string;
  thinkingBudget: number;
}

export const THINKING_MODES: Record<ThinkingMode, ThinkingModeSpec> = {
  rapide: {
    id: 'rapide',
    labelFr: 'Rapide',
    labelAr: 'سريع',
    descriptionFr: 'Réponse directe et concise pour les questions simples',
    descriptionAr: 'إجابة سريعة ومباشرة للأسئلة البسيطة',
    thinkingBudget: 0,
  },
  approfondi: {
    id: 'approfondi',
    labelFr: 'Approfondi',
    labelAr: 'معمق',
    descriptionFr: 'Analyse équilibrée avec calculs et interprétation structurée',
    descriptionAr: 'تحليل متوازن مع حسابات وتفسير منظم',
    thinkingBudget: 2048,
  },
  maximum: {
    id: 'maximum',
    labelFr: 'Maximum',
    labelAr: 'أقصى',
    descriptionFr: 'Raisonnement approfondi maximal pour analyses complexes',
    descriptionAr: 'أقصى درجات التحليل والتفكير للحالات المعقدة',
    thinkingBudget: 24576,
  },
};

export const ASSISTANT_CONFIG = {
  ENDPOINT: 'https://techdesk-ai-api.ahmedmeraimi685.workers.dev/chat',
  VISION_ENDPOINT: 'https://techdesk-ai-api.ahmedmeraimi685.workers.dev/vision/analyze',
  TIMEOUT_MS: 30000,
  VISION_TIMEOUT_MS: 120000,
  MAX_HISTORY_MESSAGES: 10,
  MAX_MESSAGE_LENGTH: 8000,
  MAX_IMAGES_COUNT: 10,
  MAX_IMAGE_SIZE_BYTES: 10 * 1024 * 1024,
  ALLOWED_IMAGE_MIME_TYPES: ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'],
};
