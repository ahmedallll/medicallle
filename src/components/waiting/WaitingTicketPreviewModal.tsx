import React from 'react';
import { Printer, X, CheckCircle2, Ticket } from 'lucide-react';
import { WaitingQueueEntry, ClinicSettings } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface WaitingTicketPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  entry: WaitingQueueEntry | null;
  settings: ClinicSettings;
}

export const WaitingTicketPreviewModal: React.FC<WaitingTicketPreviewModalProps> = ({
  isOpen,
  onClose,
  entry,
  settings,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasAnyPermission } = useAuth();
  const canPrintTicket = hasAnyPermission(['waiting_queue.view', 'waiting_queue.create']);

  if (!isOpen || !entry) return null;

  const handlePrint = async () => {
    if (!canPrintTicket) return;
    if (typeof window !== 'undefined' && (window as any).electronAPI?.printReceiptDirect) {
      try {
        const ticketHtml = `
          <!DOCTYPE html>
          <html>
          <head>
            <meta charset="utf-8">
            <style>
              body { font-family: 'Courier New', monospace; width: 72mm; margin: 0; padding: 4mm; font-size: 12px; color: #000; background: #fff; }
              .center { text-align: center; }
              .bold { font-weight: bold; }
              .ticket-num { font-size: 34px; font-weight: 900; margin: 8px 0; }
              .clinic { font-size: 13px; font-weight: bold; text-transform: uppercase; margin-bottom: 2px; }
              .details { font-size: 11px; margin-top: 8px; border-top: 1px dashed #000; padding-top: 6px; }
              .row { display: flex; justify-content: space-between; margin-bottom: 3px; }
            </style>
          </head>
          <body>
            <div class="center">
              <div class="clinic">${settings.clinicName || 'Cabinet Médical'}</div>
              <div style="font-size: 11px;">${settings.doctorName || ''}</div>
              <div>${settings.specialty || ''}</div>
              <div style="margin: 6px 0; border-top: 1px dashed #000;"></div>
              <div style="font-size: 10px; font-weight: bold; letter-spacing: 1px;">TICKET SALLE D'ATTENTE</div>
              <div class="ticket-num">N° ${entry.ticketNumber}</div>
              <div class="bold" style="font-size: 15px; margin-bottom: 4px;">${entry.patientName}</div>
              <div class="details">
                <div class="row"><span>Priorité:</span> <span class="bold">${entry.priority}</span></div>
                <div class="row"><span>Heure:</span> <span>${entry.arrivalTime ? entry.arrivalTime.slice(11, 16) : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
                ${entry.notes ? `<div style="margin-top: 4px; text-align: start;">Motif: ${entry.notes}</div>` : ''}
              </div>
              <div style="margin-top: 12px; font-size: 9px; border-top: 1px dashed #000; padding-top: 4px;">Veuillez patienter qu'on appelle votre numéro au micro. Merci.</div>
            </div>
          </body>
          </html>
        `;

        await (window as any).electronAPI.printReceiptDirect({
          html80mm: ticketHtml,
          htmlA4: ticketHtml,
        });
      } catch (err) {
        console.error('Print ticket error:', err);
      }
    } else {
      window.print();
    }
  };

  return (
    <div dir={dir} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-sm p-6 space-y-5 animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
          <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
            <Ticket className="w-5 h-5 text-blue-600" />
            {t('wait.ticketPreviewTitle', 'Aperçu du Ticket Patient')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Printable Thermal Receipt Simulation Card */}
        <div className="p-6 rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-md font-mono text-xs space-y-4 relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-blue-600 via-emerald-500 to-amber-500"></div>

          <div className="text-center space-y-1">
            <h4 className="font-black text-sm uppercase tracking-wider text-slate-900">
              {settings.clinicName || 'Cabinet Médical'}
            </h4>
            {settings.doctorName && (
              <p className="text-2xs font-sans text-slate-600">{settings.doctorName}</p>
            )}
            {settings.specialty && (
              <p className="text-2xs font-sans text-slate-500 italic">{settings.specialty}</p>
            )}
          </div>

          <div className="border-t border-dashed border-slate-300 pt-3 text-center space-y-2">
            <span className="text-2xs font-sans uppercase tracking-widest text-slate-500 block">
              {t('wait.ticket', 'Ticket Salle d\'Attente')}
            </span>
            <div dir="ltr" className="text-4xl font-black text-blue-600 tracking-tight">
              #{entry.ticketNumber}
            </div>
            <div className="font-bold text-sm text-slate-900 font-sans uppercase">
              {entry.patientName}
            </div>
          </div>

          <div className="border-t border-dashed border-slate-300 pt-3 space-y-1.5 font-sans text-2xs">
            <div className="flex justify-between">
              <span className="text-slate-500">{t('wait.priority', 'Priorité')} :</span>
              <span className="font-bold text-slate-900">{entry.priority}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">{t('wait.arrivalTime', 'Heure d\'arrivée')} :</span>
              <span dir="ltr" className="font-mono font-semibold">
                {entry.arrivalTime ? entry.arrivalTime.slice(11, 16) : '—'}
              </span>
            </div>
            {entry.notes && (
              <div className="flex justify-between pt-1 border-t border-slate-100">
                <span className="text-slate-500">{t('wait.reasonNotesLabel', 'Motif')} :</span>
                <span className="italic text-slate-700">{entry.notes}</span>
              </div>
            )}
          </div>

          <div className="border-t border-dashed border-slate-300 pt-3 text-center text-[10px] font-sans text-slate-400">
            {t('wait.ticketFooter', 'Veuillez patienter qu\'on appelle votre numéro au micro.')}
          </div>
        </div>

        {/* Modal Actions */}
        <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold cursor-pointer hover:bg-slate-200"
          >
            {t('common.close', 'Fermer')}
          </button>
          {canPrintTicket && (
            <button
              type="button"
              onClick={handlePrint}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Printer className="w-4 h-4" />
              <span>{t('wait.printTicketBtn', 'Imprimer le ticket')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
