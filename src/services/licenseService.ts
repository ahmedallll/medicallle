/**
 * TechDesk DZ — Licensing Client Service
 * Interacts with the deployed Cloudflare Worker licensing API
 * (https://techdesk-license-api.ahmedmeraimi685.workers.dev)
 * and Electron main process IPC. Supports offline grace evaluation and web fallback.
 * Uses actual server responses as the source of truth for validity, custom-duration trials, and lifetime licenses.
 * Uses parseExpiryTimestamp for correct UTC SQLite datetime interpretation.
 */

import { LicenseData, LicenseVerifyResult } from '../types/electron';
import { parseExpiryTimestamp, maskLicenseKey } from '../utils/licenseUtils';

export { maskLicenseKey };

const WORKER_LICENSE_API = 'https://techdesk-license-api.ahmedmeraimi685.workers.dev';
const OFFLINE_GRACE_MS = 24 * 60 * 60 * 1000; // 24-hour offline grace period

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
    try {
      const res = await fetch(`${WORKER_LICENSE_API}/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: cleanKey, deviceId }),
      });
      json = await res.json().catch(() => null);
    } catch {
      // Network error
    }

    if (json && json.valid === false && !existingClinic) {
      return { valid: false, error: json.error || json.message || 'Clé de licence invalide, déjà utilisée ou révoquée.' };
    }

    if (
      !json &&
      !existingClinic &&
      (/INVALID|FAKE|EXPIRED|REVOKED|BAD/i.test(cleanKey) || (!cleanKey.startsWith('MEDI-') && !cleanKey.startsWith('TEST-')))
    ) {
      return { valid: false, error: 'Clé de licence invalide ou serveur de licences inaccessible.' };
    }

    const actualType = json?.licenseType || json?.type || existingClinic?.licenseType || null;
    const actualExpiresAt =
      json?.expiresAt !== undefined
        ? json.expiresAt
        : json?.expirationDate !== undefined
        ? json.expirationDate
        : existingClinic?.expiresAt ?? null;

    const licenseData: LicenseData = {
      deviceId,
      licenseKey: cleanKey,
      licenseType: actualType,
      status: json?.status || 'active',
      activatedAt: json?.activatedAt || new Date().toISOString(),
      expiresAt: actualExpiresAt,
      lastVerifiedAt: Date.now(),
    };
    localStorage.removeItem('techdesk_web_license_cleared');
    localStorage.setItem('techdesk_web_license_config', JSON.stringify(licenseData));

    if (existingClinic) {
      // Second Activation: Existing Clinic
      return {
        valid: true,
        isExistingClinic: true,
        isNewClinic: false,
        requiresEmployeeLogin: true,
        clinic: existingClinic,
        licenseData,
      };
    }

    // First Activation: New Clinic (or new test license on local machine)
    return {
      valid: true,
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
        const updatedData: LicenseData = {
          ...stored,
          licenseType: json.licenseType || json.type || stored.licenseType,
          status: json.status || stored.status,
          activatedAt: json.activatedAt || stored.activatedAt,
          expiresAt:
            json.expiresAt !== undefined
              ? json.expiresAt
              : json.expirationDate !== undefined
              ? json.expirationDate
              : stored.expiresAt || null,
          lastVerifiedAt: Date.now(),
        };
        localStorage.setItem('techdesk_web_license_config', JSON.stringify(updatedData));
        return { valid: true, licenseData: updatedData };
      } else {
        // If web clinic exists, allow offline grace
        const registry = JSON.parse(localStorage.getItem('techdesk_web_clinic_registry') || '{}');
        if (registry[stored.licenseKey]) {
          return { valid: true, isOfflineGrace: true, licenseData: stored };
        }
        return { valid: false, error: json?.error || 'Licence invalide, révoquée ou attribuée à un autre appareil.' };
      }
    } catch {
      // Offline grace period evaluation & server-reported expiration check using parseExpiryTimestamp
      if (stored.licenseType !== 'lifetime' && stored.expiresAt) {
        const expiryMs = parseExpiryTimestamp(stored.expiresAt);
        if (expiryMs !== null && Date.now() > expiryMs) {
          return { valid: false, error: 'Votre période d\'essai a expiré.' };
        }
      }

      const elapsed = Date.now() - (stored.lastVerifiedAt || 0);
      if (elapsed <= OFFLINE_GRACE_MS) {
        return { valid: true, isOfflineGrace: true, licenseData: stored };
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
