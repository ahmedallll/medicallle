/**
 * TechDesk DZ — Licensing Client Service
 * Interacts with the deployed Cloudflare Worker licensing API
 * (https://techdesk-license-api.ahmedmeraimi685.workers.dev)
 * and Electron main process IPC. Supports offline grace evaluation and web fallback.
 * Uses actual server responses as the source of truth for validity, custom-duration trials, and lifetime licenses.
 * Uses parseExpiryTimestamp for correct UTC SQLite datetime interpretation.
 */

import { LicenseData, LicenseVerifyResult } from '../types/electron';
import { parseExpiryTimestamp } from '../utils/licenseUtils';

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
      return res?.licenseData || null;
    }

    // Web Fallback
    const raw = localStorage.getItem('techdesk_web_license_config');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  public static async activateLicense(licenseKey: string): Promise<LicenseVerifyResult> {
    const cleanKey = licenseKey.trim();
    if (!cleanKey) {
      return { valid: false, error: 'Veuillez saisir une clé de licence.' };
    }

    if (this.isElectron()) {
      return window.electronAPI!.activateLicense!({ licenseKey: cleanKey });
    }

    // Web Fallback implementation
    const deviceId = await this.getDeviceId();
    try {
      const res = await fetch(`${WORKER_LICENSE_API}/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: cleanKey, deviceId }),
      });

      const json = await res.json().catch(() => ({ valid: false, error: 'Réponse serveur invalide.' }));

      if (res.ok && json && json.valid === true) {
        const licenseData: LicenseData = {
          deviceId,
          licenseKey: cleanKey,
          licenseType: json.licenseType,
          status: json.status,
          activatedAt: json.activatedAt,
          expiresAt: json.expiresAt || null,
          lastVerifiedAt: Date.now(),
        };
        localStorage.setItem('techdesk_web_license_config', JSON.stringify(licenseData));
        return { valid: true, licenseData };
      } else {
        return { valid: false, error: json?.error || 'Clé de licence invalide, déjà utilisée ou révoquée.' };
      }
    } catch {
      return { valid: false, error: 'Impossible de contacter le serveur d\'activation. Vérifiez votre connexion Internet.' };
    }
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
          licenseType: json.licenseType,
          status: json.status,
          activatedAt: json.activatedAt,
          expiresAt: json.expiresAt || null,
          lastVerifiedAt: Date.now(),
        };
        localStorage.setItem('techdesk_web_license_config', JSON.stringify(updatedData));
        return { valid: true, licenseData: updatedData };
      } else {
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
    }
  }
}
