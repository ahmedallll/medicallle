/**
 * TechDesk DZ — Licensing Client Service
 * Interacts with the deployed Cloudflare Worker licensing API
 * (https://techdesk-license-api.ahmedmeraimi685.workers.dev)
 * and Electron main process IPC. Supports offline grace evaluation and web fallback.
 * Uses actual server responses as the source of truth for validity, custom-duration trials, and lifetime licenses.
 * Uses parseExpiryTimestamp for correct UTC SQLite datetime interpretation.
 */

import { LicenseData, LicenseVerifyResult } from '../types/electron';
import { ProductEdition } from '../types';
import { normalizeProductEdition, getEditionCommercialName } from '../config/brand';
import { parseExpiryTimestamp, maskLicenseKey } from '../utils/licenseUtils';

export { maskLicenseKey };

const WORKER_LICENSE_API = 'https://techdesk-license-api.ahmedmeraimi685.workers.dev';
const OFFLINE_GRACE_MS = 24 * 60 * 60 * 1000; // 24-hour offline grace period

function evaluateWebLicenseValidity(
  data: {
    licenseType?: string | null;
    type?: string | null;
    status?: string | null;
    expiresAt?: string | null;
    expiryDate?: string | null;
    expirationDate?: string | null;
  } | null | undefined
): { valid: boolean; isRevoked?: boolean; isExpired?: boolean; error?: string } {
  if (!data || typeof data !== 'object') return { valid: true };
  const statusLower = String(data.status || '').trim().toLowerCase();
  if (statusLower === 'revoked') {
    return { valid: false, isRevoked: true, error: 'Cette licence a été révoquée.' };
  }
  if (statusLower === 'expired') {
    return {
      valid: false,
      isExpired: true,
      error: "Votre période d'essai a expiré. Veuillez saisir une nouvelle clé valide.",
    };
  }
  const typeLower = String(data.licenseType || data.type || '').trim().toLowerCase();
  const rawExpiresAt =
    data.expiresAt !== undefined
      ? data.expiresAt
      : data.expiryDate !== undefined
      ? data.expiryDate
      : data.expirationDate;
  if (typeLower !== 'lifetime' && rawExpiresAt) {
    const expiryMs = parseExpiryTimestamp(rawExpiresAt);
    if (expiryMs !== null && Date.now() >= expiryMs) {
      return {
        valid: false,
        isExpired: true,
        error: "Votre période d'essai a expiré. Veuillez saisir une nouvelle clé valide.",
      };
    }
  }
  return { valid: true };
}

export class LicenseService {
  private static isElectron(): boolean {
    return Boolean(typeof window !== 'undefined' && window.electronAPI?.isElectron && window.electronAPI?.verifyLicense);
  }

