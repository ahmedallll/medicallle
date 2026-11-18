/**
 * MediFlow DZ — Printable Medical Document Sheet (A4 & A5 Layouts)
 * Renders medical certificates, work stoppages, referral letters, lab/imaging requests,
 * and medical reports using two genuinely reorganized paper layouts:
 * - A4 (210 × 297 mm, default): Full executive A4 spacing, standard header, generous margins.
 * - A5 (148 × 210 mm): Compact demi-feuillet layout with compact header, adapted typography & margins.
 *
 * Zero CSS transform scaling is used; long multi-paragraph documents flow naturally across pages
 * with pagination-safe break rules on signature and footer zones.
 */

import React from 'react';
import { ClinicSettings, PaperSize } from '../../types';
import { formatDate } from '../../utils/formatters';
import { MedicalDocumentHeader } from '../common/MedicalDocumentHeader';
import { getMedicalDocumentPaperSize } from '../../utils/printLayout';

interface MedicalDocumentSheetProps {
  settings: ClinicSettings;
  title: string;
  date: string;
  content: string;
  reference?: string;
  language?: 'fr' | 'ar';
  paperSize?: PaperSize;
  refLabel?: string;
}

export const MedicalDocumentSheet: React.FC<MedicalDocumentSheetProps> = ({
  settings,
  title,
  date,
  content,
  reference = 'DOC-PREVIEW',
  language = 'fr',
  paperSize,
  refLabel,
}) => {
  const resolvedPaperSize: PaperSize = paperSize || getMedicalDocumentPaperSize(settings);
  const isA5 = resolvedPaperSize === 'A5';
  const isAr = language === 'ar';
  const cityLabel = settings.wilaya ? settings.wilaya.replace(/^\d+\s*-\s*/, '') : (isAr ? 'الجزائر' : 'Alger');
  const resolvedRefLabel = refLabel || (isAr ? 'المرجع' : 'Réf');
  const footerNote = (settings.printFooterNote || '').trim();

  return (
    <div
      id="printable-medical-document"
      data-paper-size={resolvedPaperSize}
      data-testid="medical-document-sheet"
      dir={isAr ? 'rtl' : 'ltr'}
      className={
        isA5
          ? 'w-full max-w-[540px] bg-white text-slate-900 p-5 sm:p-7 rounded-xl shadow-lg border border-slate-300 font-serif print:shadow-none print:border-none print:rounded-none print:w-full print:max-w-none print:p-1.5 print:m-0'
          : 'w-full max-w-[760px] bg-white text-slate-900 p-8 sm:p-12 rounded-xl shadow-xl border border-slate-300 font-serif print:shadow-none print:border-none print:rounded-none print:w-full print:max-w-none print:p-2 print:m-0'
      }
      style={{
        printColorAdjust: 'exact',
        WebkitPrintColorAdjust: 'exact',
        backgroundColor: '#FFFFFF',
        color: '#0F172A',
      }}
    >
      <div
        className={
          isA5
            ? 'flex flex-col justify-between min-h-[640px] print:min-h-[186mm]'
            : 'flex flex-col justify-between min-h-[960px] print:min-h-[268mm]'
        }
      >
        <div>
          {/* Unified Medical Document Header tailored to A4 vs A5 */}
          <MedicalDocumentHeader
            settings={settings}
            variant={isA5 ? 'compact' : 'standard'}
            paperSize={resolvedPaperSize}
            accentColor="slate"
          />

          {/* City and Date */}
          <div
            className={
              isA5
                ? 'text-end my-3 text-[11px] font-sans text-slate-700'
                : 'text-end my-6 text-xs sm:text-sm font-sans text-slate-700'
            }
          >
            {isAr ? `حرر بـ ${cityLabel}، في` : `Fait à ${cityLabel}, le`}{' '}
            <span dir="ltr" className="font-bold">
              {formatDate(date, language)}
            </span>
          </div>

          {/* Document Title */}
          <div className={isA5 ? 'text-center my-4' : 'text-center my-8'}>
            <h3
              className={
                isA5
                  ? 'text-sm sm:text-base font-bold uppercase tracking-wider text-slate-900 border-b-2 border-slate-900 inline-block pb-0.5 font-sans'
                  : 'text-lg sm:text-xl font-bold uppercase tracking-widest text-slate-900 border-b-2 border-slate-900 inline-block pb-1 font-sans'
              }
            >
              {title}
            </h3>
          </div>

          {/* Body Content — Multi-page safe flow */}
          <div
            className={
              isA5
                ? 'text-xs sm:text-[13px] leading-relaxed text-justify my-4 whitespace-pre-wrap font-sans min-h-[180px]'
                : 'text-sm sm:text-[15px] leading-relaxed text-justify my-8 whitespace-pre-wrap font-sans min-h-[280px]'
            }
          >
            {content}
          </div>
        </div>

        {/* Bottom Signature & Official Footer (Protected from mid-block page breaks) */}
        <div className="break-inside-avoid print:break-inside-avoid">
          {/* Signature zone */}
          <div
            className={
              isA5
                ? 'mt-6 pt-3 flex justify-end text-[11px] font-sans'
                : 'mt-12 pt-6 flex justify-end text-xs sm:text-sm font-sans'
            }
          >
            <div className={isA5 ? 'text-center pe-4' : 'text-center pe-8'}>
              <p className={isA5 ? 'font-semibold text-slate-800 mb-9' : 'font-semibold text-slate-800 mb-14'}>
                {isAr ? 'الطبيب المعالج' : 'Le Médecin Traitant'}
              </p>
              <p className="text-[10px] text-slate-500 font-mono">
                {isAr ? '(الختم والتوقيع)' : '(Cachet et Signature)'}
              </p>
            </div>
          </div>

          {/* Footer metadata */}
          <div
            className={
              isA5
                ? 'mt-5 pt-2.5 border-t border-slate-200 text-[10px] font-sans text-slate-400 flex flex-wrap justify-between gap-2'
                : 'mt-10 pt-4 border-t border-slate-200 text-[11px] font-sans text-slate-400 flex flex-wrap justify-between gap-2'
            }
          >
            <span>
              {resolvedRefLabel}: <span dir="ltr">{reference}</span>
            </span>
            <span>
              {footerNote ||
                (isAr
                  ? 'وثيقة رسمية صادرة عن MediFlow DZ'
                  : 'Document officiel délivré par MediFlow DZ')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
