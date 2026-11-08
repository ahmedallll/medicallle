/**
 * MediFlow DZ — Traditional Algerian Medical Ordonnance Component
 * Faithfully matches traditional Algerian medical prescription letterheads:
 * 1. Three-Part Header: Left (French doctor info), Center (Cabinet Logo), Right (Arabic doctor info, RTL).
 * 2. 2px Blue Horizontal Separator.
 * 3. Simple Patient Info Section: Le : [Date], Nom : [Surname], Prénom : [First Name], Age : [Age] ans.
 * 4. Centered Underlined "Ordonnance Médicale" Title (Blue, Bold, ~22-24px).
 * 5. Large 35% Opacity Cabinet Logo Watermark centered in background.
 * 6. Clean Numbered Medication List (no cards, no background shading, no borders).
 * 7. Cachet et Signature section at bottom right.
 * 8. 2px Blue Footer Separator and centered clinic address at bottom.
 */

import React from 'react';
import { ClinicSettings, PrescriptionItem, Patient } from '../../types';
import { PrescriptionWatermark } from './PrescriptionWatermark';
import { formatDate, calculateAge } from '../../utils/formatters';

interface OrdonnanceDocumentProps {
  settings: ClinicSettings;
  logoUrl?: string;
  patient?: Patient | null;
  prescriptionDate: string;
  reference?: string;
  items: PrescriptionItem[];
  notes?: string;
  language?: 'fr' | 'ar';
}