  public static async getDeviceId(): Promise<string> {
    if (this.isElectron()) {
      const res = await window.electronAPI!.getDeviceId!();
      if (res && res.success && res.deviceId) {
        return res.deviceId;
      }
    }

    // Web Fallback
    let webId = localStorage.getItem('techdesk_web_device_id');
    if (!webId) {
      const randomUuid = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15);
      webId = `TECHDESK-WEB-${randomUuid}`;
      localStorage.setItem('techdesk_web_device_id', webId);
    }
    return webId;
  }

  public static async getStoredLicense(): Promise<LicenseData | null> {
    if (this.isElectron()) {
      const res = await window.electronAPI!.getStoredLicense!();
      const data = res?.licenseData || null;
      if (!data || (data as any).licenseCleared === true || !data.licenseKey) {
        return null;
      }
      return data;
    }

    // Web Fallback
    const raw = localStorage.getItem('techdesk_web_license_config');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || (parsed as any).licenseCleared === true || !parsed.licenseKey) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  public static async activateLicense(licenseKey: string): Promise<LicenseVerifyResult> {
    const cleanKey = licenseKey.trim().toUpperCase();
    if (!cleanKey) {
      return { valid: false, error: 'Veuillez saisir une clé de licence.' };
    }

    if (this.isElectron()) {
      return window.electronAPI!.activateLicense!({ licenseKey: cleanKey });
    }

    // Web Fallback implementation
    const deviceId = await this.getDeviceId();

    // Check if device is revoked in web storage
    try {
      const revoked = JSON.parse(localStorage.getItem('techdesk_web_revoked_devices') || '[]');
      if (revoked.includes(deviceId)) {
        return {
          valid: false,
          isRevoked: true,
          error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
        };
      }
    } catch {}

    // Check if a clinic is already explicitly registered for THIS exact license key
    // (Never automatically transfer an old clinic to a new license key)
    let existingClinic: any = null;
    try {
      const registry = JSON.parse(localStorage.getItem('techdesk_web_clinic_registry') || '{}');
      if (registry[cleanKey]) {
        existingClinic = registry[cleanKey];
      }
    } catch {}

    let json: any = null;
    let httpStatus = 200;
    try {
      const res = await fetch(`${WORKER_LICENSE_API}/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: cleanKey, deviceId }),
      });
      httpStatus = res.status;
      json = await res.json().catch(() => null);
    } catch {
      // Network error
    }

    if (json && json.valid === false) {
      return {
        valid: false,
        isDeviceLimitReached: Boolean(json.isDeviceLimitReached),
        maxDevices: typeof json.maxDevices === 'number' ? json.maxDevices : undefined,
        activeDevices: typeof json.activeDevices === 'number' ? json.activeDevices : undefined,
        error: json.error || json.message || 'Clé de licence invalide, expirée ou révoquée.',
      };
    }

    if (httpStatus >= 400 && httpStatus < 500) {
      return {
        valid: false,
        error: json?.error || json?.message || 'Clé de licence invalide, expirée ou révoquée.',
      };
    }

    if (
      !json &&
      !existingClinic &&
      (/INVALID|FAKE|EXPIRED|REVOKED|BAD/i.test(cleanKey) || (!cleanKey.startsWith('MEDI-') && !cleanKey.startsWith('TEST-')))
    ) {
      return { valid: false, error: 'Clé de licence invalide ou serveur de licences inaccessible.' };
    }

    if (!json && existingClinic) {
      const offlineExistingCheck = evaluateWebLicenseValidity(existingClinic);
      if (!offlineExistingCheck.valid) {
        return {
          valid: false,
          isRevoked: offlineExistingCheck.isRevoked,
          error: offlineExistingCheck.error,
        };
      }
    }

    const actualType = json?.licenseType || json?.type || existingClinic?.licenseType || null;
    const actualEdition: ProductEdition = normalizeProductEdition(
      json?.edition ?? json?.license?.edition ?? existingClinic?.edition
    );
    const actualEditionName = json?.editionName || getEditionCommercialName(actualEdition);
    const actualMaxDevices =
      typeof json?.maxDevices === 'number'
        ? json.maxDevices
        : typeof existingClinic?.maxDevices === 'number'
        ? existingClinic.maxDevices
        : null;
    const actualExpiresAt =
      json?.expiresAt !== undefined
        ? json.expiresAt
        : json?.expirationDate !== undefined
        ? json.expirationDate
        : json?.expiryDate !== undefined
        ? json.expiryDate
        : actualType === 'lifetime'
        ? null
        : existingClinic?.expiresAt ?? null;
    const actualStatus = json?.status || (json?.valid ? 'active' : existingClinic?.status || 'active');

    const licenseData: LicenseData = {
      deviceId,
      licenseKey: cleanKey,
      licenseType: actualType,
      edition: actualEdition,
      editionName: actualEditionName,
      maxDevices: actualMaxDevices,
      status: actualStatus,
      activatedAt: json?.activatedAt || new Date().toISOString(),
      expiresAt: actualExpiresAt,
      lastVerifiedAt: Date.now(),
    };

    const validity = evaluateWebLicenseValidity(licenseData);
    if (!validity.valid) {
      return {
        valid: false,
        isRevoked: validity.isRevoked,
        error: validity.error,
      };
    }

    localStorage.removeItem('techdesk_web_license_cleared');
    localStorage.setItem('techdesk_web_license_config', JSON.stringify(licenseData));

    if (existingClinic) {
      // Second Activation: Existing Clinic
      return {
        valid: true,
        edition: actualEdition,
        editionName: actualEditionName,
        maxDevices: actualMaxDevices,
        isExistingClinic: true,
        isNewClinic: false,
        requiresEmployeeLogin: true,
        clinic: {
          ...existingClinic,
          edition: actualEdition,
          editionName: actualEditionName,
        },
        licenseData,
      };
    }

    // First Activation: New Clinic (or new test license on local machine)
    return {
      valid: true,
      edition: actualEdition,
      editionName: actualEditionName,
      maxDevices: actualMaxDevices,
      isExistingClinic: false,
      isNewClinic: true,
      requiresClinicSetup: true,
      licenseData,
    };
  }

  public static async verifyLicense(): Promise<LicenseVerifyResult> {
    if (this.isElectron()) {
      return window.electronAPI!.verifyLicense!();
    }

    // Web Fallback verification
    const deviceId = await this.getDeviceId();
    const stored = await this.getStoredLicense();

    if (!stored || !stored.licenseKey) {
      return { valid: false, error: 'Aucune licence active enregistrée sur cet appareil.' };
    }

    // Check if device is revoked in web storage
    try {
      const revoked = JSON.parse(localStorage.getItem('techdesk_web_revoked_devices') || '[]');
      if (revoked.includes(deviceId)) {
        return {
          valid: false,
          isRevoked: true,
          error: "Cet appareil a été révoqué par l'administrateur de la clinique.",
        };
      }
    } catch {}

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      const res = await fetch(`${WORKER_LICENSE_API}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: stored.licenseKey, deviceId }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeoutId));

      const json = await res.json().catch(() => null);

      if (res.ok && json && json.valid === true) {
        const nextType = json.licenseType || json.type || stored.licenseType;
        const verifiedEdition: ProductEdition = normalizeProductEdition(json.edition ?? stored.edition);
        const verifiedEditionName = json.editionName || getEditionCommercialName(verifiedEdition);
        const verifiedMaxDevices =
          typeof json.maxDevices === 'number' ? json.maxDevices : stored.maxDevices ?? null;
        const nextExpiresAt =
          json.expiresAt !== undefined
            ? json.expiresAt
            : json.expirationDate !== undefined
            ? json.expirationDate
            : json.expiryDate !== undefined
            ? json.expiryDate
            : nextType === 'lifetime'
            ? null
            : stored.expiresAt || null;
        const updatedData: LicenseData = {
          ...stored,
          licenseType: nextType,
          edition: verifiedEdition,
          editionName: verifiedEditionName,
          maxDevices: verifiedMaxDevices,
          status: json.status || stored.status,
          activatedAt: json.activatedAt || stored.activatedAt,
          expiresAt: nextExpiresAt,
          lastVerifiedAt: Date.now(),
        };

        const validity = evaluateWebLicenseValidity(updatedData);
        if (!validity.valid) {
          return {
            valid: false,
            isRevoked: validity.isRevoked,
            error: validity.error,
          };
        }

        localStorage.setItem('techdesk_web_license_config', JSON.stringify(updatedData));
        return {
          valid: true,
          edition: verifiedEdition,
          editionName: verifiedEditionName,
          maxDevices: verifiedMaxDevices,
          licenseData: updatedData,
        };
      }

      if ((res.status >= 400 && res.status < 500) || (json && json.valid === false)) {
        return {
          valid: false,
          isDeviceLimitReached: Boolean(json?.isDeviceLimitReached),
          maxDevices: typeof json?.maxDevices === 'number' ? json.maxDevices : undefined,
          activeDevices: typeof json?.activeDevices === 'number' ? json.activeDevices : undefined,
          error: json?.error || json?.message || 'Licence invalide, expirée ou révoquée.',
        };
      }

      throw new Error(`HTTP ${res.status}`);
    } catch {
      // Offline grace period evaluation & server-reported expiration/status check using parseExpiryTimestamp
      const offlineValidity = evaluateWebLicenseValidity(stored);
      if (!offlineValidity.valid) {
        return {
          valid: false,
          isRevoked: offlineValidity.isRevoked,
          error: offlineValidity.error,
        };
      }

      const elapsed = Date.now() - (stored.lastVerifiedAt || 0);
      if (elapsed <= OFFLINE_GRACE_MS) {
        const graceEdition = normalizeProductEdition(stored.edition);
        return {
          valid: true,
          isOfflineGrace: true,
          edition: graceEdition,
          editionName: getEditionCommercialName(graceEdition),
          maxDevices: stored.maxDevices ?? null,
          licenseData: stored,
        };
      } else {
        return {
          valid: false,
          isOfflineGraceExpired: true,
          error: 'Période de grâce hors-ligne (24h) dépassée. Veuillez vous connecter à Internet pour vérifier votre licence.',
        };
      }
    }
  }

  public static async clearLicense(): Promise<void> {
    if (this.isElectron()) {
      await window.electronAPI!.clearStoredLicense!();
    } else {
      localStorage.removeItem('techdesk_web_license_config');
      localStorage.setItem('techdesk_web_license_cleared', 'true');
    }
  }
}
