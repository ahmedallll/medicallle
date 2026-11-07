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
    primary: '#2563EB',      // Medical Blue
    primaryHover: '#1D4ED8',
    darkNavy: '#172B4D',     // Deep Navy
    accentCyan: '#06B6D4',   // Cyan / Teal
    success: '#059669',
    warning: '#D97706',
    danger: '#DC2626',
    surfaceBg: '#F8FAFC',
    cardBg: '#FFFFFF',
    border: '#E2E8F0',
  },
  meta: {
    appId: 'dz.mediflow.app',
    productName: 'MediFlow DZ',
    installerName: 'MediFlow-DZ-Setup.exe',
  },
  defaultClinic: {
    name: 'Cabinet Médical MediFlow',
    doctorName: 'Dr. A. Benali',
    specialty: 'Médecine Générale',
    phone: '0550 12 34 56',
    email: 'contact@mediflow-dz.com',
    address: '12 Rue Didouche Mourad, Alger',
    wilaya: 'Alger (16)',
    orderNumber: 'MD-16-8924',
    receiptFooter: 'Cabinet Médical — Suivi et consultations sur rendez-vous. Bon rétablissement !',
  },
};
export const BRAND = BRAND_CONFIG;
