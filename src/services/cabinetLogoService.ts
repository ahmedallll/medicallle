/**
 * MediFlow DZ — Cabinet Logo Service
 * Handles secure validation, disk persistence (Electron branding/ directory & web localStorage),
 * sanitation, and deletion of clinic logos.
 */

import { StorageRepository } from './storage';
import { ClinicSettings } from '../types';

export interface LogoValidationResult {
  valid: boolean;
  error?: string;
  dataUrl?: string;
  mimeType?: string;
  fileSize?: number;
}

export interface SaveLogoResult {
  success: boolean;
  logoUrl?: string;
  error?: string;
}

const MAX_LOGO_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/svg+xml',
]);

const WEB_LOGO_STORAGE_KEY = 'mediflow_cabinet_logo_v1';

export class CabinetLogoService {
  /**
   * Validates uploaded logo file for size, MIME type, and safe structure.
   */
  public static async validateLogoFile(file: File): Promise<LogoValidationResult> {
    if (!file) {
      return { valid: false, error: 'Aucun fichier sélectionné.' };
    }

    if (file.size > MAX_LOGO_SIZE_BYTES) {
      return {
        valid: false,
        error: `L'image est trop volumineuse (${(file.size / (1024 * 1024)).toFixed(1)} Mo). La taille maximale autorisée est de 5 Mo.`,
      };
    }

    const mimeType = file.type.toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return {
        valid: false,
        error: 'Format non supporté. Veuillez choisir un fichier PNG, JPG, JPEG, WEBP ou SVG.',
      };
    }

    try {
      const dataUrl = await this.readAsDataUrl(file);

      // SVG specific security sanitization: reject scripts, external entities, dangerous tags
      if (mimeType === 'image/svg+xml') {
        const text = await file.text();
        const lower = text.toLowerCase();
        if (
          lower.includes('<script') ||
          lower.includes('javascript:') ||
          lower.includes('onload=') ||
          lower.includes('onerror=') ||
          lower.includes('<foreignobject') ||
          lower.includes('<!entity')
        ) {
          return {
            valid: false,
            error: 'Le fichier SVG contient des éléments non sécurisés (scripts ou balises non autorisées).',
          };
        }
      }

      // Verify that the image can actually be loaded by an HTML Image element
      const isValidImage = await this.testImageLoad(dataUrl);
      if (!isValidImage) {
        return {
          valid: false,
          error: "Le fichier image est corrompu ou illisible.",
        };
      }

      return {
        valid: true,
        dataUrl,
        mimeType,
        fileSize: file.size,
      };
    } catch (err: any) {
      return {
        valid: false,
        error: err?.message || "Erreur lors de la lecture de l'image.",
      };
    }
  }

  /**
   * Persistently saves the cabinet logo.
   * In Electron: copies to app user data `branding/logo_[timestamp].[ext]` via IPC.
   * In Web: stores in dedicated web storage key and links to settings.logo.
   */
  public static async saveCabinetLogo(dataUrl: string, originalName?: string): Promise<SaveLogoResult> {
    try {
      let finalLogoPath = dataUrl;

      // In Electron environment, save file to persistent app data folder 'branding'
      if (typeof window !== 'undefined' && (window as any).electronAPI?.isElectron) {
        const api = (window as any).electronAPI;
        if (typeof api.saveCabinetLogo === 'function') {
          const res = await api.saveCabinetLogo(dataUrl, originalName || 'logo.png');
          if (!res.success) {
            return { success: false, error: res.error || "Échec de l'enregistrement du logo sur disque." };
          }
          finalLogoPath = res.path || dataUrl;
        }
      } else if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(WEB_LOGO_STORAGE_KEY, dataUrl);
        } catch {
          console.warn('LocalStorage saturated for logo, keeping in db state');
        }
      }

      // Update ClinicSettings in storage repository
      const settings = StorageRepository.getSettings();
      const previousLogo = settings.logo;

      const updatedSettings: ClinicSettings = {
        ...settings,
        logo: finalLogoPath,
      };

      const saveRes = await StorageRepository.saveSettings(updatedSettings);
      if (!saveRes.success) {
        return { success: false, error: saveRes.error || "Échec de mise à jour des paramètres du cabinet." };
      }

      // Safely delete previous logo file in Electron if different
      if (
        previousLogo &&
        previousLogo !== finalLogoPath &&
        typeof window !== 'undefined' &&
        (window as any).electronAPI?.deleteCabinetLogo
      ) {
        try {
          await (window as any).electronAPI.deleteCabinetLogo(previousLogo);
        } catch (e) {
          console.warn('Could not clean up previous logo file:', e);
        }
      }

      this.dispatchLogoChangeEvent(finalLogoPath);

      return { success: true, logoUrl: finalLogoPath };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de la sauvegarde du logo.' };
    }
  }

  /**
   * Safely deletes the cabinet logo, restores fallback branding, and purges the file.
   */
  public static async removeCabinetLogo(): Promise<{ success: boolean; error?: string }> {
    try {
      const settings = StorageRepository.getSettings();
      const previousLogo = settings.logo;

      const updatedSettings: ClinicSettings = {
        ...settings,
        logo: undefined,
      };

      const saveRes = await StorageRepository.saveSettings(updatedSettings);
      if (!saveRes.success) {
        return { success: false, error: saveRes.error };
      }

      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.removeItem(WEB_LOGO_STORAGE_KEY);
        } catch {}
      }

      // Remove from disk in Electron
      if (
        previousLogo &&
        typeof window !== 'undefined' &&
        (window as any).electronAPI?.deleteCabinetLogo
      ) {
        try {
          await (window as any).electronAPI.deleteCabinetLogo(previousLogo);
        } catch (e) {
          console.warn('Error deleting old logo file:', e);
        }
      }

      this.dispatchLogoChangeEvent(undefined);

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Erreur lors de la suppression du logo.' };
    }
  }

  /**
   * Returns current active cabinet logo (or undefined if not configured).
   */
  public static getCurrentLogo(): string | undefined {
    const settings = StorageRepository.getSettings();
    if (settings.logo && settings.logo.trim()) {
      return settings.logo.trim();
    }
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(WEB_LOGO_STORAGE_KEY);
      if (stored && stored.trim()) return stored.trim();
    }
    return undefined;
  }

  /**
   * Dispatches a window event so all mounted views, TopBar, and modals update immediately
   */
  public static dispatchLogoChangeEvent(logoUrl?: string) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('mediflow_cabinet_logo_changed', {
          detail: { logoUrl },
        })
      );
    }
  }

  private static readAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(file);
    });
  }

  private static testImageLoad(src: string): Promise<boolean> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(true);
      img.onerror = () => resolve(false);
      img.src = src;
    });
  }
}
