import React, { useState, useEffect } from 'react';
import {
  X,
  CreditCard,
  Plus,
  Trash2,
  Printer,
  Receipt,
  AlertCircle,
  Banknote,
  CheckCircle2,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { BillingRecord, MedicalAct, PaymentMethod, PaymentStatus } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatDZD, formatDate, calculateAge } from '../../utils/formatters';

interface BillingModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPatientId?: string;
  initialConsultationId?: string;
  initialAmount?: number;
  billingToEdit?: BillingRecord | null;
  onSaved: (billing: BillingRecord) => void;
}

export const BillingModal: React.FC<BillingModalProps> = ({
  isOpen,
  onClose,
  initialPatientId,
  initialConsultationId,
  initialAmount,
  billingToEdit,
  onSaved,
}) => {
  const { t, language } = useTranslation();
  const db = StorageRepository.getDatabase();
  const settings = db.settings;
  const patients = db.patients.filter((p) => !p.archived);
  const actsCatalog = db.medicalActs;

  const [patientId, setPatientId] = useState(initialPatientId || '');
  const [consultationId, setConsultationId] = useState(initialConsultationId || '');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [selectedActs, setSelectedActs] = useState<Array<{ actId: string; name: string; price: number }>>([]);
  const [discount, setDiscount] = useState<number>(0);
  const [amountPaid, setAmountPaid] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH');
  const [notes, setNotes] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualName, setManualName] = useState('');
  const [manualPrice, setManualPrice] = useState<number>(2000);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (billingToEdit) {
      setPatientId(billingToEdit.patientId);
      setConsultationId(billingToEdit.consultationId || '');
      setDate(billingToEdit.date);
      setSelectedActs(
        billingToEdit.acts.map((a) => ({
          actId: a.actId || '',
          name: a.actName || '',
          price: a.price,
        }))
      );
      setDiscount(billingToEdit.discount || 0);
      setAmountPaid(billingToEdit.amountPaid);
      setPaymentMethod(billingToEdit.paymentMethod);
      setNotes(billingToEdit.notes || '');
    } else {
      setPatientId(initialPatientId || '');
      setConsultationId(initialConsultationId || '');
      setDate(new Date().toISOString().slice(0, 10));

      // Default act: consultation générale
      const defaultAct = actsCatalog.find((a) => a.code === 'CS') || actsCatalog[0];
      if (defaultAct) {
        setSelectedActs([
          {
            actId: defaultAct.id,
            name: defaultAct.name,
            price: initialAmount || defaultAct.defaultPrice,
          },
        ]);
        setAmountPaid(initialAmount || defaultAct.defaultPrice);
      } else {
        setSelectedActs([]);
        setAmountPaid(0);
      }
      setDiscount(0);
      setPaymentMethod('CASH');
      setNotes('');
    }
    setError(null);
    setShowReceipt(false);
  }, [billingToEdit, initialPatientId, initialConsultationId, initialAmount, isOpen]);

  if (!isOpen) return null;

  const selectedPatient = patients.find((p) => p.id === patientId);

  const subtotal = selectedActs.reduce((sum, item) => sum + item.price, 0);
  const totalDue = Math.max(0, subtotal - discount);
  const balanceDue = Math.max(0, totalDue - amountPaid);

  let paymentStatus: PaymentStatus = 'PAID';
  if (amountPaid <= 0 && totalDue > 0) {
    paymentStatus = 'PENDING';
  } else if (amountPaid < totalDue) {
    paymentStatus = 'PARTIAL';
  }

  const handleAddAct = (actId: string) => {
    const act = actsCatalog.find((a) => a.id === actId);
    if (!act) return;
    const newActs = [...selectedActs, { actId: act.id, name: act.name, price: act.defaultPrice }];
    setSelectedActs(newActs);
    const newTotal = newActs.reduce((sum, i) => sum + i.price, 0) - discount;
    setAmountPaid(Math.max(0, newTotal));
  };

  const handleRemoveAct = (index: number) => {
    const newActs = selectedActs.filter((_, i) => i !== index);
    setSelectedActs(newActs);
    const newTotal = newActs.reduce((sum, i) => sum + i.price, 0) - discount;
    setAmountPaid(Math.max(0, newTotal));
  };

  const handleAddManualAct = () => {
    if (!manualName.trim()) return;
    const newActs = [...selectedActs, { actId: `manual-${Date.now()}`, name: manualName.trim(), price: manualPrice }];
    setSelectedActs(newActs);
    setManualName('');
    const newTotal = newActs.reduce((sum, i) => sum + i.price, 0) - discount;
    setAmountPaid(Math.max(0, newTotal));
  };

  const handleSave = async () => {
    if (!patientId) {
      setError('Veuillez sélectionner un patient');
      return;
    }
    if (selectedActs.length === 0) {
      setError('Veuillez ajouter au moins un acte médical à facturer');
      return;
    }

    const patient = patients.find((p) => p.id === patientId);
    if (!patient) {
      setError('Patient introuvable.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      let res;
      const billData = {
        patientId,
        patientName: `${patient.lastName.toUpperCase()} ${patient.firstName}`,
        consultationId: consultationId || undefined,
        date,
        acts: selectedActs.map((a) => ({
          actId: a.actId,
          actName: a.name,
          price: a.price,
        })),
        totalAmount: totalDue,
        amountPaid,
        balanceDue,
        discount,
        status: paymentStatus,
        paymentMethod,
        notes: notes.trim() || undefined,
      };

      if (billingToEdit) {
        res = await StorageRepository.updateBillingRecord(billingToEdit.id, billData);
      } else {
        res = await StorageRepository.addBillingRecord(billData);
      }

      if (!res.success || !res.data) {
        setError(res.error || 'Erreur lors de l\'enregistrement du règlement.');
        return;
      }

      onSaved(res.data);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Erreur inattendue.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {billingToEdit ? 'Modifier le règlement' : 'Encaisser un acte / Facture'}
              </h2>
              <p className="text-xs text-slate-500">
                Gestion de caisse et honoraires médicaux (DZD)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowReceipt(!showReceipt)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Receipt className="w-4 h-4 text-slate-500" />
              {showReceipt ? 'Édition' : 'Reçu de paiement'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!showReceipt ? (
            <>
              {/* Patient and Date */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Patient concerné *
                  </label>
                  <select
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 text-slate-900 dark:text-white"
                  >
                    <option value="">-- Sélectionner un patient --</option>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.lastName.toUpperCase()} {p.firstName} ({calculateAge(p.birthDate)} ans) - {p.phone}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Medical acts picker & Manual entry */}
              <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    Actes Médicaux & Honoraires Dispensés
                  </span>
                  <span className="text-2xs text-slate-500">Ajoutez ou saisissez les prestations</span>
                </div>

                {actsCatalog.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {actsCatalog.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => handleAddAct(act.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-emerald-500 rounded-lg text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors shadow-2xs"
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-600" />
                        <span>{act.name}</span>
                        <span className="font-mono text-emerald-600 font-semibold">({formatDZD(act.defaultPrice)})</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 italic">
                    Catalogue d'actes vide. Utilisez la saisie manuelle ci-dessous.
                  </div>
                )}

                {/* Manual Act Saisie Line */}
                <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                  <input
                    type="text"
                    placeholder="Libellé de l'acte (ex: Consultation, Échographie)..."
                    value={manualName}
                    onChange={(e) => setManualName(e.target.value)}
                    className="flex-1 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
                  />
                  <input
                    type="number"
                    placeholder="Prix (DA)"
                    value={manualPrice}
                    onChange={(e) => setManualPrice(Number(e.target.value))}
                    className="w-28 px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={handleAddManualAct}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" /> + Saisie manuelle
                  </button>
                </div>

                {/* Selected Acts List */}
                <div className="space-y-1.5 pt-2">
                  {selectedActs.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{item.name}</span>
                      <div className="flex items-center gap-3">
                        <input
                          type="number"
                          value={item.price}
                          onChange={(e) => {
                            const newPrice = Number(e.target.value);
                            const updated = [...selectedActs];
                            updated[idx].price = newPrice;
                            setSelectedActs(updated);
                            const newTot = updated.reduce((s, i) => s + i.price, 0) - discount;
                            setAmountPaid(Math.max(0, newTot));
                          }}
                          className="w-24 px-2 py-1 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-right font-mono font-bold text-xs"
                        />
                        <span className="text-2xs text-slate-500">DA</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveAct(idx)}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Totals & Payment Method */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Mode de règlement
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-emerald-500 text-slate-900 dark:text-white"
                    >
                      <option value="CASH">Espèces (Cash)</option>
                      <option value="CIB">Carte CIB</option>
                      <option value="EDAHABIA">Carte EDAHABIA</option>
                      <option value="BARIDIMOB">BaridiMob / Virement postal</option>
                      <option value="BANK_TRANSFER">Virement bancaire</option>
                      <option value="CHECK">Chèque</option>
                      <option value="OTHER">Autre</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Remise accordée (DZD)
                    </label>
                    <input
                      type="number"
                      value={discount}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value));
                        setDiscount(val);
                        setAmountPaid(Math.max(0, subtotal - val));
                      }}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Remarque / Note
                    </label>
                    <input
                      type="text"
                      placeholder="ex: Reste 500 DA à régler lors du prochain contrôle"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {/* Calculation breakdown */}
                <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>Sous-total actes :</span>
                      <span className="font-mono font-semibold">{formatDZD(subtotal)}</span>
                    </div>

                    {discount > 0 && (
                      <div className="flex justify-between text-emerald-600">
                        <span>Remise déduite :</span>
                        <span className="font-mono font-semibold">- {formatDZD(discount)}</span>
                      </div>
                    )}

                    <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-white border-t border-slate-200 dark:border-slate-700 pt-2">
                      <span>Net à payer :</span>
                      <span className="font-mono text-emerald-600">{formatDZD(totalDue)}</span>
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-700">
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                      Montant effectivement versé (DZD) *
                    </label>
                    <input
                      type="number"
                      value={amountPaid}
                      onChange={(e) => setAmountPaid(Math.max(0, Number(e.target.value)))}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-900 border-2 border-emerald-500 rounded-xl font-mono text-base font-bold text-emerald-600 text-right focus:ring-2 focus:ring-emerald-500"
                    />

                    {balanceDue > 0 ? (
                      <div className="mt-2 p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-2xs font-bold flex justify-between">
                        <span>Reste dû (Créance) :</span>
                        <span className="font-mono">{formatDZD(balanceDue)}</span>
                      </div>
                    ) : (
                      <div className="mt-2 p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-2xs font-semibold flex items-center gap-1.5 justify-center">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Règlement intégral effectué
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          ) : (
            /* Printable Receipt */
            <div className="flex flex-col items-center">
              <div className="w-full max-w-md bg-white text-slate-900 p-6 rounded-xl shadow-lg border border-slate-300 font-sans print:shadow-none print:border-none print:w-full">
                <div className="text-center border-b border-slate-300 pb-3">
                  <h1 className="text-sm font-bold uppercase tracking-wider">{settings.clinicName || 'Cabinet Médical'}</h1>
                  <p className="text-xs font-semibold text-slate-700">Dr. {settings.doctorName}</p>
                  <p className="text-2xs text-slate-500">{settings.address} • Tél: {settings.phone}</p>
                </div>

                <div className="my-3 text-xs flex justify-between border-b border-slate-200 pb-2">
                  <div>
                    <p className="text-slate-500 font-medium">Reçu N° : <span className="font-mono font-bold text-slate-800">{billingToEdit?.reference || 'FAC-PREVIEW'}</span></p>
                    <p className="font-bold text-slate-900 mt-1">{selectedPatient ? `${selectedPatient.lastName.toUpperCase()} ${selectedPatient.firstName}` : 'Patient'}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-slate-500">Date : {formatDate(date, language)}</p>
                    <p className="text-2xs text-slate-600 mt-1">Mode : {paymentMethod}</p>
                  </div>
                </div>

                <div className="my-4 divide-y divide-slate-100 text-xs">
                  {selectedActs.map((item, idx) => (
                    <div key={idx} className="py-1.5 flex justify-between">
                      <span>{item.name}</span>
                      <span className="font-mono font-semibold">{formatDZD(item.price)}</span>
                    </div>
                  ))}
                </div>

                <div className="border-t border-slate-300 pt-2 space-y-1 text-xs">
                  {discount > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Remise :</span>
                      <span className="font-mono">- {formatDZD(discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-sm">
                    <span>Total Net :</span>
                    <span className="font-mono">{formatDZD(totalDue)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-emerald-700">
                    <span>Montant Versé :</span>
                    <span className="font-mono">{formatDZD(amountPaid)}</span>
                  </div>
                  {balanceDue > 0 && (
                    <div className="flex justify-between font-bold text-rose-600">
                      <span>Reste à payer :</span>
                      <span className="font-mono">{formatDZD(balanceDue)}</span>
                    </div>
                  )}
                </div>

                <div className="mt-6 pt-3 border-t border-slate-200 text-center text-3xs text-slate-400">
                  Merci pour votre confiance • MediFlow DZ
                </div>
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold flex items-center gap-2 hover:bg-slate-800 transition-colors shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  Imprimer le reçu de caisse
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {t('common.cancel', 'Annuler')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-emerald-500/20"
          >
            <Banknote className="w-4 h-4" />
            {t('common.save', 'Valider le paiement')}
          </button>
        </div>
      </div>
    </div>
  );
};
