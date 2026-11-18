/**
 * MediFlow DZ — Unified Medical Document Header Component
 * Renders professional clinic branding, cabinet logo, doctor credentials, and contacts.
 * Works seamlessly across screen previews, browser printing, and Electron PDF exports.
 */

import React from 'react';
import { Building2 } from 'lucide-react';
import { ClinicSettings, PaperSize } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';

interface MedicalDocumentHeaderProps {
  settings: ClinicSettings;
  /** Layout mode: 'standard' for A4/portrait docs, 'compact' for prescriptions/A5, 'receipt' for 80mm/compact bills */
  variant?: 'standard' | 'compact' | 'receipt';
  /** Explicit paper size override ('A4' | 'A5') for medical documents */
  paperSize?: PaperSize;
  /** Optional override document title */
  documentTitle?: string;
  /** Accent color: defaults to blue */
  accentColor?: 'blue' | 'slate' | 'emerald';
  className?: string;
}

export const MedicalDocumentHeader: React.FC<MedicalDocumentHeaderProps> = ({
  settings,
  variant = 'standard',
  paperSize,
  documentTitle,
  accentColor = 'blue',
  className = '',
}) => {
  const { language, dir } = useTranslation();
  const isAr = language === 'ar';
  const logoUrl = settings.logo?.trim();
  const cleanDocName = (settings.doctorName || '').replace(/^Dr\.?\s*|^د\.\s*/i, '');
  const doctorTitle = cleanDocName ? (isAr ? `د. ${cleanDocName}` : `Dr. ${cleanDocName}`) : '';
  const defaultClinic = isAr ? 'عيادة طبية' : 'Cabinet Médical';
  const defaultSpecialty = isAr ? 'طب عام' : 'Médecine Générale';
  const resolvedClinicName = (settings.printHeaderTitle || '').trim() || settings.clinicName || defaultClinic;
  const resolvedSubtitle = (settings.printHeaderSubtitle || '').trim();
  const telPrefix = isAr ? 'الهاتف:' : 'Tél:';
  const emailPrefix = isAr ? 'البريد:' : 'Email:';
  const logoAlt = isAr ? 'شعار العيادة' : 'Logo du Cabinet';

  const borderClass =
    accentColor === 'slate'
      ? 'border-slate-800'
      : accentColor === 'emerald'
      ? 'border-emerald-600'
      : 'border-blue-600';

  if (variant === 'receipt') {
    return (
      <div dir={dir} className={`text-center border-b border-slate-300 pb-3 ${className}`}>
        {logoUrl ? (
          <div className="flex justify-center mb-2">
            <img
              src={logoUrl}
              alt={logoAlt}
              className="max-h-12 max-w-[140px] object-contain"
              onError={(e) => {
                // If logo fails to load, gracefully hide without breaking layout
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          </div>
        ) : null}
        <h1 className="text-sm font-bold uppercase tracking-wider text-slate-900">
          {settings.clinicName || defaultClinic}
        </h1>
        {doctorTitle && (
          <p className="text-xs font-semibold text-slate-700">
            {doctorTitle}
          </p>
        )}
        {settings.specialty && (
          <p className="text-2xs text-slate-600 font-medium">{settings.specialty}</p>
        )}
        <p className="text-2xs text-slate-500 mt-0.5">
          {[settings.address, settings.phone && `${telPrefix} ${settings.phone}`].filter(Boolean).join(' • ')}
        </p>
      </div>
    );
  }

  const effectiveVariant = paperSize === 'A5' ? 'compact' : paperSize === 'A4' ? 'standard' : variant;

  if (effectiveVariant === 'compact') {
    // A5 compact layout: tuned horizontal footprint, concise typography & balanced logo sizing
    return (
      <div dir={dir} data-header-size="A5" className={`border-b-2 ${borderClass} pb-2.5 ${className}`}>
        <div className="flex items-center justify-between gap-3">
          {/* Start: Cabinet Logo or Fallback Medical Icon */}
          <div className="shrink-0 flex items-center justify-center">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt={logoAlt}
                className="max-h-14 max-w-[112px] object-contain rounded-sm"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            ) : (
              <div className="w-11 h-11 rounded-lg bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center print:border-slate-300 print:text-slate-700">
                <Building2 className="w-5 h-5" />
              </div>
            )}
          </div>

          {/* End: Clinic details */}
          <div className="flex-1 text-end min-w-0">
            <h1 className="text-sm sm:text-base font-bold uppercase tracking-wide text-slate-900 leading-tight">
              {resolvedClinicName}
            </h1>
            {doctorTitle && (
              <h2 className="text-xs font-bold text-blue-900 print:text-slate-900 mt-0.5">
                {doctorTitle}
              </h2>
            )}
            <p className="text-[11px] font-semibold text-slate-700">
              {settings.specialty || defaultSpecialty}
            </p>
            {resolvedSubtitle && (
              <p className="text-[10px] text-slate-600 mt-0.5">{resolvedSubtitle}</p>
            )}
            {settings.orderNumber && (
              <p className="text-[10px] font-mono text-slate-500">
                {isAr ? 'رقم التسجيل:' : 'N° Ordre:'} <span dir="ltr">{settings.orderNumber}</span>
              </p>
            )}
            <p className="text-[10px] text-slate-600 mt-0.5">
              {[settings.address, settings.phone && `${telPrefix} ${settings.phone}`].filter(Boolean).join(' • ')}
            </p>
          </div>
        </div>

        {documentTitle && (
          <div className="text-center mt-2.5 pt-1.5 border-t border-slate-100 print:border-slate-200">
            <span className="text-xs font-bold uppercase tracking-widest text-slate-800">
              {documentTitle}
            </span>
          </div>
        )}
      </div>
    );
  }

  // Standard A4 Layout (Documents, Certificats, Bilans, Factures)
  return (
    <div dir={dir} className={`border-b-2 ${borderClass} pb-4 ${className}`}>
      <div className="flex items-center justify-between gap-6">
        {/* Logo / Medical Emblem */}
        <div className="shrink-0 flex items-center justify-center">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt={logoAlt}
              className="max-h-20 max-w-[160px] object-contain rounded-md"
              onError={(e) => {
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          ) : (
            <div className="w-16 h-16 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center print:border-slate-300 print:text-slate-700">
              <Building2 className="w-8 h-8" />
            </div>
          )}
        </div>

        {/* Clinic & Physician Identity */}
        <div className="flex-1 text-end">
          <h1 className="text-lg sm:text-xl font-black uppercase tracking-wider text-slate-900 font-sans">
            {settings.clinicName || defaultClinic}
          </h1>
          {doctorTitle && (
            <h2 className="text-sm sm:text-base font-bold text-blue-900 print:text-slate-900 mt-1 font-sans">
              {doctorTitle}
            </h2>
          )}
          <p className="text-xs font-semibold text-slate-700 font-sans">
            {settings.specialty || defaultSpecialty}
          </p>
          {settings.orderNumber && (
            <p className="text-2xs font-mono text-slate-500">
              {isAr ? 'رقم التسجيل في عمادة الأطباء:' : "N° d'Inscription à l'Ordre:"}{' '}
              <span dir="ltr">{settings.orderNumber}</span>
            </p>
          )}
          <p className="text-xs text-slate-600 mt-1 font-sans">
            {settings.address}
          </p>
          <p className="text-2xs text-slate-500 font-sans mt-0.5">
            {[settings.phone && `${telPrefix} ${settings.phone}`, settings.email && `${emailPrefix} ${settings.email}`].filter(Boolean).join(' • ')}
          </p>
        </div>
      </div>

      {documentTitle && (
        <div className="text-center mt-4 pt-2 border-t border-slate-100 print:border-slate-200">
          <span className="text-sm font-bold uppercase tracking-widest text-slate-900">
            {documentTitle}
          </span>
        </div>
      )}
    </div>
  );
};
