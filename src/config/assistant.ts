/**
 * MediFlow DZ — AI Assistant Configuration
 * Centralizes the Cloudflare Worker chat endpoint for the medical administrative assistant.
 */

export const ASSISTANT_CONFIG = {
  ENDPOINT: 'https://techdesk-ai-api.ahmedmeraimi685.workers.dev/chat',
  VISION_ENDPOINT: 'https://techdesk-ai-api.ahmedmeraimi685.workers.dev/vision/analyze',
  TIMEOUT_MS: 30000,
};
