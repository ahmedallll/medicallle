import { defaultEnvLookup } from './supabaseEnv.ts';

const DEFAULT_WORKER_URL = 'https://techdesk-license-api.ahmedmeraimi685.workers.dev';
const OFFLINE_GRACE_MS = 24 * 60 * 60 * 1000;

export function getWorkerBaseUrl(): string {
  return (
    defaultEnvLookup('WORKER_LICENSE_API') ||
    defaultEnvLookup('MEDIFLOW_WORKER_API') ||
    defaultEnvLookup('MEDIFLOW_LICENSE_API_URL') ||
    DEFAULT_WORKER_URL
  ).replace(/\/+$/, '');
}

export function parseExpiryTimestamp(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  let s = String(expiresAt).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}[\sT]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  } else if (s.includes(' ') && !s.endsWith('Z') && !/[+\-]\d{2}:?\d{2}$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  }
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}

export type ProductEdition = 'SINGLE_USER' | 'MULTI_USER';

export const EDITION_NAMES: Record<ProductEdition, string> = {
  SINGLE_USER: 'MediFlow DZ SOLO',
  MULTI_USER: 'MediFlow DZ CLINIC',
};

export function normalizeProductEdition(raw: unknown): ProductEdition {
  const clean = String(raw || '').trim().toUpperCase();
  return clean === 'SINGLE_USER' ? 'SINGLE_USER' : 'MULTI_USER';
}

export function getEditionCommercialName(edition: ProductEdition | unknown): string {
  const norm = normalizeProductEdition(edition);
  return EDITION_NAMES[norm];
}

export interface WorkerVerifyResponse {
  valid: boolean;
  licenseKey?: string;
  edition?: ProductEdition;
  editionName?: string;
  licenseType?: 'trial' | 'lifetime' | string | null;
  status?: string | null;
  activatedAt?: string | null;
  expiresAt?: string | null;
  expiryDate?: string | null;
  type?: string | null;
  maxDevices?: number | null;
  activeDevices?: number | null;
  isDeviceLimitReached?: boolean;
  code?: string | null;
  isUnavailable?: boolean;
  error?: string;
}

function isWorkerDeviceLimitResponse(json: Record<string, unknown> | null, status: number): boolean {
  if (!json) return false;
  if (json.isDeviceLimitReached === true || json.deviceLimitReached === true) return true;
  const code = String(json.code || json.errorCode || '').toUpperCase();
  if (
    code === 'DEVICE_LIMIT_REACHED' ||
    code === 'MAX_DEVICES_REACHED' ||
    code === 'TOO_MANY_DEVICES'
  ) {
    return true;
  }
  const msg = String(json.error || json.message || '');
  if (status === 409 && /device|appareil|poste|limit|limite|max/i.test(msg)) return true;
  return /device limit|max(?:imum)? devices|limite d['’]appareils|nombre maximal d['’]appareils|trop d['’]appareils/i.test(
    msg
  );
}

