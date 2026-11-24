/**
 * MediFlow DZ — Centralized Brand & Application Configuration
 */

import type { ProductEdition } from '../types';

export const EDITION_COMMERCIAL_NAMES: Record<ProductEdition, string> = {
  SINGLE_USER: 'MediFlow DZ SOLO',
  MULTI_USER: 'MediFlow DZ CLINIC',
};

export function normalizeProductEdition(value: unknown): ProductEdition {
  if (typeof value === 'string') {
    const clean = value.trim().toUpperCase();
    if (clean === 'SINGLE_USER' || clean === 'SOLO' || clean === 'SINGLE') {
      return 'SINGLE_USER';
    }
  }
  return 'MULTI_USER';
}

export function getEditionCommercialName(edition: unknown): string {
  return EDITION_COMMERCIAL_NAMES[normalizeProductEdition(edition)];
}

export function isSoloEdition(edition: unknown): boolean {
  return normalizeProductEdition(edition) === 'SINGLE_USER';
}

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
