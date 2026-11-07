import React, { useState, useEffect } from 'react';
import {
  X,
  Plus,
  Trash2,
  FileSignature,
  Printer,
  Search,
  AlertCircle,
  Eye,
  Calendar,
  User,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { Prescription, PrescriptionItem, Medication } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatDate, calculateAge } from '../../utils/formatters';

interface PrescriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPatientId?: string;
  initialConsultationId?: string;
  prescriptionToEdit?: Prescription | null;
  onSaved: (prescription: Prescription) => void;
}

export const PrescriptionModal: React.FC<PrescriptionModalProps> = ({
  isOpen,
  onClose,
  initialPatientId,
  initialConsultationId,
  prescriptionToEdit,
  onSaved,
}) => {
  const { t, language } = useTranslation();
  const db = StorageRepository.getDatabase();
  const patients = db.patients.filter((p) => !p.archived);
  const medicationsCatalog = db.medications;
  const settings = db.settings;

  const [patientId, setPatientId] = useState<string>(initialPatientId || '');
  const [consultationId, setConsultationId] = useState<string>(initialConsultationId || '');
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [diagnosis, setDiagnosis] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [items, setItems] = useState<PrescriptionItem[]>([]);
  const [showPreview, setShowPreview] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // New item draft inputs
  const [medSearch, setMedSearch] = useState<string>('');
  const [selectedMed, setSelectedMed] = useState<Medication | null>(null);
  const [customMedName, setCustomMedName] = useState<string>('');
  const [dosage, setDosage] = useState<string>('');
  const [frequency, setFrequency] = useState<string>('');
  const [duration, setDuration] = useState<string>('');
  const [quantity, setQuantity] = useState<string>('1 boîte');
  const [instructions, setInstructions] = useState<string>('');

  useEffect(() => {
    if (prescriptionToEdit) {
      setPatientId(prescriptionToEdit.patientId);
      setConsultationId(prescriptionToEdit.consultationId || '');
      setDate(prescriptionToEdit.date);
      setDiagnosis(prescriptionToEdit.diagnosis || '');
      setNotes(prescriptionToEdit.notes || '');
      setItems(prescriptionToEdit.items || []);
    } else {
      setPatientId(initialPatientId || '');
      setConsultationId(initialConsultationId || '');
      setDate(new Date().toISOString().slice(0, 10));
      setDiagnosis('');
      setNotes('');
      setItems([]);
    }
    setError(null);
    setShowPreview(false);
  }, [prescriptionToEdit, initialPatientId, initialConsultationId, isOpen]);

  if (!isOpen) return null;

  const selectedPatient = patients.find((p) => p.id === patientId);

  // Filter catalog
  const filteredMeds = medSearch.trim().length > 1
    ? medicationsCatalog.filter(
        (m) =>
          m.commercialName?.toLowerCase().includes(medSearch.toLowerCase()) ||
          m.dci?.toLowerCase().includes(medSearch.toLowerCase())
      )
    : [];

  const handleSelectMedication = (med: Medication) => {
    setSelectedMed(med);
    setCustomMedName(med.commercialName || '');
    setDosage(med.dosage || '');
    setFrequency(med.defaultPosology || '1 cp x 3 / jour');
    setInstructions(med.indications || 'Pendant les repas');
    setMedSearch('');
  };

  const handleAddItem = () => {
    const medName = selectedMed ? selectedMed.commercialName : customMedName.trim();
    if (!medName) {
      setError(t('prescriptions.medNameRequired', 'Veuillez saisir ou choisir un médicament'));
      return;
    }
    if (!frequency.trim()) {
      setError(t('prescriptions.posologyRequired', 'Veuillez préciser la posologie'));
      return;
    }

    const newItem: PrescriptionItem = {
      id: 'item-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      medicationId: selectedMed ? selectedMed.id : undefined,
      medicationName: medName,
      dci: selectedMed ? selectedMed.dci : undefined,
      form: selectedMed ? selectedMed.form : undefined,
      dosage: dosage.trim() || undefined,
      frequency: frequency.trim(),
      duration: duration.trim() || undefined,
      quantity: quantity.trim() || undefined,
      instructions: instructions.trim() || undefined,
    };

    setItems([...items, newItem]);
    // Reset draft fields
    setSelectedMed(null);
    setCustomMedName('');
    setDosage('');
    setFrequency('');
    setDuration('');
    setQuantity('1 boîte');
    setInstructions('');
    setMedSearch('');
    setError(null);
  };

  const handleRemoveItem = (id: string) => {
    setItems(items.filter((item) => item.id !== id));
  };

  const handleSave = () => {
    if (!patientId) {
      setError(t('prescriptions.patientRequired', 'Veuillez sélectionner un patient'));
      return;
    }
    if (items.length === 0) {
      setError(t('prescriptions.atLeastOneItem', 'Veuillez ajouter au moins un médicament à l\'ordonnance'));
      return;
    }

    const saved = StorageRepository.savePrescription({
      id: prescriptionToEdit ? prescriptionToEdit.id : undefined,
      reference: prescriptionToEdit ? prescriptionToEdit.reference : undefined,
      patientId,
      consultationId: consultationId || undefined,
      date,
      doctorName: settings.doctorName,
      diagnosis: diagnosis.trim() || undefined,
      notes: notes.trim() || undefined,
      items,
    });

    onSaved(saved);
    onClose();
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in duration-150">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <FileSignature className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {prescriptionToEdit ? t('prescriptions.edit', 'Modifier l\'ordonnance') : t('prescriptions.new', 'Nouvelle Ordonnance Médicale')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {settings.doctorName} • {settings.specialty}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreview(!showPreview)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Eye className="w-4 h-4 text-slate-500" />
              {showPreview ? t('common.edit', 'Édition') : t('common.preview', 'Aperçu A5')}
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

        {/* Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!showPreview ? (
            <>
              {/* Patient and Date Selection */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('prescriptions.patient', 'Patient concerné')} *
                  </label>
                  <select
                    value={patientId}
                    onChange={(e) => setPatientId(e.target.value)}
                    disabled={!!initialPatientId}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  >
                    <option value="">-- {t('prescriptions.selectPatient', 'Sélectionner un patient')} --</option>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.lastName.toUpperCase()} {p.firstName} ({calculateAge(p.birthDate)} ans) - {p.reference}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('common.date', 'Date')}
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Patient Allergies Alert if selected */}
              {selectedPatient && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-4 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium">
                    <User className="w-3.5 h-3.5 text-blue-600" />
                    <span>{selectedPatient.lastName.toUpperCase()} {selectedPatient.firstName} ({calculateAge(selectedPatient.birthDate)} ans)</span>
                  </div>
                  {selectedPatient.bloodGroup && (
                    <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-semibold">
                      Groupe: {selectedPatient.bloodGroup}
                    </span>
                  )}
                  {selectedPatient.allergies && selectedPatient.allergies.length > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-1">
                      ⚠️ Allergies: {selectedPatient.allergies.join(', ')}
                    </span>
                  )}
                  {selectedPatient.chronicDiseases && selectedPatient.chronicDiseases.length > 0 && (
                    <span className="text-slate-500 dark:text-slate-400">
                      Maladies chroniques: {selectedPatient.chronicDiseases.join(', ')}
                    </span>
                  )}
                </div>
              )}

              {/* Add Medication Box */}
              <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                    {t('prescriptions.addMedication', 'Ajouter un médicament')}
                  </h3>
                  <span className="text-2xs text-slate-500">
                    Recherche rapide dans le catalogue ou saisie libre
                  </span>
                </div>

                {/* Catalog Search */}
                <div className="relative">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Tapez pour chercher dans le catalogue (ex: Doliprane, Amoxicilline)..."
                      value={medSearch}
                      onChange={(e) => setMedSearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                    />
                  </div>

                  {filteredMeds.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg z-20 max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700">
                      {filteredMeds.map((med) => (
                        <button
                          key={med.id}
                          type="button"
                          onClick={() => handleSelectMedication(med)}
                          className="w-full px-3 py-2 text-left hover:bg-blue-50 dark:hover:bg-blue-950/40 flex items-center justify-between text-xs"
                        >
                          <div>
                            <span className="font-bold text-slate-900 dark:text-white">{med.commercialName}</span>
                            <span className="text-slate-500 ml-2">({med.dci} - {med.dosage})</span>
                          </div>
                          <span className="text-2xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                            {med.form}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Selected or Custom medication fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-1">
                  <div className="sm:col-span-2">
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      Nom du médicament *
                    </label>
                    <input
                      type="text"
                      placeholder="Nom commercial"
                      value={customMedName}
                      onChange={(e) => setCustomMedName(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      Dosage
                    </label>
                    <input
                      type="text"
                      placeholder="ex: 1000 mg, 500 mg"
                      value={dosage}
                      onChange={(e) => setDosage(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      Quantité
                    </label>
                    <input
                      type="text"
                      placeholder="ex: 1 boîte, 2 flacons"
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      Posologie / Prises *
                    </label>
                    <input
                      type="text"
                      placeholder="ex: 1 comprimé matin et soir"
                      value={frequency}
                      onChange={(e) => setFrequency(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      Durée du traitement
                    </label>
                    <input
                      type="text"
                      placeholder="ex: 7 jours, 1 mois"
                      value={duration}
                      onChange={(e) => setDuration(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={handleAddItem}
                      className="w-full py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Ajouter à la liste
                    </button>
                  </div>
                </div>
              </div>

              {/* Items List */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                  Médicaments prescrits ({items.length})
                </h3>

                {items.length === 0 ? (
                  <div className="p-8 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-400 text-xs">
                    Aucun médicament ajouté pour l'instant. Utilisez le formulaire ci-dessus pour composer l'ordonnance.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {items.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3">
                          <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400 font-bold text-xs flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-white">
                                {item.medicationName}
                              </span>
                              {item.dosage && (
                                <span className="text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono">
                                  {item.dosage}
                                </span>
                              )}
                              {item.quantity && (
                                <span className="text-2xs text-slate-500">
                                  • {item.quantity}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-blue-600 dark:text-blue-400 font-medium mt-0.5">
                              👉 {item.frequency}
                              {item.duration ? ` pendant ${item.duration}` : ''}
                            </p>
                            {item.instructions && (
                              <p className="text-2xs text-slate-500 dark:text-slate-400 italic">
                                Note: {item.instructions}
                              </p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.id)}
                          className="text-slate-400 hover:text-rose-600 p-1 rounded-lg"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Diagnosis & Advice */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Indication / Diagnostic (optionnel)
                  </label>
                  <input
                    type="text"
                    placeholder="ex: Rhinopharyngite aiguë, HTA"
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Conseils hygiéno-diététiques / Recommandations
                  </label>
                  <input
                    type="text"
                    placeholder="ex: Boire beaucoup d'eau, repos 3 jours"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </>
          ) : (
            /* Printable Algerian A5 Prescription Preview */
            <div className="flex flex-col items-center">
              <div className="w-full max-w-lg bg-white text-slate-900 p-8 rounded-xl shadow-lg border border-slate-300 font-sans print:shadow-none print:border-none print:w-full">
                {/* Header */}
                <div className="border-b-2 border-blue-600 pb-3 text-center">
                  <h1 className="text-lg font-bold uppercase tracking-wide text-blue-900">
                    {settings.clinicName || 'Cabinet Médical'}
                  </h1>
                  <h2 className="text-sm font-semibold text-slate-800">
                    {settings.doctorName}
                  </h2>
                  <p className="text-xs text-slate-600">
                    {settings.specialty}
                  </p>
                  <p className="text-2xs text-slate-500 mt-1">
                    {settings.address} • Tél: {settings.phone}
                  </p>
                </div>

                {/* Patient metadata */}
                <div className="my-4 flex items-center justify-between text-xs border-b border-slate-200 pb-2">
                  <div>
                    <span className="font-semibold text-slate-600">Patient: </span>
                    <span className="font-bold text-slate-900">
                      {selectedPatient ? `${selectedPatient.lastName.toUpperCase()} ${selectedPatient.firstName}` : '—'}
                    </span>
                    {selectedPatient && (
                      <span className="ml-2 text-slate-600">({calculateAge(selectedPatient.birthDate)} ans)</span>
                    )}
                  </div>
                  <div>
                    <span className="font-semibold text-slate-600">Le: </span>
                    <span className="font-bold text-slate-900">{formatDate(date, language)}</span>
                  </div>
                </div>

                {/* Title */}
                <div className="text-center my-4">
                  <span className="text-sm font-bold uppercase tracking-widest text-slate-800 border-b-2 border-slate-800 pb-0.5">
                    Ordonnance Médicale
                  </span>
                </div>

                {/* Items */}
                <div className="my-6 space-y-4 min-h-[220px]">
                  {items.map((item, index) => (
                    <div key={item.id} className="text-xs">
                      <div className="font-bold text-slate-900 flex items-center justify-between">
                        <span>
                          {index + 1}. {item.medicationName} {item.dosage || ''}
                        </span>
                        {item.quantity && <span className="font-normal text-slate-600">{item.quantity}</span>}
                      </div>
                      <div className="pl-4 text-slate-800 italic font-medium">
                        - {item.frequency} {item.duration ? `pendant ${item.duration}` : ''}
                      </div>
                      {item.instructions && (
                        <div className="pl-4 text-2xs text-slate-500">
                          ({item.instructions})
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {notes && (
                  <div className="mt-4 p-2 bg-slate-50 rounded text-2xs text-slate-700 italic border-l-2 border-blue-500">
                    Conseils: {notes}
                  </div>
                )}

                {/* Footer Signature */}
                <div className="mt-8 pt-4 border-t border-slate-200 flex items-end justify-between text-2xs text-slate-500">
                  <div>
                    <p>Ne pas renouveler sans avis médical.</p>
                    <p className="font-mono text-3xs text-slate-400 mt-1">Réf: {prescriptionToEdit?.reference || 'ORD-PREVIEW'}</p>
                  </div>
                  <div className="text-center pr-4">
                    <p className="font-semibold text-slate-700 mb-8">Cachet et Signature</p>
                    <div className="w-28 border-b border-dashed border-slate-400"></div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold flex items-center gap-2 hover:bg-slate-800 transition-colors shadow-sm"
                >
                  <Printer className="w-4 h-4" />
                  Imprimer l'ordonnance (A5)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {t('common.cancel', 'Annuler')}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-blue-500/20"
            >
              <FileSignature className="w-4 h-4" />
              {t('common.save', 'Enregistrer l\'ordonnance')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