export async function callWorkerActivate(
  licenseKey: string,
  deviceId: string,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<WorkerVerifyResponse> {
  const baseUrl = getWorkerBaseUrl();
  try {
    const res = await fetchImpl(`${baseUrl}/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey, deviceId }),
      signal:
        typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? AbortSignal.timeout(7000)
          : undefined,
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status >= 500 || !json || typeof json.valid !== 'boolean') {
      return {
        valid: false,
        isUnavailable: true,
        error:
          (typeof json?.error === 'string' && json.error) ||
          (typeof json?.message === 'string' && json.message) ||
          'Service de licence temporairement inaccessible.',
      };
    }
    if (!res.ok || json.valid !== true) {
      const isDeviceLimitReached = isWorkerDeviceLimitResponse(json, res.status);
      const edition = json.edition !== undefined ? normalizeProductEdition(json.edition) : undefined;
      return {
        valid: false,
        isUnavailable: false,
        isDeviceLimitReached,
        ...(edition ? { edition, editionName: getEditionCommercialName(edition) } : {}),
        maxDevices: typeof json.maxDevices === 'number' ? json.maxDevices : null,
        activeDevices: typeof json.activeDevices === 'number' ? json.activeDevices : null,
        code: typeof json.code === 'string' ? json.code : null,
        error:
          (typeof json.error === 'string' && json.error) ||
          (typeof json.message === 'string' && json.message) ||
          (isDeviceLimitReached
            ? "Nombre maximal d'appareils atteint pour cette licence."
            : 'Clé de licence invalide, expirée ou révoquée.'),
      };
    }
    const edition = normalizeProductEdition(json.edition);
    const statusLower = String(json.status || '').trim().toLowerCase();
    if (statusLower === 'revoked' || statusLower === 'expired') {
      return {
        valid: false,
        isUnavailable: false,
        status: statusLower,
        edition,
        editionName: getEditionCommercialName(edition),
        error:
          statusLower === 'revoked'
            ? 'Cette licence a été révoquée.'
            : 'Cette licence a expiré.',
      };
    }
    const typeLower = String(json.licenseType || json.type || '').trim().toLowerCase();
    const rawExpiresAt =
      (typeof json.expiresAt === 'string' && json.expiresAt) ||
      (typeof json.expiryDate === 'string' && json.expiryDate) ||
      null;
    if (typeLower !== 'lifetime' && rawExpiresAt) {
      const expMs = parseExpiryTimestamp(rawExpiresAt);
      if (expMs !== null && Date.now() >= expMs) {
        return {
          valid: false,
          isUnavailable: false,
          status: 'expired',
          expiresAt: rawExpiresAt,
          edition,
          editionName: getEditionCommercialName(edition),
          error: 'Cette licence a expiré.',
        };
      }
    }
    return {
      ...(json as unknown as WorkerVerifyResponse),
      edition,
      editionName: getEditionCommercialName(edition),
    };
  } catch {
    return {
      valid: false,
      isUnavailable: true,
      error: 'Le serveur de validation des licences est temporairement inaccessible.',
    };
  }
}

export async function callWorkerVerify(
  licenseKey: string,
  deviceId: string,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<WorkerVerifyResponse> {
  const baseUrl = getWorkerBaseUrl();
  try {
    const res = await fetchImpl(`${baseUrl}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey, deviceId }),
      signal:
        typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? AbortSignal.timeout(7000)
          : undefined,
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status >= 500 || !json || typeof json.valid !== 'boolean') {
      return {
        valid: false,
        isUnavailable: true,
        error:
          (typeof json?.error === 'string' && json.error) ||
          (typeof json?.message === 'string' && json.message) ||
          'Impossible de vérifier la licence auprès du serveur officiel.',
      };
    }
    if (!res.ok || json.valid !== true) {
      const isDeviceLimitReached = isWorkerDeviceLimitResponse(json, res.status);
      const edition = json.edition !== undefined ? normalizeProductEdition(json.edition) : undefined;
      return {
        valid: false,
        isUnavailable: false,
        isDeviceLimitReached,
        ...(edition ? { edition, editionName: getEditionCommercialName(edition) } : {}),
        maxDevices: typeof json.maxDevices === 'number' ? json.maxDevices : null,
        activeDevices: typeof json.activeDevices === 'number' ? json.activeDevices : null,
        code: typeof json.code === 'string' ? json.code : null,
        error:
          (typeof json.error === 'string' && json.error) ||
          (typeof json.message === 'string' && json.message) ||
          'Licence invalide, expirée ou révoquée.',
      };
    }
    const edition = normalizeProductEdition(json.edition);
    const statusLower = String(json.status || '').trim().toLowerCase();
    if (statusLower === 'revoked' || statusLower === 'expired') {
      return {
        valid: false,
        isUnavailable: false,
        status: statusLower,
        edition,
        editionName: getEditionCommercialName(edition),
        error:
          statusLower === 'revoked'
            ? 'Cette licence a été révoquée.'
            : 'Cette licence a expiré.',
      };
    }
    const typeLower = String(json.licenseType || json.type || '').trim().toLowerCase();
    const rawExpiresAt =
      (typeof json.expiresAt === 'string' && json.expiresAt) ||
      (typeof json.expiryDate === 'string' && json.expiryDate) ||
      null;
    if (typeLower !== 'lifetime' && rawExpiresAt) {
      const expMs = parseExpiryTimestamp(rawExpiresAt);
      if (expMs !== null && Date.now() >= expMs) {
        return {
          valid: false,
          isUnavailable: false,
          status: 'expired',
          expiresAt: rawExpiresAt,
          edition,
          editionName: getEditionCommercialName(edition),
          error: 'Cette licence a expiré.',
        };
      }
    }
    return {
      ...(json as unknown as WorkerVerifyResponse),
      edition,
      editionName: getEditionCommercialName(edition),
    };
  } catch {
    return {
      valid: false,
      isUnavailable: true,
      error: 'Impossible de vérifier la licence auprès du serveur officiel.',
    };
  }
}

export function evaluateDeviceOfflineGrace(
  activeDeviceRow: { last_verified_at?: string | null; last_activity_at?: string | null } | null,
  storedExpiresAt: string | null | undefined,
  fallbackLastVerifiedAt: number | string | null = null
): { allowed: boolean; isOfflineGraceExpired?: boolean; lastVerifiedAt?: number; error?: string } {
  if (!activeDeviceRow) {
    return {
      allowed: false,
      error:
        'Impossible de vérifier la licence auprès du serveur officiel. Connexion Internet requise pour autoriser ce poste.',
    };
  }

  if (storedExpiresAt) {
    const expMs = parseExpiryTimestamp(storedExpiresAt);
    if (expMs !== null && Date.now() >= expMs) {
      return { allowed: false, error: 'Cette licence a expiré.' };
    }
  }

  const fallbackMs =
    Number.isFinite(Number(fallbackLastVerifiedAt)) && Number(fallbackLastVerifiedAt) > 0
      ? Number(fallbackLastVerifiedAt)
      : null;

  const recordedTs =
    parseExpiryTimestamp(activeDeviceRow.last_verified_at) ??
    fallbackMs ??
    parseExpiryTimestamp(activeDeviceRow.last_activity_at);

  if (recordedTs === null) {
    return {
      allowed: false,
      isOfflineGraceExpired: true,
      error:
        'Période de grâce hors-ligne (24h) dépassée. Veuillez vous connecter à Internet pour vérifier votre licence.',
    };
  }

  if (Date.now() - recordedTs <= OFFLINE_GRACE_MS) {
    return { allowed: true, lastVerifiedAt: recordedTs };
  }

  return {
    allowed: false,
    isOfflineGraceExpired: true,
    error:
      'Période de grâce hors-ligne (24h) dépassée. Veuillez vous connecter à Internet pour vérifier votre licence.',
  };
}
