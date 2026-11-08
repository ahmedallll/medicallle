/**
 * MediFlow DZ — Unified Medical Document Header Component
 * Renders professional clinic branding, cabinet logo, doctor credentials, and contacts.
 * Works seamlessly across screen previews, browser printing, and Electron PDF exports.
 */

import React from 'react';
import { Building2 } from 'lucide-react';
import { ClinicSettings } from '../../types';

interface MedicalDocumentHeaderProps {
  settings: ClinicSettings;
  /** Layout mode: 'standard' for A4/portrait docs, 'compact' for prescriptions/A5, 'receipt' for 80mm/compact bills */
  variant?: 'standard' | 'compact' | 'receipt';
  /** Optional override document title */
  documentTitle?: string;
  /** Accent color: defaults to blue */
  accentColor?: 'blue' | 'slate' | 'emerald';
  className?: string;
}

export const MedicalDocumentHeader: React.FC<MedicalDocumentHeaderProps> = ({
  settings,
  variant = 'standard',
  documentTitle,
  accentColor = 'blue',
  className = '',
}) => {
  const logoUrl = settings.logo?.trim();
  const borderClass =
    accentColor === 'slate'
      ? 'border-slate-800'
      : accentColor === 'emerald'
      ? 'border-emerald-600'
      : 'border-blue-600';

  if (variant === 'receipt') {
    return (
      <div className={`text-center border-b border-slate-300 pb-3 ${className}`}>
        {logoUrl ? (
          <div className="flex justify-center mb-2">
            <img
              src={logoUrl}
              alt="Logo Cabinet"
              className="max-h-12 max-w-[140px] object-contain"
              onError={(e) => {
                // If logo fails to load, gracefully hide without breaking layout
                (e.target as HTMLElement).style.display = 'none';
              }}
            />
          </div>
        ) : null}
        <h1 className="text-sm font-bold uppercase tracking-wider text-slate-900">
          {settings.clinicName || 'Cabinet Médical'}
        </h1>
        {settings.doctorName && (
          <p className="text-xs font-semibold text-slate-700">
            Dr. {settings.doctorName.replace(/^Dr\.?\s*/i, '')}
          </p>
        )}
        {settings.specialty && (
          <p className="text-2xs text-slate-600 font-medium">{settings.specialty}</p>
        )}
        <p className="text-2xs text-slate-500 mt-0.5">
          {[settings.address, settings.phone && `Tél: ${settings.phone}`].filter(Boolean).join(' • ')}
        </p>
      </div>
    );
  }

  if (variant === 'compact') {
    // A5 Prescription layout: horizontal flex with Logo on left and Cabinet/Doctor details
    return (
      <div className={`border-b-2 ${borderClass} pb-3.5 ${className}`}>
        <div className="flex items-center justify-between gap-4">
          {/* Left: Cabinet Logo or Fallback Medical Icon */}
          <div className="shrink-0 flex items-center justify-center">
            {logoUrl ? (
              <img
                src={logoUrl}
                alt="Logo du Cabinet"
                className="max-h-16 max-w-[120px] object-contain rounded-sm"
                onError={(e) => {
                  (e.target as HTMLElement).style.display = 'none';
                }}
              />
            ) : (
              <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center print:border-slate-300 print:text-slate-700">
                <Building2 className="w-6 h-6" />
              </div>
            )}
          </div>

          {/* Center/Right: Clinic details */}
          <div className="flex-1 text-center sm:text-end">
            <h1 className="text-base sm:text-lg font-bold uppercase tracking-wide text-slate-900">
              {settings.clinicName || 'Cabinet Médical'}
            </h1>
            <h2 className="text-xs sm:text-sm font-bold text-blue-900 print:text-slate-900 mt-0.5">
              Dr. {settings.doctorName.replace(/^Dr\.?\s*/i, '')}
            </h2>
            <p className="text-xs font-semibold text-slate-700">
              {settings.specialty || 'Médecine Générale'}
            </p>
            {settings.orderNumber && (
              <p className="text-2xs font-mono text-slate-500">
                N° Ordre: {settings.orderNumber}
              </p>
            )}
            <p className="text-2xs text-slate-600 mt-1">
              {[settings.address, settings.phone && `Tél: ${settings.phone}`].filter(Boolean).join(' • ')}
            </p>
          </div>
        </div>

        {documentTitle && (
          <div className="text-center mt-3 pt-2 border-t border-slate-100 print:border-slate-200">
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
    <div className={`border-b-2 ${borderClass} pb-4 ${className}`}>
      <div className="flex items-center justify-between gap-6">
        {/* Logo / Medical Emblem */}
        <div className="shrink-0 flex items-center justify-center">
          {logoUrl ? (
            <img
              src={logoUrl}
              alt="Logo du Cabinet"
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
            {settings.clinicName || 'Cabinet Médical'}
          </h1>
          <h2 className="text-sm sm:text-base font-bold text-blue-900 print:text-slate-900 mt-1 font-sans">
            Dr. {settings.doctorName.replace(/^Dr\.?\s*/i, '')}
          </h2>
          <p className="text-xs font-semibold text-slate-700 font-sans">
            {settings.specialty || 'Médecine Générale'}
          </p>
          {settings.orderNumber && (
            <p className="text-2xs font-mono text-slate-500">
              N° d'Inscription à l'Ordre: {settings.orderNumber}
            </p>
          )}
          <p className="text-xs text-slate-600 mt-1 font-sans">
            {settings.address}
          </p>
          <p className="text-2xs text-slate-500 font-sans mt-0.5">
            {[settings.phone && `Tél: ${settings.phone}`, settings.email && `Email: ${settings.email}`].filter(Boolean).join(' • ')}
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
