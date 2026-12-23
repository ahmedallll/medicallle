/**
 * MediFlow DZ — Centralized Gemini Interactions API Adapter
 * Cloudflare Workers compatible (pure fetch, zero Node-only dependencies).
 *
 * Security & Privacy:
 * - Reads GEMINI_API_KEY exclusively from Worker secrets (env.GEMINI_API_KEY).
 * - Always sends `store: false` for stateless requests (no retention of patient data).
 * - Never logs prompts, patient names, phone numbers, images, or API keys.
 * - Exposes safe diagnostic metadata only.
 */

export const INTERACTIONS_API_BASE_URL =
  'https://generativelanguage.googleapis.com/v1beta/interactions';

export const DEFAULT_MODELS = {
  VISION: 'gemini-4-carbon',
  VISION_VERIFY: 'gemini-4-carbon',
  CHAT: 'gemini-helium',
  LOW_COST_VISION_ALT: 'gemini-3.5-flash-lite',
} as const;

export type InteractionsThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface GeminiEnvConfig {
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string; // legacy fallback env var name
  GEMINI_VISION_MODEL?: string;
  GEMINI_VISION_VERIFY_MODEL?: string;
  GEMINI_CHAT_MODEL?: string;
  GEMINI_VISION_STRUCTURE_THINKING?: string;
  GEMINI_VISION_EXTRACT_THINKING?: string;
  GEMINI_VISION_VERIFY_THINKING?: string;
  GEMINI_CHAT_THINKING?: string;
  GEMINI_VISION_TIMEOUT_MS?: string | number;
  GEMINI_CHAT_TIMEOUT_MS?: string | number;
}

export type InteractionsContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string };

export interface InteractionsResponseFormat {
  type: 'text';
  mime_type: 'application/json';
  schema?: Record<string, any>;
}

export interface SafeTokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  thoughtTokens?: number;
}

export interface GeminiStageDiagnostics {
  provider: 'gemini_interactions';
  stage: 'chat' | 'vision_structure' | 'vision_extract' | 'vision_verify' | 'vision_ask';
  requestedModel: string;
  actualModel: string;
  fallbackUsed: boolean;
  durationMs: number;
  imageCount: number;
  cropCount: number;
  payloadBytes: number;
  httpStatus: number;
  interactionStatus: string;
  finishReason?: string;
  tokenUsage?: SafeTokenUsage;
  retryCount: number;
  verified?: boolean;
  truncated?: boolean;
  errorCode?: string;
}

export interface GeminiInteractionResult {
  ok: boolean;
  text: string;
  status: number;
  interactionStatus: string;
  finishReason?: string;
  truncated: boolean;
  diagnostics: GeminiStageDiagnostics;
  errorCode?: string;
  errorMessage?: string;
}

const TRANSIENT_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);

const DEPRECATED_MODELS = new Set([
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-pro',
  'gemini-2.0-flash',
  'gemini-2.5-flash',
]);

export function resolveModelName(
  configured: string | undefined,
  fallbackDefault: string,
  legacyEnv?: string
): { model: string; fallbackUsed: boolean } {
  const candidate = (configured || '').trim();
  if (candidate && !DEPRECATED_MODELS.has(candidate.toLowerCase())) {
    return { model: candidate, fallbackUsed: false };
  }
  const legacyCandidate = (legacyEnv || '').trim();
  if (legacyCandidate && !DEPRECATED_MODELS.has(legacyCandidate.toLowerCase())) {
    return { model: legacyCandidate, fallbackUsed: false };
  }
  return {
    model: fallbackDefault,
    fallbackUsed: Boolean(candidate && DEPRECATED_MODELS.has(candidate.toLowerCase())),
  };
}

/**
 * Validates thinking_level against the target model's supported values.
 * gemini-4-carbon supports only low | medium | high (minimal/xhigh return 400).
 */
export function normalizeThinkingLevelForModel(
  model: string,
  requested?: string
): InteractionsThinkingLevel {
  const cleanModel = (model || '').trim().toLowerCase();
  const cleanReq = (requested || '').trim().toLowerCase();

  let level: InteractionsThinkingLevel = 'medium';
  if (cleanReq === 'minimal' || cleanReq === 'low' || cleanReq === 'medium' || cleanReq === 'high') {
    level = cleanReq;
  } else if (cleanReq === 'xhigh' || cleanReq === 'maximum') {
    level = 'high';
  } else if (cleanReq === 'rapide' || cleanReq === 'fast') {
    level = 'low';
  } else if (cleanReq === 'approfondi' || cleanReq === 'deep') {
    level = 'medium';
  }

  if (cleanModel.includes('gemini-4-carbon') && level === 'minimal') {
    return 'low';
  }
  return level;
}

