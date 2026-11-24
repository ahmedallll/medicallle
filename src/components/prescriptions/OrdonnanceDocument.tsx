/**
 * MediFlow DZ — Traditional Algerian Medical Ordonnance Component
 * Supports two genuinely reorganized physical layouts:
 * - A5 (148 × 210 mm, default): Compact traditional Algerian demi-feuillet prescription layout.
 * - A4 (210 × 297 mm): Spacious executive A4 clinical prescription layout with framed patient strip,
 *   structured medication hierarchy, N° Ordre display, and balanced full-sheet footer/signature.
 *
 * Neither layout uses CSS transform scaling; typography, spacing, logo footprint, header grid,
 * patient info section, and multi-page pagination breaks adapt directly to the paper format.
 */

import React from 'react';
import { ClinicSettings, PrescriptionItem, Patient, PaperSize } from '../../types';
import { PrescriptionWatermark } from './PrescriptionWatermark';
import { formatDate, calculateAge } from '../../utils/formatters';
import { getArabicPrescriptionSpecialty } from '../../constants/medicalSpecialties';
import { useNormalizedLogo } from '../../utils/normalizeLogoImage';
import { getPrescriptionPaperSize } from '../../utils/printLayout';
import {
  getActiveOrdonnanceModel,
  getDefaultModelMargins,
  PAPER_MM_DIMENSIONS,
} from '../../services/ordonnanceModelService';

interface OrdonnanceDocumentProps {
  settings: ClinicSettings;
  logoUrl?: string;
  patient?: Patient | null;
  prescriptionDate: string;
  reference?: string;
  items: PrescriptionItem[];
  notes?: string;
  language?: 'fr' | 'ar';
  paperSize?: PaperSize;
}

function getSpecialtyAr(specialtyFr?: string): string {
  return getArabicPrescriptionSpecialty(specialtyFr);
}

