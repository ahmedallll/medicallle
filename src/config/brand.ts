/**
 * MediFlow DZ — Centralized Brand & Application Configuration
 */

export const BRAND_CONFIG = {
  name: 'MediFlow DZ',
  shortName: 'MediFlow',
  tagline: 'La gestion médicale, simplement.',
  taglineAr: 'الإدارة الطبية بكل بساطة.',
  description: 'Une solution complète pour moderniser votre cabinet médical.',
  secondaryDescription: 'Une solution complète pour moderniser votre cabinet médical en Algérie.',
  descriptionAr: 'حل شامل ومتكامل لتحديث وإدارة عيادتكم الطبية في الجزائر.',
  version: '1.0.0',
  year: '2026',
  copyright: '© 2026 MediFlow DZ. Tous droits réservés.',
  country: 'Algérie',
  currency: 'DA',
  currencyAr: 'دج',
  colors: {
    primary: '#1265F4',        // MediFlow Blue
    secondaryBlue: '#087FCB',  // MediFlow Cyan/Blue
    teal: '#08B89B',           // MediFlow Teal
    green: '#10B981',          // MediFlow Green
    primaryHover: '#0F56D9',
    darkNavy: '#0F172A',       // Deep Navy
    accentCyan: '#08B89B',
    success: '#10B981',
    warning: '#D97706',
    danger: '#DC2626',
    surfaceBg: '#F8FAFC',
    cardBg: '#FFFFFF',
    border: '#E2E8F0',
    gradient: 'linear-gradient(120deg, #1265F4 0%, #087FCB 45%, #10B981 100%)',
  },
  meta: {
    appId: 'dz.mediflow.app',
    productName: 'MediFlow DZ',
    installerName: 'MediFlow-DZ-Setup.exe',
  },
  defaultClinic: {
    name: '',
    doctorName: '',
    specialty: '',
    phone: '',
    email: '',
    address: '',
    wilaya: '',
    orderNumber: '',
    receiptFooter: 'Cabinet Médical — Suivi et consultations sur rendez-vous.',
  },
};
export const BRAND = BRAND_CONFIG;

export type ProductEdition = 'SOLO' | 'MULTI_USER' | 'SINGLE_USER';

export function normalizeProductEdition(edition: unknown): ProductEdition {
  if (edition === 'SOLO' || edition === 'single' || edition === 'SINGLE_USER') return 'SINGLE_USER';
  return 'MULTI_USER';
}

export function isSoloEdition(edition: unknown): boolean {
  return normalizeProductEdition(edition) === 'SINGLE_USER';
}

export function getEditionCommercialName(edition: unknown): string {
  return isSoloEdition(edition) ? 'Édition Solo (Cabinet Individuel)' : 'Édition Multi-Postes Cabinet';
}

