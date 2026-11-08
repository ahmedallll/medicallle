import React, { useState } from 'react';
import {
  CreditCard,
  X,
  CheckCircle2,
  AlertCircle,
  Printer,
  Receipt,
  Banknote,
  Calendar,
  History,
} from 'lucide-react';
import { BillingRecord, BillingPaymentMethod, PaymentTransaction } from '../../types';
import { StorageRepository } from '../../services/storage';
import { formatDZD, formatDate } from '../../utils/formatters';
import { MedicalDocumentHeader } from '../common/MedicalDocumentHeader';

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

    if (!selectedBill) {
      setError('Veuillez sélectionner une facture à régler.');
      return;
    }

    if (paymentAmount <= 0) {
      setError('Le montant du versement doit être supérieur à zéro.');
      return;
    }

    if (paymentAmount > selectedBill.balanceDue) {
      setError(
        `Le montant (${formatDZD(paymentAmount)}) dépasse le solde dû (${formatDZD(selectedBill.balanceDue)}).`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await StorageRepository.recordInvoicePayment(selectedBill.id, {
        amount: paymentAmount,
        paymentMethod,
        notes: notes.trim() || undefined,
        receivedBy: settings.doctorName || 'Cabinet Médical',
        date: paymentDate,
      });

      if (!res.success || !res.data) {
        setError(res.error || 'Erreur lors de l\'enregistrement du paiement.');
        setIsSubmitting(false);
        return;
      }

      setReceiptToPrint({ bill: res.data.billing, tx: res.data.transaction });
      onPaymentSuccess?.(res.data.billing, res.data.transaction);
    } catch (err: any) {
      setError(err?.message || 'Erreur inattendue.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrintReceipt = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-emerald-100 dark:bg-emerald-900/50 text-emerald-600 dark:text-emerald-400">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                Règlement de dette & Encaissement d'arriéré
              </h3>
              <p className="text-[11px] text-slate-500">
                Versement partiel ou total avec reçu individuel et mise à jour du grand livre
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
                Facture / Créance patient concernée *
              </label>
              {unpaidBills.length === 0 ? (
                <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 italic">
                  Aucune facture avec solde restant dû trouvée.
                </div>
              ) : (
                <select
                  value={selectedBillId}
                  onChange={(e) => handleBillSelect(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                >
                  {unpaidBills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.reference} — {b.patientName} (Reste dû : {formatDZD(b.balanceDue)})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {selectedBill && (
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Patient :</span>
                  <span className="font-bold text-slate-900 dark:text-white">{selectedBill.patientName}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Montant total de la facture :</span>
                  <span className="font-mono font-semibold">{formatDZD(selectedBill.totalAmount)}</span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-400">
                  <span>Déjà réglé :</span>
                  <span className="font-mono font-semibold text-emerald-600">{formatDZD(selectedBill.amountPaid)}</span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white">
                  <span>Solde restant dû :</span>
                  <span className="font-mono text-rose-600 dark:text-rose-400">{formatDZD(selectedBill.balanceDue)}</span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Montant versé ce jour (DA) *
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={selectedBill?.balanceDue}
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(parseFloat(e.target.value) || 0)}
                  className="w-full px-3 py-2 border border-emerald-400 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono font-black text-sm"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Mode de règlement *
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                >
                  <option value="ESPECES">Espèces</option>
                  <option value="CIB">Carte CIB</option>
                  <option value="EDAHABIA">Carte Edahabia</option>
                  <option value="BARIDIMOB">BaridiMob</option>
                  <option value="VIREMENT">Virement bancaire</option>
                  <option value="AUTRE">Autre moyen</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Date & Heure du versement *
              </label>
              <input
                type="datetime-local"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                Remarque / Référence du versement (Optionnel)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="ex: Versement en espèces effectué par le conjoint..."
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
              />
            </div>

            {/* Previous Transaction Ledger for this invoice */}
            {selectedBill?.paymentTransactions && selectedBill.paymentTransactions.length > 0 && (
              <div className="pt-2">
                <span className="font-bold text-[11px] text-slate-500 uppercase tracking-wider block mb-1">
                  Versements antérieurs enregistrés ({selectedBill.paymentTransactions.length})
                </span>
                <div className="space-y-1.5 max-h-28 overflow-y-auto">
                  {selectedBill.paymentTransactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px]"
                    >
                      <div>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">{tx.receiptNumber}</span>
                        <span className="text-slate-400 ml-2">{formatDate(tx.date.slice(0, 10))}</span>
                      </div>
                      <div className="font-mono font-bold text-emerald-600">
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
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !selectedBill}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-bold cursor-pointer"
              >
                {isSubmitting ? 'Traitement...' : 'Valider le paiement'}
              </button>
            </div>
          </form>
        ) : (
          /* Printable Individual Transaction Receipt */
          <div className="p-6 space-y-4 text-xs">
            <div className="p-6 rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm print:border-none print:shadow-none font-serif">
              <MedicalDocumentHeader settings={settings} variant="receipt" accentColor="emerald" />

              <div className="my-4 text-center border-y border-slate-200 py-2 font-sans">
                <h4 className="font-extrabold text-sm uppercase tracking-wider">Reçu de Versement</h4>
                <div className="font-mono font-bold text-xs text-emerald-700 mt-0.5">
                  N° {receiptToPrint.tx.receiptNumber}
                </div>
              </div>

              <div className="space-y-1.5 font-sans text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">Date du versement :</span>
                  <span className="font-semibold">{formatDate(receiptToPrint.tx.date.slice(0, 10))} à {receiptToPrint.tx.date.slice(11, 16)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Patient :</span>
                  <span className="font-bold">{receiptToPrint.bill.patientName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Facture de référence :</span>
                  <span className="font-mono">{receiptToPrint.bill.reference}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Moyen de règlement :</span>
                  <span className="font-semibold">{receiptToPrint.tx.paymentMethod}</span>
                </div>
                {receiptToPrint.tx.notes && (
                  <div className="flex justify-between text-slate-600 italic">
                    <span>Remarque :</span>
                    <span>{receiptToPrint.tx.notes}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-bold text-emerald-700 pt-2 border-t border-slate-200">
                  <span>Montant versé :</span>
                  <span className="font-mono">{formatDZD(receiptToPrint.tx.amount)}</span>
                </div>
                <div className="flex justify-between text-slate-500 pt-1">
                  <span>Nouveau solde restant dû :</span>
                  <span className="font-mono font-bold text-slate-900">
                    {formatDZD(receiptToPrint.bill.balanceDue)}
                  </span>
                </div>
              </div>

              <div className="mt-6 pt-4 border-t border-slate-100 flex justify-between items-center text-[10px] text-slate-400 font-sans">
                <span>Reçu délivré par {receiptToPrint.tx.receivedBy || 'Cabinet Médical'}</span>
                <span>Cachet & Signature</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handlePrintReceipt}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimer le reçu</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl font-semibold cursor-pointer"
              >
                Terminer
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
