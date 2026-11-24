import React, { useState } from 'react';
import {
  CreditCard,
  X,
  CheckCircle2,
  AlertCircle,
  Printer,
  Banknote,
} from 'lucide-react';
import { BillingRecord, BillingPaymentMethod, PaymentTransaction } from '../../types';
import { StorageRepository } from '../../services/storage';
import { formatDZD, formatDate } from '../../utils/formatters';
import { MedicalDocumentHeader } from '../common/MedicalDocumentHeader';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface DebtPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetBillingRecord?: BillingRecord | null;
  patientId?: string;
  onPaymentSuccess?: (billing: BillingRecord, tx: PaymentTransaction) => void;
}

export const DebtPaymentModal: React.FC<DebtPaymentModalProps> = ({
  isOpen,
  onClose,
  targetBillingRecord,
  patientId,
  onPaymentSuccess,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission, currentUser } = useAuth();
  const canRecordPayment = hasPermission('billing.record_payment');
  const canPrintReceipt = hasPermission('billing.print_receipt');
  const db = StorageRepository.getDatabase();
  const settings = db.settings;

  // Invoices with outstanding debt
  const unpaidBills = db.billingRecords.filter((b) => {
    if (b.archived) return false;
    if (b.balanceDue <= 0) return false;
    if (patientId && b.patientId !== patientId) return false;
    return true;
  });

  const [selectedBillId, setSelectedBillId] = useState<string>(
    targetBillingRecord?.id || unpaidBills[0]?.id || ''
  );

  const selectedBill =
    db.billingRecords.find((b) => b.id === selectedBillId) || targetBillingRecord;

  const [paymentAmount, setPaymentAmount] = useState<number>(
    selectedBill?.balanceDue || 0
  );
  const [paymentMethod, setPaymentMethod] = useState<BillingPaymentMethod>('ESPECES');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 16));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [receiptToPrint, setReceiptToPrint] = useState<{
    bill: BillingRecord;
    tx: PaymentTransaction;
  } | null>(null);

  if (!isOpen) return null;

  const handleBillSelect = (billId: string) => {
    setSelectedBillId(billId);
    const b = db.billingRecords.find((x) => x.id === billId);
    if (b) {
      setPaymentAmount(b.balanceDue);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!canRecordPayment) {
      setError(t('common.accessDenied', 'Autorisation insuffisante pour encaisser un paiement.'));
      return;
    }

    if (!selectedBill) {
      setError(t('billing.selectInvoiceError', 'Veuillez sélectionner une facture à régler.'));
      return;
    }

    if (paymentAmount <= 0) {
      setError(t('billing.positiveAmountError', 'Le montant du versement doit être supérieur à zéro.'));
      return;
    }

    if (paymentAmount > selectedBill.balanceDue) {
      setError(
        `${t('billing.amountExceedsBalanceError', 'Le montant dépasse le solde dû')} (${formatDZD(selectedBill.balanceDue)}).`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await StorageRepository.recordInvoicePayment(selectedBill.id, {
        amount: paymentAmount,
        paymentMethod,
        notes: notes.trim() || undefined,
        receivedBy:
          currentUser?.fullName ||
          currentUser?.displayName ||
          currentUser?.username ||
          settings.doctorName ||
          t('common.medicalClinic', 'Cabinet Médical'),
        date: paymentDate,
      });

      if (!res.success || !res.data) {
        setError(res.error || t('common.error', "Erreur lors de l'enregistrement du paiement."));
        setIsSubmitting(false);
        return;
      }

      setReceiptToPrint({ bill: res.data.billing, tx: res.data.transaction });
      onPaymentSuccess?.(res.data.billing, res.data.transaction);
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Erreur inattendue.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrintReceipt = () => {
    if (!canPrintReceipt) return;
    window.print();
  };

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
    >
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400 shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                {t('billing.debtPaymentTitle', 'Règlement de Créance / Dette')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {t('billing.debtPaymentSubtitle', 'Enregistrer un paiement partiel ou total sur facture impayée')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Form Body or Receipt Preview */}
        {!receiptToPrint ? (
          <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
            {error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* Select Invoice if not preselected */}
            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('billing.selectInvoice', 'Facture concernée')} *
              </label>
              {unpaidBills.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 italic">
                  {t('billing.noUnpaidInvoices', 'Aucune facture impayée trouvée pour ce patient.')}
                </div>
              ) : (
                <select
                  value={selectedBillId}
                  onChange={(e) => handleBillSelect(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold cursor-pointer"
                >
                  {unpaidBills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.reference} — {b.patientName} ({t('billing.balanceDue', 'Reste dû')} : {formatDZD(b.balanceDue)})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {selectedBill && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>{t('patients.fullName', 'Patient')} :</span>
                  <span className="font-bold text-slate-900 dark:text-white">{selectedBill.patientName}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>{t('billing.originalTotal', 'Total facture')} :</span>
                  <span dir="ltr" className="font-mono font-semibold">{formatDZD(selectedBill.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>{t('billing.paidSoFar', 'Déjà réglé')} :</span>
                  <span dir="ltr" className="font-mono font-semibold text-emerald-600">{formatDZD(selectedBill.amountPaid)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white">
                  <span>{t('billing.balanceDue', 'Reste à payer')} :</span>
                  <span dir="ltr" className="font-mono text-rose-600 dark:text-rose-400">{formatDZD(selectedBill.balanceDue)}</span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('billing.paymentAmount', 'Montant du versement (DA)')} *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={selectedBill?.balanceDue}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(parseFloat(e.target.value) || 0)}
                  dir="ltr"
                  className="w-full px-3 py-2 border border-emerald-400 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-black text-sm"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('billing.paymentMethod', 'Mode de règlement')} *
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold cursor-pointer"
                >
                  <option value="ESPECES">{t('bill.methodCash', 'Espèces')}</option>
                  <option value="CIB">{t('bill.methodCIB', 'Carte CIB')}</option>
                  <option value="EDAHABIA">{t('bill.methodEdahabia', 'Carte EDAHABIA')}</option>
                  <option value="BARIDIMOB">{t('bill.methodBaridiMob', 'BaridiMob')}</option>
                  <option value="VIREMENT">{t('billing.methodTransfer', 'Virement / Chèque')}</option>
                  <option value="AUTRE">{t('bill.methodOther', 'Autre moyen')}</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('billing.paymentDate', 'Date & Heure du paiement')} *
              </label>
              <input
                type="datetime-local"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                dir="ltr"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('billing.paymentNotes', 'Remarques / Observations')} ({t('common.optional', 'Optionnel')})
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('billing.paymentNotesPlaceholder', 'N° de reçu, chèque ou observation...')}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            {/* Previous Transaction Ledger for this invoice */}
            {selectedBill?.paymentTransactions && selectedBill.paymentTransactions.length > 0 && (
              <div className="pt-2">
                <span className="font-bold text-[11px] text-slate-500 uppercase tracking-wider block mb-1">
                  {t('billing.paymentHistory', 'Historique des versements précédents sur cette facture')} ({selectedBill.paymentTransactions.length})
                </span>
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {selectedBill.paymentTransactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]"
                    >
                      <div>
                        <span dir="ltr" className="font-mono font-bold text-slate-900 dark:text-white">{tx.receiptNumber}</span>
                        <span dir="ltr" className="text-slate-400 ms-2">{formatDate(tx.date.slice(0, 10), language)}</span>
                      </div>
                      <div dir="ltr" className="font-mono font-bold text-emerald-600">
                        +{formatDZD(tx.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl font-semibold cursor-pointer text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t('common.cancel', 'Annuler')}
              </button>
              <button
                type="submit"
                disabled={!canRecordPayment || isSubmitting || !selectedBill}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-bold cursor-pointer transition"
              >
                {isSubmitting ? t('billing.recording', 'Enregistrement...') : t('billing.recordPayment', 'Encaisser le versement')}
              </button>
            </div>
          </form>
        ) : (
          /* Printable Individual Transaction Receipt */
          <div className="p-6 space-y-4 text-xs">
            <div className="p-6 rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xs print:border-none print:shadow-none font-serif">
              <MedicalDocumentHeader settings={settings} variant="receipt" accentColor="emerald" />

              <div className="my-4 text-center border-y border-slate-200 py-2 font-sans">
                <h4 className="font-extrabold text-sm uppercase tracking-wider">{t('billing.receiptTitle', 'Reçu de Paiement / Acompte')}</h4>
                <div dir="ltr" className="font-mono font-bold text-xs text-emerald-700 mt-0.5">
                  {t('billing.receiptNumber', 'Reçu N°')} {receiptToPrint.tx.receiptNumber}
                </div>
              </div>

              <div className="space-y-1.5 font-sans text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('billing.receiptDate', 'Date du versement')} :</span>
                  <span dir="ltr" className="font-semibold">{formatDate(receiptToPrint.tx.date.slice(0, 10), language)} {receiptToPrint.tx.date.slice(11, 16)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('patients.fullName', 'Patient')} :</span>
                  <span className="font-bold">{receiptToPrint.bill.patientName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('billing.selectInvoice', 'Facture')} :</span>
                  <span dir="ltr" className="font-mono">{receiptToPrint.bill.reference}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('billing.paymentMethod', 'Moyen de règlement')} :</span>
                  <span className="font-semibold">
                    {receiptToPrint.tx.paymentMethod === 'ESPECES'
                      ? t('bill.methodCash', 'Espèces')
                      : receiptToPrint.tx.paymentMethod === 'CIB'
                      ? t('bill.methodCIB', 'Carte CIB')
                      : receiptToPrint.tx.paymentMethod === 'EDAHABIA'
                      ? t('bill.methodEdahabia', 'Carte EDAHABIA')
                      : receiptToPrint.tx.paymentMethod === 'BARIDIMOB'
                      ? t('bill.methodBaridiMob', 'BaridiMob')
                      : receiptToPrint.tx.paymentMethod === 'VIREMENT'
                      ? t('billing.methodTransfer', 'Virement / Chèque')
                      : t('bill.methodOther', 'Autre')}
                  </span>
                </div>
                {receiptToPrint.tx.notes && (
                  <div className="flex justify-between text-slate-600 italic">
                    <span>{t('common.notes', 'Remarque')} :</span>
                    <span>{receiptToPrint.tx.notes}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-emerald-700 pt-2 border-t border-slate-200">
                  <span>{t('billing.paidAmount', 'Montant versé')} :</span>
                  <span dir="ltr" className="font-mono">{formatDZD(receiptToPrint.tx.amount)}</span>
                </div>
                <div className="flex justify-between text-slate-500 pt-1">
                  <span>{t('billing.remainingBalance', 'Solde restant dû')} :</span>
                  <span dir="ltr" className="font-mono font-bold text-slate-900">
                    {formatDZD(receiptToPrint.bill.balanceDue)}
                  </span>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 flex justify-between items-center text-[10px] text-slate-400 font-sans">
                <span>{receiptToPrint.tx.receivedBy || t('common.medicalClinic', 'Cabinet Médical')}</span>
                <span>{t('ordonnance.stampSignature', 'Cachet & Signature')}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              {canPrintReceipt && (
                <button
                  type="button"
                  onClick={handlePrintReceipt}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>{t('billing.printReceipt', 'Imprimer un reçu de versement')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl font-semibold cursor-pointer text-slate-700 dark:text-slate-300"
              >
                {t('common.close', 'Fermer')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