export const OrdonnanceDocument: React.FC<OrdonnanceDocumentProps> = ({
  settings,
  logoUrl,
  patient,
  prescriptionDate,
  reference = 'ORD-PREVIEW',
  items,
  notes,
  language = 'fr',
  paperSize,
}) => {
  const resolvedPaperSize: PaperSize = paperSize || getPrescriptionPaperSize(settings);
  const isA4 = resolvedPaperSize === 'A4';
  const patientAge = patient?.birthDate ? calculateAge(patient.birthDate) : undefined;
  const cleanDoctorName = settings.doctorName ? settings.doctorName.replace(/^Dr\.?\s*|^د\.\s*/i, '') : 'Nom Prénom';
  const normalizedLogoUrl = useNormalizedLogo(logoUrl);
  const activeCustomModel = getActiveOrdonnanceModel(settings, resolvedPaperSize);
  const showDefaultBranding = !activeCustomModel || activeCustomModel.hideDefaultHeaderAndFooter === false;
  const modelDefaults = getDefaultModelMargins(resolvedPaperSize);
  const pageMm = PAPER_MM_DIMENSIONS[resolvedPaperSize];

  const topMm = activeCustomModel?.contentTopMm ?? modelDefaults.contentTopMm;
  const bottomMm = activeCustomModel?.contentBottomMm ?? modelDefaults.contentBottomMm;
  const sideMm = activeCustomModel?.contentSideMm ?? modelDefaults.contentSideMm;

  const customPaddingStyle: React.CSSProperties | undefined = activeCustomModel
    ? {
        paddingTop: `${((topMm / pageMm.heightMm) * 100).toFixed(2)}%`,
        paddingBottom: `${((bottomMm / pageMm.heightMm) * 100).toFixed(2)}%`,
        paddingLeft: `${((sideMm / pageMm.widthMm) * 100).toFixed(2)}%`,
        paddingRight: `${((sideMm / pageMm.widthMm) * 100).toFixed(2)}%`,
        aspectRatio: `${pageMm.widthMm} / ${pageMm.heightMm}`,
      }
    : undefined;

  const footerItems = [
    settings.address,
    settings.wilaya,
    settings.phone && `${language === 'ar' ? 'الهاتف : ' : 'Tél : '}${settings.phone}`,
    isA4 && settings.email ? settings.email : null,
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <div
      id="printable-ordonnance-card"
      data-paper-size={resolvedPaperSize}
      data-custom-ordonnance-model={activeCustomModel ? 'true' : 'false'}
      data-testid="ordonnance-document"
      className={
        activeCustomModel
          ? isA4
            ? 'relative w-full max-w-[760px] bg-white text-[#18283D] rounded-xl shadow-lg border border-slate-200 font-sans overflow-hidden print:w-full print:max-w-none print:m-0 print:rounded-none print:shadow-none print:border-none'
            : 'relative w-full max-w-[540px] bg-white text-[#18283D] rounded-xl shadow-lg border border-slate-200 font-sans overflow-hidden print:w-full print:max-w-none print:m-0 print:rounded-none print:shadow-none print:border-none'
          : isA4
          ? 'relative w-full max-w-[760px] bg-white text-[#18283D] p-8 sm:p-12 rounded-xl shadow-lg border border-slate-200 font-sans print:w-full print:max-w-none print:p-3 print:m-0 print:rounded-none print:shadow-none print:border-none'
          : 'relative w-full max-w-[540px] bg-white text-[#18283D] p-5 sm:p-7 rounded-xl shadow-lg border border-slate-200 font-sans print:w-full print:max-w-none print:p-2 print:m-0 print:rounded-none print:shadow-none print:border-none'
      }
      style={{
        printColorAdjust: 'exact',
        WebkitPrintColorAdjust: 'exact',
        backgroundColor: '#FFFFFF',
        color: '#18283D',
        ...customPaddingStyle,
      }}
    >
      {/* 0. Uploaded Cabinet Ordonnance PDF Model Background (Layer z-0) */}
      {activeCustomModel && (
        <img
          src={activeCustomModel.renderedImageDataUrl}
          alt={activeCustomModel.fileName}
          loading="eager"
          decoding="sync"
          data-testid="ordonnance-custom-pdf-background"
          className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none z-0"
          style={{
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        />
      )}

      {/* 1. Central Cabinet Logo Watermark (Layer z-0, Exact Opacity 15%) */}
      {showDefaultBranding && (
        <PrescriptionWatermark
          logoUrl={normalizedLogoUrl}
          paperSize={resolvedPaperSize}
          opacity={0.15}
        />
      )}

      {/* 2. Foreground Content Container (Layer z-10) */}
      <div
        className={
          activeCustomModel
            ? isA4
              ? 'relative z-10 flex flex-col justify-between h-full print:min-h-[296mm]'
              : 'relative z-10 flex flex-col justify-between h-full print:min-h-[209mm]'
            : isA4
            ? 'relative z-10 flex flex-col justify-between min-h-[960px] print:min-h-[268mm]'
            : 'relative z-10 flex flex-col justify-between min-h-[640px] print:min-h-[186mm]'
        }
      >
        <div>
          {/* Header Section — Reorganized Three-Part Layout by Paper Size */}
          {showDefaultBranding && (
          <div
            className={
              isA4
                ? 'grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.15fr)] items-center gap-4 pb-2.5'
                : 'grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)] items-center gap-2 pb-1'
            }
          >
            {/* LEFT SECTION — French Information */}
            <div className="text-left leading-snug">
              <h2
                className={
                  isA4
                    ? 'text-lg sm:text-xl font-bold text-[#1675B5]'
                    : 'text-sm sm:text-base font-bold text-[#1675B5]'
                }
              >
                Dr. {cleanDoctorName}
              </h2>
              <p
                className={
                  isA4
                    ? 'text-sm sm:text-base font-semibold text-[#1675B5] mt-0.5'
                    : 'text-xs font-semibold text-[#1675B5] mt-0.5'
                }
              >
                {settings.specialty || 'Médecine Générale'}
              </p>
              {isA4 && settings.orderNumber && (
                <p className="text-xs font-mono text-[#1675B5]/85 mt-0.5">
                  N° Ordre : {settings.orderNumber}
                </p>
              )}
              {settings.phone && (
                <p className={isA4 ? 'text-xs sm:text-sm text-[#1675B5] mt-1.5' : 'text-[11px] text-[#1675B5] mt-1'}>
                  <span className="font-semibold">Tél :</span> {settings.phone}
                </p>
              )}
              {settings.email && (
                <p className={isA4 ? 'text-xs sm:text-sm text-[#1675B5] truncate' : 'text-[11px] text-[#1675B5] truncate'}>
                  {settings.email}
                </p>
              )}
            </div>

            {/* CENTRE SECTION — Medical Cabinet Logo (Uniform Fixed Footprint per Paper Format) */}
            <div
              className={
                isA4
                  ? 'flex justify-center items-center w-full h-[126px] sm:h-[144px] print:h-[134px] overflow-hidden'
                  : 'flex justify-center items-center w-full h-[96px] sm:h-[112px] print:h-[104px] overflow-hidden'
              }
            >
              {normalizedLogoUrl ? (
                <img
                  src={normalizedLogoUrl}
                  alt="Logo du Cabinet"
                  className="block w-full h-full max-w-full max-h-full object-contain object-center"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <div
                  className={
                    isA4
                      ? 'text-center text-[#1675B5] font-bold text-sm uppercase tracking-wider px-2'
                      : 'text-center text-[#1675B5] font-bold text-xs uppercase tracking-wider px-2'
                  }
                >
                  {settings.clinicName || 'Cabinet Médical'}
                </div>
              )}
            </div>

            {/* RIGHT SECTION — Arabic Information */}
            <div className="text-right leading-snug" dir="rtl">
              <h2
                className={
                  isA4
                    ? 'text-lg sm:text-xl font-bold text-[#1675B5]'
                    : 'text-sm sm:text-base font-bold text-[#1675B5]'
                }
              >
                د. {cleanDoctorName}
              </h2>
              <p
                className={
                  isA4
                    ? 'text-sm sm:text-base font-semibold text-[#1675B5] mt-0.5'
                    : 'text-xs font-semibold text-[#1675B5] mt-0.5'
                }
              >
                {getSpecialtyAr(settings.specialty)}
              </p>
              {isA4 && settings.orderNumber && (
                <p className="text-xs font-mono text-[#1675B5]/85 mt-0.5">
                  <span dir="rtl">رقم التسجيل : </span>
                  <span dir="ltr">{settings.orderNumber}</span>
                </p>
              )}
              {settings.phone && (
                <p
                  className={isA4 ? 'text-xs sm:text-sm text-[#1675B5] mt-1.5' : 'text-[11px] text-[#1675B5] mt-1'}
                  dir="ltr"
                >
                  <span className="font-semibold" dir="rtl">الهاتف : </span>
                  {settings.phone}
                </p>
              )}
              {settings.email && (
                <p
                  className={isA4 ? 'text-xs sm:text-sm text-[#1675B5] truncate' : 'text-[11px] text-[#1675B5] truncate'}
                  dir="ltr"
                >
                  {settings.email}
                </p>
              )}
            </div>
          </div>
          )}

          {/* Header Separator — 2px Blue Line */}
          {showDefaultBranding && (
            <div className={isA4 ? 'w-full border-t-2 border-[#1675B5] mt-2 mb-4' : 'w-full border-t-2 border-[#1675B5] mt-1.5 mb-2.5'} />
          )}

          {/* Patient Information Section — Dedicated A4 Banner vs Compact A5 Block */}
          {isA4 ? (
            <div
              data-testid="ordonnance-patient-a4-banner"
              className="my-4 rounded-lg border border-[#1675B5]/25 bg-[#F4F9FD]/75 px-5 py-3.5 text-sm text-[#1675B5] space-y-2.5 print:bg-[#F4F9FD]"
              dir={language === 'ar' ? 'rtl' : 'ltr'}
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <span className="font-bold text-[#1675B5]">
                    {language === 'ar' ? 'بتاريخ : ' : 'Le : '}
                  </span>
                  <span className="font-bold text-[#12345A]">
                    {formatDate(prescriptionDate, language)}
                  </span>
                </div>
                {reference && (
                  <span className="text-xs font-mono font-semibold text-[#1675B5]/80" dir="ltr">
                    {reference}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-4 pt-2 border-t border-[#1675B5]/15 items-center">
                <div>
                  <span className="font-bold text-[#1675B5]">
                    {language === 'ar' ? 'اللقب : ' : 'Nom : '}
                  </span>
                  <span className="font-bold text-[#12345A]">
                    {patient ? patient.lastName.toUpperCase() : '—'}
                  </span>
                </div>
                <div className="text-center">
                  <span className="font-bold text-[#1675B5]">
                    {language === 'ar' ? 'الاسم : ' : 'Prénom : '}
                  </span>
                  <span className="font-bold text-[#12345A]">
                    {patient ? patient.firstName : '—'}
                  </span>
                </div>
                <div className="text-end">
                  <span className="font-bold text-[#1675B5]">
                    {language === 'ar' ? 'السن : ' : 'Age : '}
                  </span>
                  <span className="font-bold text-[#12345A]" dir="ltr">
                    {patientAge !== undefined ? `${patientAge} ${language === 'ar' ? 'سنة' : 'ans'}` : '—'}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div
              data-testid="ordonnance-patient-a5-compact"
              className="my-2.5 text-xs text-[#1675B5] space-y-1.5"
              dir={language === 'ar' ? 'rtl' : 'ltr'}
            >
              <div>
                <span className="font-bold text-[#1675B5]">
                  {language === 'ar' ? 'بتاريخ : ' : 'Le : '}
                </span>
                <span className="font-bold text-[#12345A]">
                  {formatDate(prescriptionDate, language)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 items-center">
                <div>
                  <span className="font-bold text-[#1675B5]">
                    {language === 'ar' ? 'اللقب : ' : 'Nom : '}
                  </span>
                  <span className="font-bold text-[#12345A]">
                    {patient ? patient.lastName.toUpperCase() : '—'}
                  </span>
                </div>
                <div className="text-center">
                  <span className="font-bold text-[#1675B5]">
                    {language === 'ar' ? 'الاسم : ' : 'Prénom : '}
                  </span>
                  <span className="font-bold text-[#12345A]">
                    {patient ? patient.firstName : '—'}
                  </span>
                </div>
                <div className="text-end">
                  <span className="font-bold text-[#1675B5]">
                    {language === 'ar' ? 'السن : ' : 'Age : '}
                  </span>
                  <span className="font-bold text-[#12345A]" dir="ltr">
                    {patientAge !== undefined ? `${patientAge} ${language === 'ar' ? 'سنة' : 'ans'}` : '—'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Ordonnance Title */}
          <div
            className={
              activeCustomModel
                ? isA4
                  ? 'text-center my-4'
                  : 'text-center my-2.5'
                : isA4
                ? 'text-center my-7 sm:my-9'
                : 'text-center my-4 sm:my-5'
            }
          >
            <h1
              className={
                isA4
                  ? 'text-2xl sm:text-[26px] font-bold text-[#1675B5] inline-block border-b-2 border-[#1675B5] pb-1.5 tracking-wide'
                  : 'text-lg sm:text-xl font-bold text-[#1675B5] inline-block border-b-2 border-[#1675B5] pb-1 tracking-wide'
              }
            >
              {language === 'ar' ? 'وصفة طبية' : 'Ordonnance Médicale'}
            </h1>
          </div>

          {/* Medication List — Expanded A4 Hierarchy vs Compact A5 List */}
          <div
            className={
              activeCustomModel
                ? isA4
                  ? 'space-y-4 my-4'
                  : 'space-y-3 my-3'
                : isA4
                ? 'space-y-6 my-6 min-h-[380px]'
                : 'space-y-4 my-4 min-h-[210px]'
            }
            dir={language === 'ar' ? 'rtl' : 'ltr'}
          >
            {items.length === 0 ? (
              <div className={isA4 ? 'text-center py-16 text-slate-400 text-sm italic' : 'text-center py-10 text-slate-400 text-xs italic'}>
                {language === 'ar' ? 'لم يتم إضافة أي دواء بعد.' : 'Aucun médicament ajouté.'}
              </div>
            ) : (
              items.map((item, index) => {
                const posologyParts = [
                  item.frequency,
                  item.duration ? `${language === 'ar' ? 'لمدة ' : 'pendant '}${item.duration}` : null,
                  item.quantity ? `(${language === 'ar' ? 'الكمية: ' : 'Qté: '}${item.quantity})` : null,
                  item.instructions ? `— ${item.instructions}` : null,
                ].filter(Boolean);

                const posologyStr = posologyParts.join(' ');

                return (
                  <div
                    key={item.id || index}
                    className="text-start break-inside-avoid print:break-inside-avoid"
                  >
                    <div
                      className={
                        isA4
                          ? 'text-lg font-bold text-[#12345A] leading-snug'
                          : 'text-sm sm:text-[15px] font-bold text-[#12345A] leading-snug'
                      }
                    >
                      {index + 1}. {item.medicationName} {item.dosage || ''} {item.form ? `(${item.form})` : ''}
                    </div>
                    {isA4 && item.dci && item.dci.toLowerCase() !== item.medicationName.toLowerCase() && (
                      <div className="ps-6 text-xs text-[#1675B5]/85 font-medium mt-0.5">
                        {item.dci}
                      </div>
                    )}
                    {posologyStr && (
                      <div
                        className={
                          isA4
                            ? 'ps-6 text-[15px] text-[#18283D] font-medium mt-1.5 leading-relaxed'
                            : 'ps-5 text-xs sm:text-sm text-[#18283D] font-medium mt-0.5 leading-snug'
                        }
                      >
                        - {posologyStr}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {notes && (
              <div
                className={
                  isA4
                    ? 'mt-8 pt-3 border-t border-[#1675B5]/15 text-sm text-[#18283D] italic break-inside-avoid print:break-inside-avoid'
                    : 'mt-5 text-xs text-[#18283D] italic break-inside-avoid print:break-inside-avoid'
                }
              >
                <span className="font-bold not-italic text-[#1675B5]">
                  {language === 'ar' ? 'توصيات وملاحظات : ' : 'Recommandations : '}
                </span>
                {notes}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Section: Signature & Footer (Never Splits Across Pages) */}
        <div className={isA4 ? 'mt-10 pt-4 break-inside-avoid print:break-inside-avoid' : 'mt-6 break-inside-avoid print:break-inside-avoid'}>
          {/* Cachet et Signature Area */}
          <div className={isA4 ? 'flex justify-end mb-8 text-end' : 'flex justify-end mb-4 text-end'}>
            <div className="text-center pe-4">
              <p
                className={
                  isA4
                    ? 'font-bold text-[#1675B5] text-sm mb-14'
                    : 'font-bold text-[#1675B5] text-xs mb-9'
                }
              >
                {language === 'ar' ? 'الختم والتوقيع' : 'Cachet et Signature'}
              </p>
              <div
                className={
                  isA4
                    ? 'w-48 border-b border-dashed border-[#1675B5]/60 mx-auto'
                    : 'w-32 border-b border-dashed border-[#1675B5]/60 mx-auto'
                }
              />
            </div>
          </div>

          {/* Thin Footer Separator — 2px Blue Line */}
          {showDefaultBranding && (
            <div className={isA4 ? 'w-full border-t-2 border-[#1675B5] pt-3' : 'w-full border-t-2 border-[#1675B5] pt-2'}>
              <p
                className={
                  isA4
                    ? 'text-center text-xs sm:text-sm text-[#1675B5] font-medium'
                    : 'text-center text-[11px] text-[#1675B5] font-medium'
                }
                dir="ltr"
              >
                {footerItems}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
