/**
 * MediFlow DZ — National Medicine Reference Catalogue Service
 * Search and management layer for the June 2026 Algerian National Nomenclature.
 * Supports offline search, multi-term accent-insensitive matching, and administrative imports.
 */

import { NationalMedicineItem } from '../types';

export interface CatalogueStats {
  totalMedicines: number;
  totalDci: number;
  totalLaboratories: number;
  totalForms: number;
  edition: string;
  importedAt: string;
}

export class MedicineCatalogueService {
  private static inMemoryCompactList: any[] | null = null;
  private static isLoadingWeb = false;
  private static webLoadPromise: Promise<any[]> | null = null;

  private static removeAccents(str: string): string {
    if (!str) return '';
    return str
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  }

  public static get isElectron(): boolean {
    return Boolean(typeof window !== 'undefined' && (window as any).electronAPI?.isElectron);
  }

  /**
   * Load compact medicine dataset for web browser fallback
   */
  private static async loadWebCatalogue(): Promise<any[]> {
    if (this.inMemoryCompactList) return this.inMemoryCompactList;
    if (this.webLoadPromise) return this.webLoadPromise;

    this.isLoadingWeb = true;
    this.webLoadPromise = (async () => {
      try {
        const res = await fetch('/data/medicines/medications.min.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        this.inMemoryCompactList = Array.isArray(data) ? data : [];
        return this.inMemoryCompactList;
      } catch (err) {
        console.warn('[MedicineCatalogueService] Web fallback load error:', err);
        return [];
      } finally {
        this.isLoadingWeb = false;
      }
    })();

    return this.webLoadPromise;
  }

  /**
   * Fast multi-term accent-insensitive search over National Medicine Reference Catalogue
   */
  public static async search(query: string, limit = 20): Promise<NationalMedicineItem[]> {
    const rawQuery = (query || '').trim();
    if (!rawQuery) return [];

    if (this.isElectron && (window as any).electronAPI?.searchMedicineCatalogue) {
      try {
        const res = await (window as any).electronAPI.searchMedicineCatalogue(rawQuery, limit);
        if (res.success && Array.isArray(res.results)) {
          return res.results;
        }
      } catch (err) {
        console.warn('[MedicineCatalogueService] Electron search failed, falling back to web:', err);
      }
    }

    // Web Browser Fallback
    const list = await this.loadWebCatalogue();
    if (!list || list.length === 0) return [];

    const normQuery = this.removeAccents(rawQuery);
    const terms = normQuery.split(/\s+/).filter(Boolean);
    if (terms.length === 0) return [];

    const matches: NationalMedicineItem[] = [];

    for (const item of list) {
      // item in medications.min.json has keys:
      // i (id), b (brand), d (dci), g (dosage), f (form), c (conditionnement), s (searchString)
      const searchStr = item.s || `${item.b} ${item.d} ${item.g} ${item.f} ${item.c}`.toLowerCase();
      const allTermsMatch = terms.every((t) => searchStr.includes(t));

      if (allTermsMatch) {
        matches.push({
          id: item.i || `min-${Math.random()}`,
          brandName: item.b || '',
          dci: item.d || '',
          dosage: item.g || '',
          form: item.f || '',
          packaging: item.c || '',
          laboratory: item.l || '',
          edition: 'juin 2026',
        });
        if (matches.length >= limit) break;
      }
    }

    return matches;
  }

  /**
   * Retrieve statistics for catalogue management view
   */
  public static async getStats(): Promise<CatalogueStats> {
    if (this.isElectron && (window as any).electronAPI?.getMedicineCatalogueStats) {
      try {
        const res = await (window as any).electronAPI.getMedicineCatalogueStats();
        if (res.success && res.stats) {
          return res.stats;
        }
      } catch (err) {
        console.warn('[MedicineCatalogueService] Electron stats error:', err);
      }
    }

    // Web mode stats fallback
    try {
      const metaRes = await fetch('/data/medicines/meta.json');
      if (metaRes.ok) {
        const meta = await metaRes.json();
        return {
          totalMedicines: meta.counts?.medications || 5381,
          totalDci: meta.counts?.dci || 1375,
          totalLaboratories: meta.counts?.laboratories || 518,
          totalForms: meta.counts?.forms || 671,
          edition: meta.edition || 'juin 2026',
          importedAt: meta.generatedAt || new Date().toISOString(),
        };
      }
    } catch {}

    return {
      totalMedicines: 5381,
      totalDci: 1375,
      totalLaboratories: 518,
      totalForms: 671,
      edition: 'juin 2026',
      importedAt: new Date().toISOString(),
    };
  }

  /**
   * Reimport default June 2026 dataset and return updated stats
   */
  public static async reimportDefaultCatalogue(): Promise<CatalogueStats> {
    await this.reimportDefault();
    return this.getStats();
  }

  /**
   * Import custom medicine dataset and return updated stats
   */
  public static async importCustomCatalogue(items: any[], editionName = 'Personnalisé'): Promise<CatalogueStats> {
    const res = await this.importCustom(items, editionName);
    if (!res.success) throw new Error(res.error || "Échec de l'importation");
    return this.getStats();
  }

  /**
   * Reimport default June 2026 dataset
   */
  public static async reimportDefault(): Promise<{ success: boolean; error?: string }> {
    if (this.isElectron && (window as any).electronAPI?.reimportNationalCatalogue) {
      return (window as any).electronAPI.reimportNationalCatalogue();
    }
    this.inMemoryCompactList = null;
    await this.loadWebCatalogue();
    return { success: true };
  }

  /**
   * Import custom medicine dataset (e.g., August 2026 update)
   */
  public static async importCustom(items: any[], editionName = 'Personnalisé'): Promise<{ success: boolean; count?: number; error?: string }> {
    if (this.isElectron && (window as any).electronAPI?.importCustomMedicineCatalogue) {
      return (window as any).electronAPI.importCustomMedicineCatalogue(items, editionName);
    }

    if (!Array.isArray(items) || items.length === 0) {
      return { success: false, error: 'Aucun médicament valide trouvé dans le fichier.' };
    }

    this.inMemoryCompactList = items.map((item, idx) => ({
      i: item.id || `custom-${idx}`,
      b: item.brandName || item.brand || item.commercialName || item.nomCommercial || item['Nom commercial'] || '',
      d: item.dci || item.substanceActive || item.DCI || '',
      g: item.dosage || item.strength || item.Dosage || '',
      f: item.form || item.forme || item.Forme || '',
      c: item.packaging || item.conditionnement || item.Conditionnement || '',
      l: item.laboratory || item.laboratoire || item.Laboratoire || '',
      s: this.removeAccents(`${item.brandName || item.commercialName || ''} ${item.dci || ''} ${item.dosage || ''} ${item.form || ''} ${item.packaging || ''}`),
    }));

    return { success: true, count: items.length };
  }
}