/**
 * Builds an Interactions API request body compliant with Gemini 4 / Gemini Helium / Flash Lite.
 * Never attaches legacy temperature / top_p / top_k / thinking_budget fields on Gemini 4 / Helium models.
 */
export function buildInteractionsRequestBody(params: {
  model: string;
  input: string | InteractionsContentBlock[];
  systemInstruction?: string;
  thinkingLevel?: string;
  responseFormat?: InteractionsResponseFormat;
}): Record<string, any> {
  const resolvedLevel = normalizeThinkingLevelForModel(params.model, params.thinkingLevel);
  const body: Record<string, any> = {
    model: params.model,
    input: params.input,
    store: false,
    generation_config: {
      thinking_level: resolvedLevel,
    },
  };

  if (params.systemInstruction && params.systemInstruction.trim()) {
    body.system_instruction = params.systemInstruction.trim();
  }

  if (params.responseFormat) {
    body.response_format = params.responseFormat;
  }

  return body;
}

/**
 * Extracts ALL chronological `model_output` text blocks from an Interactions API response,
 * strictly excluding `thought` steps and any internal reasoning summaries.
 */
export function extractInteractionsText(data: any): string {
  if (!data || typeof data !== 'object') return '';

  const steps = Array.isArray(data.steps) ? data.steps : null;
  if (steps && steps.length > 0) {
    const chunks: string[] = [];
    for (const step of steps) {
      if (!step || step.type !== 'model_output') continue;
      if (!Array.isArray(step.content)) continue;
      for (const block of step.content) {
        if (block && block.type === 'text' && typeof block.text === 'string' && block.text.length > 0) {
          chunks.push(block.text);
        }
      }
    }
    const combined = chunks.join('\n').trim();
    if (combined) return combined;
  }

  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }

  return '';
}

function extractSafeUsage(data: any): SafeTokenUsage | undefined {
  const u = data?.usage;
  if (!u || typeof u !== 'object') return undefined;
  const usage: SafeTokenUsage = {};
  if (typeof u.total_input_tokens === 'number') usage.inputTokens = u.total_input_tokens;
  else if (typeof u.input_tokens === 'number') usage.inputTokens = u.input_tokens;
  if (typeof u.total_output_tokens === 'number') usage.outputTokens = u.total_output_tokens;
  else if (typeof u.output_tokens === 'number') usage.outputTokens = u.output_tokens;
  if (typeof u.total_tokens === 'number') usage.totalTokens = u.total_tokens;
  if (typeof u.total_thought_tokens === 'number') usage.thoughtTokens = u.total_thought_tokens;
  else if (typeof u.thought_tokens === 'number') usage.thoughtTokens = u.thought_tokens;
  return Object.keys(usage).length > 0 ? usage : undefined;
}

function extractFinishReason(data: any): string | undefined {
  if (typeof data?.finish_reason === 'string' && data.finish_reason) return data.finish_reason;
  if (typeof data?.stop_reason === 'string' && data.stop_reason) return data.stop_reason;
  if (Array.isArray(data?.steps)) {
    for (let i = data.steps.length - 1; i >= 0; i--) {
      const s = data.steps[i];
      if (s?.type === 'model_output' && typeof s.finish_reason === 'string') {
        return s.finish_reason;
      }
    }
  }
  return undefined;
}

