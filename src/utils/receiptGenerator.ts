/**
 * MediFlow DZ — Medical Receipt & Consultation Invoice Generator
 * Produces clean HTML formatted for medical receipts, consultation vouchers, and statements.
 */

import { BillingRecord, ClinicSettings } from '../types';
import { formatDZD, formatDate } from './formatters';

export function generateMedicalReceiptHtml(
  billing: BillingRecord,
  settings: ClinicSettings,
  patientName: string,
  language: 'fr' | 'ar' = settings.language === 'ar' ? 'ar' : 'fr'
): string {
  const isAr = language === 'ar';
  const actsHtml = billing.acts
    .map(
      (item) => `
      <tr>
        <td style="padding: 4px 0; border-bottom: 1px dashed #e2e8f0; text-align: start;">
          <div style="font-weight: bold; font-size: 11px;">${item.actName || item.name || (isAr ? 'عمل طبي' : 'Acte Médical')}</div>
        </td>
        <td style="padding: 4px 0; border-bottom: 1px dashed #e2e8f0; text-align: end; font-family: monospace;" dir="ltr">
          ${formatDZD(item.price)}
        </td>
      </tr>
    `
    )
    .join('');

  const clinicTitle = settings.clinicName || (isAr ? 'عيادة طبية' : 'Cabinet Médical');
  const docClean = (settings.doctorName || '').replace(/^Dr\.?\s*|^د\.\s*/i, '');
  const doctorTitle = isAr ? `د. ${docClean}` : `Dr. ${docClean}`;

  return `
    <!DOCTYPE html>
    <html lang="${language}" dir="${isAr ? 'rtl' : 'ltr'}">
      <head>
        <meta charset="utf-8" />
        <title>${isAr ? 'وصل الأتعاب الطبية' : "Reçu d'honoraires"} - ${billing.reference}</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 12px; color: #0f172a; font-size: 12px; }
          .header { text-align: center; border-bottom: 2px solid #2563eb; padding-bottom: 8px; margin-bottom: 10px; }
          .title { font-size: 14px; font-weight: bold; color: #1e3a8a; text-transform: uppercase; }
          .doctor { font-size: 12px; font-weight: 600; color: #334155; }
          .details { font-size: 10px; color: #64748b; margin-top: 2px; }
          .meta { display: flex; justify-content: space-between; margin-bottom: 10px; font-size: 11px; gap: 12px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
          .totals { border-top: 1px solid #cbd5e1; padding-top: 6px; }
          .total-row { display: flex; justify-content: space-between; margin-bottom: 3px; font-size: 11px; }
          .grand-total { font-size: 13px; font-weight: bold; color: #059669; }
          .footer { text-align: center; margin-top: 14px; font-size: 9px; color: #94a3b8; border-top: 1px dashed #cbd5e1; padding-top: 6px; }
        </style>
      </head>
      <body>
        <div class="header">
          ${
            settings.logo
              ? `<div style="text-align: center; margin-bottom: 6px;"><img src="${settings.logo}" alt="Logo" style="max-height: 48px; max-width: 140px; object-fit: contain;" /></div>`
              : ''
          }
          <div class="title">${clinicTitle}</div>
          <div class="doctor">${doctorTitle}</div>
          <div class="details">${settings.specialty} • <span dir="ltr">${settings.phone}</span></div>
          <div class="details">${settings.address}</div>
        </div>

        <div class="meta">
          <div style="text-align: start;">
            <strong>${isAr ? 'المريض:' : 'Patient:'}</strong> ${patientName}<br />
            <strong>${isAr ? 'المرجع:' : 'Réf:'}</strong> <span dir="ltr">${billing.reference}</span>
          </div>
          <div style="text-align: end;">
            <strong>${isAr ? 'التاريخ:' : 'Date:'}</strong> <span dir="ltr">${formatDate(billing.date, language)}</span><br />
            <strong>${isAr ? 'طريقة الدفع:' : 'Mode:'}</strong> ${billing.paymentMethod}
          </div>
        </div>

        <table>
          <thead>
            <tr style="border-bottom: 1px solid #94a3b8; font-size: 10px; text-transform: uppercase; color: #64748b;">
              <th style="text-align: start; padding-bottom: 4px;">${isAr ? 'العمل الطبي المنجز' : 'Acte Dispensé'}</th>
              <th style="text-align: end; padding-bottom: 4px;">${isAr ? 'التعريفة' : 'Tarif'}</th>
            </tr>
          </thead>
          <tbody>
            ${actsHtml}
          </tbody>
        </table>

        <div class="totals">
          ${
            billing.discount
              ? `<div class="total-row"><span>${isAr ? 'التخفيض:' : 'Remise :'}</span><span dir="ltr">- ${formatDZD(billing.discount)}</span></div>`
              : ''
          }
          <div class="total-row grand-total">
            <span>${isAr ? 'الصافي المدفوع:' : 'Net Payé :'}</span>
            <span dir="ltr">${formatDZD(billing.amountPaid)}</span>
          </div>
          ${
            billing.totalAmount > billing.amountPaid
              ? `<div class="total-row" style="color: #dc2626; font-weight: bold;"><span>${isAr ? 'المبلغ المتبقي:' : 'Reste dû :'}</span><span dir="ltr">${formatDZD(
                  billing.totalAmount - billing.amountPaid
                )}</span></div>`
              : ''
          }
        </div>

        <div class="footer">
          ${isAr ? 'وصل دفع رسمي • MediFlow DZ' : 'Reçu officiel de paiement • MediFlow DZ'}
        </div>
      </body>
    </html>
  `;
}