function getSpecialtyAr(specialtyFr?: string): string {
  if (!specialtyFr) return 'طب عام';
  const s = specialtyFr.toLowerCase();
  if (s.includes('général') || s.includes('general')) return 'طب عام';
  if (s.includes('cardio')) return 'أمراض القلب والشرايين';
  if (s.includes('pédiatr') || s.includes('pediatr')) return 'طب الأطفال';
  if (s.includes('gynéco') || s.includes('gyneco') || s.includes('obstét')) return 'أمراض النساء والتوليد';
  if (s.includes('dermat')) return 'أمراض الجلد والحساسية';
  if (s.includes('ophtalm')) return 'طب وجراحة العيون';
  if (s.includes('orl') || s.includes('oto-rhino')) return 'أمراض الأذن والأنف والحنجرة';
  if (s.includes('dent') || s.includes('stomat')) return 'طب وجراحة الأسنان';
  if (s.includes('pneumo')) return 'أمراض الصدر والجهاز التنفسي';
  if (s.includes('gastro') || s.includes('hépato')) return 'أمراض الجهاز الهضمي والكبد';
  if (s.includes('neurolog')) return 'أمراض الأعصاب';
  if (s.includes('psychiat')) return 'الطب النفسي';
  if (s.includes('orthopéd') || s.includes('traumat')) return 'جراحة العظام والمفاصل';
  if (s.includes('urolog')) return 'جراحة الكلى والمسالك البولية';
  if (s.includes('endocrino') || s.includes('diabét')) return 'أمراض الغدد الصماء والسكري';
  if (s.includes('rhumat')) return 'أمراض الروماتيزم والمفاصل';
  if (s.includes('chirurg')) return 'جراحة عامة';
  return 'طب عام';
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
}) => {
  const patientAge = patient?.birthDate ? calculateAge(patient.birthDate) : undefined;
  const cleanDoctorName = settings.doctorName ? settings.doctorName.replace(/^Dr\.?\s*/i, '') : 'Nom Prénom';

  return (
    <div
      id="printable-ordonnance-card"
      className="relative w-full max-w-2xl bg-white text-[#18283D] p-8 sm:p-10 font-sans print:w-full print:max-w-none print:p-8 print:m-0"
      style={{
        printColorAdjust: 'exact',
        WebkitPrintColorAdjust: 'exact',
        backgroundColor: '#FFFFFF',
        color: '#18283D',
      }}
    >
      {/* 1. Central Cabinet Logo Watermark (Layer z-0, Opacity 35%) */}
      <PrescriptionWatermark logoUrl={logoUrl} opacity={0.35} />

      {/* 2. Foreground Content Container (Layer z-10) */}
      <div className="relative z-10 flex flex-col justify-between min-h-[680px]">
        <div>
          {/* Header Section — Three-Part Layout */}
          <div className="grid grid-cols-3 items-center gap-4 pb-3">
            {/* LEFT SECTION — French Information */}
            <div className="text-left leading-snug">
              <h2 className="text-base sm:text-lg font-bold text-[#1675B5]">
                Dr. {cleanDoctorName}
              </h2>
              <p className="text-xs sm:text-sm font-semibold text-[#1675B5] mt-0.5">
                {settings.specialty || 'Médecine Générale'}
              </p>
              {settings.phone && (
                <p className="text-xs text-[#1675B5] mt-1">
                  <span className="font-semibold">Tél :</span> {settings.phone}
                </p>
              )}
              {settings.email && (
                <p className="text-xs text-[#1675B5] truncate">
                  {settings.email}
                </p>
              )}
            </div>

            {/* CENTRE SECTION — Medical Cabinet Logo */}
            <div className="flex justify-center items-center px-2">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Logo du Cabinet"
                  className="w-[110px] sm:w-[130px] max-h-[90px] object-contain"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              ) : (
                <div className="text-center text-[#1675B5] font-bold text-xs uppercase tracking-wider">
                  {settings.clinicName || 'Cabinet Médical'}
                </div>
              )}
            </div>

            {/* RIGHT SECTION — Arabic Information */}
            <div className="text-right leading-snug" dir="rtl">
              <h2 className="text-base sm:text-lg font-bold text-[#1675B5]">
                د. {cleanDoctorName}
              </h2>
              <p className="text-xs sm:text-sm font-semibold text-[#1675B5] mt-0.5">
                {getSpecialtyAr(settings.specialty)}
              </p>
              {settings.phone && (
                <p className="text-xs text-[#1675B5] mt-1" dir="ltr">
                  <span className="font-semibold" dir="rtl">الهاتف : </span>{settings.phone}
                </p>
              )}
              {settings.email && (
                <p className="text-xs text-[#1675B5] truncate" dir="ltr">
                  {settings.email}
                </p>
              )}
            </div>
          </div>

          {/* Header Separator — 2px Blue Line */}
          <div className="w-full border-t-2 border-[#1675B5] my-3"></div>

          {/* Patient Information Section */}
          <div className="my-4 text-xs sm:text-sm text-[#1675B5] space-y-2" dir={language === 'ar' ? 'rtl' : 'ltr'}>
            {/* First row: Le : [Date] */}
            <div>
              <span className="font-bold text-[#1675B5]">{language === 'ar' ? 'بتاريخ : ' : 'Le : '}</span>
              <span className="font-bold text-[#12345A]">{formatDate(prescriptionDate, language)}</span>
            </div>

            {/* Second row: Nom | Prénom | Age */}
            <div className="grid grid-cols-3 gap-2 items-center">
              <div>
                <span className="font-bold text-[#1675B5]">{language === 'ar' ? 'اللقب : ' : 'Nom : '}</span>
                <span className="font-bold text-[#12345A]">
                  {patient ? patient.lastName.toUpperCase() : '—'}
                </span>
              </div>
              <div className="text-center">
                <span className="font-bold text-[#1675B5]">{language === 'ar' ? 'الاسم : ' : 'Prénom : '}</span>
                <span className="font-bold text-[#12345A]">
                  {patient ? patient.firstName : '—'}
                </span>
              </div>
              <div className={language === 'ar' ? 'text-start' : 'text-right'}>
                <span className="font-bold text-[#1675B5]">{language === 'ar' ? 'السن : ' : 'Age : '}</span>
                <span className="font-bold text-[#12345A]" dir="ltr">
                  {patientAge !== undefined ? `${patientAge} ${language === 'ar' ? 'سنة' : 'ans'}` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Ordonnance Title */}
          <div className="text-center my-6 sm:my-8">
            <h1 className="text-xl sm:text-2xl font-bold text-[#1675B5] inline-block border-b-2 border-[#1675B5] pb-1 tracking-wide">
              {language === 'ar' ? 'وصفة طبية' : 'Ordonnance Médicale'}
            </h1>
          </div>

          {/* Medication List (Clean Numbered List) */}
          <div className="space-y-6 my-6 min-h-[260px]" dir={language === 'ar' ? 'rtl' : 'ltr'}>
            {items.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs italic">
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
                  <div key={item.id || index} className="text-start">
                    <div className="text-base sm:text-lg font-bold text-[#12345A]">
                      {index + 1}. {item.medicationName} {item.dosage || ''} {item.form ? `(${item.form})` : ''}
                    </div>
                    {posologyStr && (
                      <div className="ps-6 text-sm sm:text-base text-[#18283D] font-medium mt-1">
                        - {posologyStr}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {notes && (
              <div className="mt-6 text-xs sm:text-sm text-[#18283D] italic">
                <span className="font-bold not-italic text-[#1675B5]">{language === 'ar' ? 'توصيات وملاحظات : ' : 'Recommandations : '}</span>
                {notes}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Section: Signature & Footer */}
        <div className="mt-8">
          {/* Cachet et Signature Area */}
          <div className="flex justify-end mb-6 text-end">
            <div className="text-center pe-4">
              <p className="font-bold text-[#1675B5] text-xs sm:text-sm mb-12">
                {language === 'ar' ? 'الختم والتوقيع' : 'Cachet et Signature'}
              </p>
              <div className="w-36 border-b border-dashed border-[#1675B5]/60 mx-auto"></div>
            </div>
          </div>

          {/* Thin Footer Separator — 2px Blue Line */}
          <div className="w-full border-t-2 border-[#1675B5] pt-2">
            {/* Centered Clinic Address */}
            <p className="text-center text-xs sm:text-sm text-[#1675B5] font-medium" dir="ltr">
              {[settings.address, settings.wilaya, settings.phone && `${language === 'ar' ? 'الهاتف : ' : 'Tél : '}${settings.phone}`]
                .filter(Boolean)
                .join(' • ')}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