function isTruncatedResponse(interactionStatus: string, finishReason?: string): boolean {
  const st = (interactionStatus || '').toLowerCase();
  const fr = (finishReason || '').toLowerCase();
  return (
    st === 'incomplete' ||
    fr === 'max_tokens' ||
    fr === 'length' ||
    fr === 'truncated'
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Calls the Gemini Interactions API with timeout, transient-only retries,
 * strict status validation, and privacy-safe diagnostic metadata.
 */
export async function callGeminiInteraction(params: {
  apiKey: string;
  model: string;
  requestedModel?: string;
  fallbackUsed?: boolean;
  stage: GeminiStageDiagnostics['stage'];
  input: string | InteractionsContentBlock[];
  systemInstruction?: string;
  thinkingLevel?: string;
  responseFormat?: InteractionsResponseFormat;
  timeoutMs?: number;
  maxRetries?: number;
  imageCount?: number;
  cropCount?: number;
  fetchImpl?: typeof fetch;
}): Promise<GeminiInteractionResult> {
  const fetchFn = params.fetchImpl || fetch;
  const timeoutMs = Math.max(5000, Math.min(300000, Number(params.timeoutMs) || 120000));
  const maxRetries = Math.max(0, Math.min(3, params.maxRetries ?? 2));
  const requestedModel = params.requestedModel || params.model;
  const imageCount = params.imageCount ?? 0;
  const cropCount = params.cropCount ?? 0;

  const requestBody = buildInteractionsRequestBody({
    model: params.model,
    input: params.input,
    systemInstruction: params.systemInstruction,
    thinkingLevel: params.thinkingLevel,
    responseFormat: params.responseFormat,
  });

  const serializedBody = JSON.stringify(requestBody);
  const payloadBytes = new TextEncoder().encode(serializedBody).byteLength;
  const startTime = Date.now();

  let lastStatus = 0;
  let lastErrorCode = 'UPSTREAM_ERROR';
  let lastErrorMessage = 'Le service IA distant a rencontré une erreur temporaire.';
  let retryCount = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchFn(INTERACTIONS_API_BASE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: serializedBody,
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      lastStatus = response.status;

      if (!response.ok) {
        const isTransient = TRANSIENT_HTTP_STATUSES.has(response.status);
        lastErrorCode =
          response.status === 429
            ? 'UPSTREAM_RATE_LIMITED'
            : response.status === 413
            ? 'PAYLOAD_TOO_LARGE'
            : response.status === 401 || response.status === 403
            ? 'UPSTREAM_AUTH_ERROR'
            : response.status === 400
            ? 'UPSTREAM_BAD_REQUEST'
            : 'UPSTREAM_ERROR';

        lastErrorMessage =
          response.status === 429
            ? 'Le quota du service IA est temporairement atteint. Veuillez réessayer dans un instant.'
            : response.status === 413
            ? 'La taille de la requête dépasse la limite acceptée par le modèle.'
            : response.status === 401 || response.status === 403
            ? "Accès refusé par le service IA distant (vérifiez la clé API serveur et l'activation du modèle payant)."
            : 'Le service IA distant a rencontré une erreur temporaire lors du traitement.';

        if (isTransient && attempt < maxRetries) {
          retryCount++;
          const retryAfterRaw = response.headers?.get?.('retry-after');
          const retryAfterSec = retryAfterRaw ? Number(retryAfterRaw) : NaN;
          const waitMs =
            Number.isFinite(retryAfterSec) && retryAfterSec > 0
              ? Math.min(8000, retryAfterSec * 1000)
              : Math.min(4000, 600 * Math.pow(2, attempt));
          await delay(waitMs);
          continue;
        }

        return {
          ok: false,
          text: '',
          status: response.status,
          interactionStatus: 'error',
          truncated: false,
          errorCode: lastErrorCode,
          errorMessage: lastErrorMessage,
          diagnostics: {
            provider: 'gemini_interactions',
            stage: params.stage,
            requestedModel,
            actualModel: params.model,
            fallbackUsed: Boolean(params.fallbackUsed),
            durationMs: Date.now() - startTime,
            imageCount,
            cropCount,
            payloadBytes,
            httpStatus: response.status,
            interactionStatus: 'error',
            retryCount,
            errorCode: lastErrorCode,
          },
        };
      }

      const data: any = await response.json().catch(() => null);
      if (!data || typeof data !== 'object') {
        lastErrorCode = 'INVALID_UPSTREAM_JSON';
        lastErrorMessage = 'Réponse invalide reçue du service IA distant.';
        return {
          ok: false,
          text: '',
          status: response.status,
          interactionStatus: 'invalid',
          truncated: false,
          errorCode: lastErrorCode,
          errorMessage: lastErrorMessage,
          diagnostics: {
            provider: 'gemini_interactions',
            stage: params.stage,
            requestedModel,
            actualModel: params.model,
            fallbackUsed: Boolean(params.fallbackUsed),
            durationMs: Date.now() - startTime,
            imageCount,
            cropCount,
            payloadBytes,
            httpStatus: response.status,
            interactionStatus: 'invalid',
            retryCount,
            errorCode: lastErrorCode,
          },
        };
      }

      const interactionStatus = String(data.status || 'completed').toLowerCase();
      const finishReason = extractFinishReason(data);
      const tokenUsage = extractSafeUsage(data);
      const truncated = isTruncatedResponse(interactionStatus, finishReason);
      const text = extractInteractionsText(data);

      if (interactionStatus === 'failed' || interactionStatus === 'cancelled') {
        lastErrorCode = 'INTERACTION_FAILED';
        lastErrorMessage = "L'interaction IA a échoué ou a été annulée.";
        return {
          ok: false,
          text: '',
          status: 502,
          interactionStatus,
          finishReason,
          truncated: false,
          errorCode: lastErrorCode,
          errorMessage: lastErrorMessage,
          diagnostics: {
            provider: 'gemini_interactions',
            stage: params.stage,
            requestedModel,
            actualModel: params.model,
            fallbackUsed: Boolean(params.fallbackUsed),
            durationMs: Date.now() - startTime,
            imageCount,
            cropCount,
            payloadBytes,
            httpStatus: response.status,
            interactionStatus,
            finishReason,
            tokenUsage,
            retryCount,
            errorCode: lastErrorCode,
          },
        };
      }

      if (truncated) {
        return {
          ok: false,
          text,
          status: 502,
          interactionStatus,
          finishReason,
          truncated: true,
          errorCode: 'OUTPUT_TRUNCATED',
          errorMessage:
            "La réponse du modèle a été tronquée avant la fin de l'analyse. Essayez de réduire le nombre de pages par lot.",
          diagnostics: {
            provider: 'gemini_interactions',
            stage: params.stage,
            requestedModel,
            actualModel: params.model,
            fallbackUsed: Boolean(params.fallbackUsed),
            durationMs: Date.now() - startTime,
            imageCount,
            cropCount,
            payloadBytes,
            httpStatus: response.status,
            interactionStatus,
            finishReason,
            tokenUsage,
            retryCount,
            truncated: true,
            errorCode: 'OUTPUT_TRUNCATED',
          },
        };
      }

      return {
        ok: true,
        text,
        status: response.status,
        interactionStatus,
        finishReason,
        truncated: false,
        diagnostics: {
          provider: 'gemini_interactions',
          stage: params.stage,
          requestedModel,
          actualModel: params.model,
          fallbackUsed: Boolean(params.fallbackUsed),
          durationMs: Date.now() - startTime,
          imageCount,
          cropCount,
          payloadBytes,
          httpStatus: response.status,
          interactionStatus,
          finishReason,
          tokenUsage,
          retryCount,
          truncated: false,
        },
      };
    } catch (err: any) {
      clearTimeout(timer);
      const isTimeout = err?.name === 'AbortError';
      lastErrorCode = isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_NETWORK_ERROR';
      lastErrorMessage = isTimeout
        ? "Délai d'attente dépassé lors de la communication avec le service IA."
        : 'Erreur réseau temporaire lors de la communication avec le service IA.';

      if (attempt < maxRetries) {
        retryCount++;
        await delay(Math.min(3000, 500 * Math.pow(2, attempt)));
        continue;
      }

      return {
        ok: false,
        text: '',
        status: isTimeout ? 504 : 502,
        interactionStatus: isTimeout ? 'timeout' : 'network_error',
        truncated: false,
        errorCode: lastErrorCode,
        errorMessage: lastErrorMessage,
        diagnostics: {
          provider: 'gemini_interactions',
          stage: params.stage,
          requestedModel,
          actualModel: params.model,
          fallbackUsed: Boolean(params.fallbackUsed),
          durationMs: Date.now() - startTime,
          imageCount,
          cropCount,
          payloadBytes,
          httpStatus: lastStatus || (isTimeout ? 504 : 502),
          interactionStatus: isTimeout ? 'timeout' : 'network_error',
          retryCount,
          errorCode: lastErrorCode,
        },
      };
    }
  }

  return {
    ok: false,
    text: '',
    status: lastStatus || 502,
    interactionStatus: 'error',
    truncated: false,
    errorCode: lastErrorCode,
    errorMessage: lastErrorMessage,
    diagnostics: {
      provider: 'gemini_interactions',
      stage: params.stage,
      requestedModel,
      actualModel: params.model,
      fallbackUsed: Boolean(params.fallbackUsed),
      durationMs: Date.now() - startTime,
      imageCount,
      cropCount,
      payloadBytes,
      httpStatus: lastStatus || 502,
      interactionStatus: 'error',
      retryCount,
      errorCode: lastErrorCode,
    },
  };
}
