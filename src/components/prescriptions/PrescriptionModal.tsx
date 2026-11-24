import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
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
  Info,
  Check,
  Building2,
  Pill,
  UserPlus,
  Save,
  Loader2,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { CabinetLogoService } from '../../services/cabinetLogoService';
import { MedicineCatalogueService } from '../../services/medicineCatalogueService';
import { Prescription, PrescriptionItem, PrescriptionType, Patient, NationalMedicineItem, Gender } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDate, calculateAge } from '../../utils/formatters';
import { useShortcutContext } from '../../context/ShortcutContext';
import { MedicalDocumentHeader } from '../common/MedicalDocumentHeader';
import { PrescriptionWatermark } from './PrescriptionWatermark';
import { OrdonnanceDocument } from './OrdonnanceDocument';
import {
  PRINT_PORTAL_ATTR,
  cleanupDynamicPrintStyle,
  getPaperFormatSpec,
  getPrescriptionPaperSize,
  printWithPaperSize,
} from '../../utils/printLayout';
import { getActiveOrdonnanceModel } from '../../services/ordonnanceModelService';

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
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const { pushModalContext } = useShortcutContext();

  const canCreatePatient = hasPermission('patients.create');
  const canSave = hasPermission(prescriptionToEdit?.id ? 'prescriptions.update' : 'prescriptions.create');
  const canPrint = hasPermission('prescriptions.print');

  const [currentSettings, setCurrentSettings] = useState(() => StorageRepository.getSettings());
  const [currentLogo, setCurrentLogo] = useState<string | undefined>(() => {
    return CabinetLogoService.getCurrentLogo() || StorageRepository.getSettings().logo;
  });
  const settings = currentSettings;
  const prescriptionPaperSize = getPrescriptionPaperSize(currentSettings);
  const paperSpec = getPaperFormatSpec(prescriptionPaperSize);
  const activeOrdonnanceModel = getActiveOrdonnanceModel(currentSettings, prescriptionPaperSize);

  // React to logo, settings, or backup import changes without reload
  useEffect(() => {
    const syncSettings = (e?: any) => {
      const latestSettings = StorageRepository.getSettings();
      setCurrentSettings(latestSettings);
      const updatedLogo =
        e?.detail?.logoUrl !== undefined
          ? e.detail.logoUrl
          : CabinetLogoService.getCurrentLogo() || latestSettings.logo;
      setCurrentLogo(updatedLogo);
    };
    window.addEventListener('mediflow_cabinet_logo_changed', syncSettings);
    window.addEventListener('mediflow_settings_changed', syncSettings);
    window.addEventListener('mediflow_data_imported', syncSettings);
    return () => {
      window.removeEventListener('mediflow_cabinet_logo_changed', syncSettings);
      window.removeEventListener('mediflow_settings_changed', syncSettings);
      window.removeEventListener('mediflow_data_imported', syncSettings);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      cleanupDynamicPrintStyle();
    }
    return () => {
      cleanupDynamicPrintStyle();
    };
  }, [isOpen]);

  // Active patient list
  const [patientList, setPatientList] = useState<Patient[]>([]);
  const [patientId, setPatientId] = useState<string>('');
  const [consultationId, setConsultationId] = useState<string>('');
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [diagnosis, setDiagnosis] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [items, setItems] = useState<PrescriptionItem[]>([]);
  const [showPreview, setShowPreview] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Quick Inline Add Patient state
  const [showQuickPatientForm, setShowQuickPatientForm] = useState<boolean>(false);
  const [newLastName, setNewLastName] = useState('');
  const [newFirstName, setNewFirstName] = useState('');
  const [newBirthDate, setNewBirthDate] = useState('');
  const [newGender, setNewGender] = useState<Gender>('M');
  const [newPhone, setNewPhone] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [quickPatientError, setQuickPatientError] = useState<string | null>(null);
  const [isSavingPatient, setIsSavingPatient] = useState<boolean>(false);

  // New item draft inputs
  const [medSearch, setMedSearch] = useState<string>('');
  const [searchResults, setSearchResults] = useState<NationalMedicineItem[]>([]);
  const [focusedIdx, setFocusedIdx] = useState<number>(-1);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [showDropdown, setShowDropdown] = useState<boolean>(false);

  // Selected snapshot metadata from national catalogue
  const [selectedNationalMed, setSelectedNationalMed] = useState<{
    catalogueId?: string;
    commercialName?: string;
    dci?: string;
    dosage?: string;
    form?: string;
    packaging?: string;
    laboratory?: string;
    sourceCatalogueEdition?: string;
  } | null>(null);

  const [customMedName, setCustomMedName] = useState<string>('');
  const [dciInput, setDciInput] = useState<string>('');
  const [dosage, setDosage] = useState<string>('');
  const [formInput, setFormInput] = useState<string>('');
  const [frequency, setFrequency] = useState<string>('');
  const [duration, setDuration] = useState<string>('');
  const [quantity, setQuantity] = useState<string>('');
  const [instructions, setInstructions] = useState<string>('');

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const frequencyInputRef = useRef<HTMLInputElement>(null);
  const patientSelectRef = useRef<HTMLSelectElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  // Modal shortcut context setup
  useEffect(() => {
    if (isOpen) {
      previouslyFocusedRef.current = document.activeElement as HTMLElement;
      const cleanup = pushModalContext();
      return () => {
        cleanup();
        if (previouslyFocusedRef.current && typeof previouslyFocusedRef.current.focus === 'function') {
          previouslyFocusedRef.current.focus();
        }
      };
    }
  }, [isOpen, pushModalContext]);

  // Load active patients & reset fields on open
  useEffect(() => {
    if (!isOpen) return;

    const currentPatients = StorageRepository.getPatients();
    setPatientList(currentPatients);

    const freshSettings = StorageRepository.getSettings();
    setCurrentSettings(freshSettings);
    setCurrentLogo(CabinetLogoService.getCurrentLogo() || freshSettings.logo);

    if (prescriptionToEdit) {
      setPatientId(prescriptionToEdit.patientId);
      setConsultationId(prescriptionToEdit.consultationId || '');
      setDate(prescriptionToEdit.date);
      setDiagnosis(prescriptionToEdit.diagnosis || '');
      setNotes(prescriptionToEdit.notes || '');
      setItems(prescriptionToEdit.items || []);
    } else {
      setPatientId(initialPatientId || (currentPatients.length > 0 ? currentPatients[0].id : ''));
      setConsultationId(initialConsultationId || '');
      setDate(new Date().toISOString().slice(0, 10));
      setDiagnosis('');
      setNotes('');
      setItems([]);
    }

    setError(null);
    setShowPreview(false);
    setShowQuickPatientForm(false);
    setQuickPatientError(null);
  }, [prescriptionToEdit, initialPatientId, initialConsultationId, isOpen]);

  // Dedicated Escape Key Listener for Dropdown, Quick Patient Form, or Modal Close
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showDropdown) {
          e.preventDefault();
          e.stopPropagation();
          setShowDropdown(false);
        } else if (showQuickPatientForm) {
          e.preventDefault();
          e.stopPropagation();
          setShowQuickPatientForm(false);
        } else {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, showDropdown, showQuickPatientForm, onClose]);

  // Handle national catalogue search with debounce
  useEffect(() => {
    const query = medSearch.trim();
    if (query.length < 1) {
      setSearchResults([]);
      setShowDropdown(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await MedicineCatalogueService.search(query, 20);
        setSearchResults(res);
        setFocusedIdx(-1);
        setShowDropdown(true);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [medSearch]);

  // Close dropdown when clicking outside search container or dropdown box
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!isOpen) return null;

  const selectedPatient = patientList.find((p) => p.id === patientId);

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setMedSearch(val);
    if (!selectedNationalMed) {
      setCustomMedName(val);
    }
  };

  const handleSelectNationalMedication = (med: NationalMedicineItem) => {
    setSelectedNationalMed({
      catalogueId: med.id,
      commercialName: med.brandName,
      dci: med.dci,
      dosage: med.dosage,
      form: med.form,
      packaging: med.packaging,
      laboratory: med.laboratory,
      sourceCatalogueEdition: med.edition || 'juin 2026',
    });

    setCustomMedName(med.brandName);
    setDciInput(med.dci);
    setDosage(med.dosage);
    setFormInput(med.form);
    setFrequency('');
    setDuration('');
    setQuantity('');
    setMedSearch(med.brandName);
    setShowDropdown(false);
    setTimeout(() => frequencyInputRef.current?.focus(), 50);
  };

  const handleFreeEntry = () => {
    const text = medSearch.trim();
    if (text) {
      setCustomMedName(text);
      setSelectedNationalMed(null);
    }
    setShowDropdown(false);
    setTimeout(() => frequencyInputRef.current?.focus(), 50);
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (showDropdown) {
        e.preventDefault();
        setFocusedIdx((prev) => (prev < searchResults.length - 1 ? prev + 1 : prev));
      }
    } else if (e.key === 'ArrowUp') {
      if (showDropdown) {
        e.preventDefault();
        setFocusedIdx((prev) => (prev > 0 ? prev - 1 : -1));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (showDropdown && focusedIdx >= 0 && searchResults[focusedIdx]) {
        handleSelectNationalMedication(searchResults[focusedIdx]);
      } else if (showDropdown && searchResults.length > 0) {
        handleSelectNationalMedication(searchResults[0]);
      } else {
        handleFreeEntry();
      }
    }
  };

  const handleAddItem = () => {
    const medName = customMedName.trim() || (selectedNationalMed ? selectedNationalMed.commercialName : '');
    if (!medName) {
      setError(t('prescriptions.medNameRequired', 'Veuillez saisir ou choisir un médicament.'));
      return;
    }
    if (!frequency.trim()) {
      setError(t('prescriptions.posologyRequired', 'Veuillez préciser la posologie (ex: 1 cp 3x/jour).'));
      return;
    }

    const newItem: PrescriptionItem = {
      id: 'item-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      medicationName: medName,
      catalogueId: selectedNationalMed?.catalogueId,
      commercialName: selectedNationalMed?.commercialName || medName,
      dci: dciInput.trim() || selectedNationalMed?.dci,
      dosage: dosage.trim() || selectedNationalMed?.dosage,
      form: formInput.trim() || selectedNationalMed?.form,
      packaging: selectedNationalMed?.packaging,
      laboratory: selectedNationalMed?.laboratory,
      sourceCatalogueEdition: selectedNationalMed?.sourceCatalogueEdition || 'juin 2026',
      frequency: frequency.trim(),
      duration: duration.trim() || undefined,
      quantity: quantity.trim() || undefined,
      instructions: instructions.trim() || undefined,
    };

    setItems([...items, newItem]);
    // Reset draft fields
    setSelectedNationalMed(null);
    setCustomMedName('');
    setDciInput('');
    setDosage('');
    setFormInput('');
    setFrequency('');
    setDuration('');
    setQuantity('');
    setInstructions('');
    setMedSearch('');
    setError(null);
  };

  const handleRemoveItem = (id: string) => {
    setItems(items.filter((item) => item.id !== id));
  };

  const handleSaveQuickPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreatePatient) {
      setQuickPatientError(t('common.accessDenied', 'Permission insuffisante pour créer un patient.'));
      return;
    }
    if (!newLastName.trim() || !newFirstName.trim()) {
      setQuickPatientError(t('prescriptions.quickPatientNameRequired', 'Le nom et le prénom du patient sont obligatoires.'));
      return;
    }
    if (!newBirthDate) {
      setQuickPatientError(t('prescriptions.quickPatientDobRequired', 'La date de naissance est obligatoire.'));
      return;
    }

    setIsSavingPatient(true);
    setQuickPatientError(null);

    try {
      const res = await StorageRepository.addPatient({
        lastName: newLastName.trim(),
        firstName: newFirstName.trim(),
        birthDate: newBirthDate,
        gender: newGender,
        phone: newPhone.trim(),
        email: newEmail.trim() || undefined,
        address: newAddress.trim() || undefined,
      });

      if (!res.success || !res.data) {
        setQuickPatientError(res.error || t('prescriptions.quickPatientSaveError', 'Erreur lors de la création du patient.'));
        return;
      }

      // Refresh active patients, auto-select new patient, and close quick panel
      const updatedList = StorageRepository.getPatients();
      setPatientList(updatedList);
      setPatientId(res.data.id);
      setShowQuickPatientForm(false);

      // Reset form
      setNewLastName('');
      setNewFirstName('');
      setNewBirthDate('');
      setNewGender('M');
      setNewPhone('');
      setNewEmail('');
      setNewAddress('');
    } catch (err: any) {
      setQuickPatientError(err?.message || t('prescriptions.unexpectedSaveError', 'Erreur inattendue lors de la sauvegarde.'));
    } finally {
      setIsSavingPatient(false);
    }
  };

  const handleSave = async () => {
    if (!canSave) {
      setError(t('common.accessDenied', "Permission insuffisante pour enregistrer l'ordonnance."));
      return;
    }
    if (!patientId) {
      setError(t('prescriptions.patientRequired', 'Veuillez sélectionner un patient.'));
      return;
    }
    if (items.length === 0) {
      setError(t('prescriptions.atLeastOneItem', "Veuillez ajouter au moins un médicament à l'ordonnance."));
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const targetPatient = patientList.find((p) => p.id === patientId);
      const patientName = targetPatient ? `${targetPatient.lastName.toUpperCase()} ${targetPatient.firstName}` : t('patients.colPatient', 'Patient');

      const prescriptionData = {
        patientId,
        patientName,
        consultationId: consultationId || undefined,
        date,
        doctorName: settings.doctorName || t('consultations.doctorFallback', 'Dr. Praticien'),
        diagnosis: diagnosis.trim() || undefined,
        notes: notes.trim() || undefined,
        type: (prescriptionToEdit?.type || 'STANDARD') as PrescriptionType,
        items,
      };

      let res;
      if (prescriptionToEdit?.id) {
        res = await StorageRepository.updatePrescription(prescriptionToEdit.id, prescriptionData);
      } else {
        res = await StorageRepository.addPrescription(prescriptionData);
      }

      if (!res.success || !res.data) {
        setError(res.error || t('prescriptions.saveError', "Erreur lors de l'enregistrement de l'ordonnance."));
        return;
      }

      onSaved(res.data);
      onClose();
    } catch (err: any) {
      setError(err?.message || t('prescriptions.unexpectedSaveError', "Erreur inattendue lors de l'enregistrement."));
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrint = () => {
    if (!canPrint) return;
    printWithPaperSize(prescriptionPaperSize, {
      documentSelector: '#printable-ordonnance-card',
      isolatePortal: true,
      pageMarginCss: activeOrdonnanceModel ? '0mm' : undefined,
    });
  };

  return createPortal(
    <div
      dir={dir}
      {...{ [PRINT_PORTAL_ATTR]: 'true' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      className="fixed inset-0 z-[1000] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto print:p-0 print:m-0 print:bg-white print:static print:overflow-visible"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="prescription-modal-title"
        onClick={(e) => e.stopPropagation()}
        className={`bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full ${
          showPreview && prescriptionPaperSize === 'A4' ? 'max-w-5xl' : 'max-w-4xl'
        } max-h-[92vh] flex flex-col overflow-hidden my-auto animate-in fade-in duration-150 relative z-[1001] pointer-events-auto print:max-w-none print:max-h-none print:shadow-none print:border-none print:rounded-none print:m-0 print:p-0 print:bg-white print:overflow-visible`}
      >
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40 print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <FileSignature className="w-5 h-5" />
            </div>
            <div>
              <h2 id="prescription-modal-title" className="text-lg font-bold text-slate-900 dark:text-white">
                {prescriptionToEdit ? t('prescriptions.edit', 'Modifier l\'ordonnance') : t('prescriptions.new', 'Nouvelle Ordonnance Médicale')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {settings.doctorName || t('consultations.doctorFallback', 'Dr. Praticien')} • {settings.specialty || t('about.specialtyFallback', 'Médecine Générale')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreview(!showPreview)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Eye className="w-4 h-4 text-slate-500" />
              {showPreview
                ? t('common.edit', 'Édition')
                : `${t('printFormat.previewPrefix', 'Aperçu')} ${prescriptionPaperSize}`}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Content Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6 print:p-0 print:overflow-visible print:space-y-0">
          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!showPreview ? (
            <>
              {/* Patient Selection & Quick Create Header */}
              <div className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t('prescriptions.patient', 'Patient concerné')} *
                    </label>
                    <select
                      ref={patientSelectRef}
                      value={patientId}
                      onFocus={() => setShowDropdown(false)}
                      onChange={(e) => setPatientId(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                    >
                      <option value="">-- {t('prescriptions.selectPatient', 'Sélectionner un patient')} --</option>
                      {patientList.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.lastName.toUpperCase()} {p.firstName} ({calculateAge(p.birthDate)} {t('common.yearsOld', 'ans')}) - {p.reference}
                        </option>
                      ))}
                    </select>
                  </div>

                  {canCreatePatient && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowQuickPatientForm(!showQuickPatientForm)}
                        className="px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0"
                      >
                        <UserPlus className="w-4 h-4" />
                        {showQuickPatientForm ? t('prescriptions.hideQuickPatientForm', 'Masquer formulaire patient') : `+ ${t('patients.newPatient', 'Nouveau patient')}`}
                      </button>
                    </div>
                  )}

                  <div className="w-36">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {t('common.date', 'Date')}
                    </label>
                    <input
                      type="date"
                      dir="ltr"
                      value={date}
                      onFocus={() => setShowDropdown(false)}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {patientList.length === 0 && (
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
                    <Info className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>{t('prescriptions.noPatientsPrompt', 'Aucun patient enregistré. Cliquez sur « + Nouveau patient » pour créer immédiatement une fiche patient.')}</span>
                  </div>
                )}

                {/* Inline Quick Patient Form */}
                {showQuickPatientForm && canCreatePatient && (
                  <div className="p-4 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/80 rounded-xl space-y-3 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                        <UserPlus className="w-4 h-4" />
                        {t('prescriptions.quickCreateTitle', "Création rapide d'une nouvelle fiche patient")}
                      </h4>
                      <button
                        type="button"
                        onClick={() => setShowQuickPatientForm(false)}
                        className="text-slate-400 hover:text-slate-600 text-xs font-semibold"
                      >
                        {t('common.cancel', 'Annuler')}
                      </button>
                    </div>

                    {quickPatientError && (
                      <div className="p-2.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{quickPatientError}</span>
                      </div>
                    )}

                    <form onSubmit={handleSaveQuickPatient} className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-2xs font-semibold text-slate-700 dark:text-slate-300 mb-0.5">
                          {t('patients.lastName')} *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder={t('patients.lastNamePlaceholder', 'ex: BENALI')}
                          value={newLastName}
                          onChange={(e) => setNewLastName(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-2xs font-semibold text-slate-700 dark:text-slate-300 mb-0.5">
                          {t('patients.firstName')} *
                        </label>
                        <input
                          type="text"
                          required
                          placeholder={t('patients.firstNamePlaceholder', 'ex: Yassine')}
                          value={newFirstName}
                          onChange={(e) => setNewFirstName(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-2xs font-semibold text-slate-700 dark:text-slate-300 mb-0.5">
                          {t('patients.birthDate')} *
                        </label>
                        <input
                          type="date"
                          dir="ltr"
                          required
                          value={newBirthDate}
                          onChange={(e) => setNewBirthDate(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-2xs font-semibold text-slate-700 dark:text-slate-300 mb-0.5">
                          {t('patients.gender')} *
                        </label>
                        <select
                          value={newGender}
                          onChange={(e) => setNewGender(e.target.value as Gender)}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                        >
                          <option value="M">{t('patients.male', 'Masculin')} (M)</option>
                          <option value="F">{t('patients.female', 'Féminin')} (F)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-2xs font-semibold text-slate-700 dark:text-slate-300 mb-0.5">
                          {t('patients.phone')} ({t('common.optional', 'optionnel')})
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          placeholder="0550 12 34 56"
                          value={newPhone}
                          onChange={(e) => setNewPhone(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-2xs font-semibold text-slate-700 dark:text-slate-300 mb-0.5">
                          {t('patients.email')} ({t('common.optional', 'optionnel')})
                        </label>
                        <input
                          type="email"
                          dir="ltr"
                          placeholder="patient@email.com"
                          value={newEmail}
                          onChange={(e) => setNewEmail(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-2xs font-semibold text-slate-700 dark:text-slate-300 mb-0.5">
                          {t('patients.address')} ({t('common.optional', 'optionnelle')})
                        </label>
                        <input
                          type="text"
                          placeholder={t('patients.addressPlaceholder', 'Commune, Wilaya')}
                          value={newAddress}
                          onChange={(e) => setNewAddress(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                        />
                      </div>

                      <div className="sm:col-span-2 md:col-span-4 flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setShowQuickPatientForm(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200"
                        >
                          {t('common.cancel', 'Annuler')}
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingPatient}
                          className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                          {isSavingPatient ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                          {t('prescriptions.saveAndSelectPatient', 'Enregistrer et sélectionner')}
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>

              {/* Patient Allergies Alert if selected */}
              {selectedPatient && (
                <div className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-4 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-medium">
                    <User className="w-3.5 h-3.5 text-blue-600" />
                    <span>{selectedPatient.lastName.toUpperCase()} {selectedPatient.firstName} ({calculateAge(selectedPatient.birthDate)} {t('common.yearsOld', 'ans')})</span>
                  </div>
                  {selectedPatient.bloodGroup && (
                    <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-semibold">
                      {t('patients.bloodGroup')}: <span dir="ltr">{selectedPatient.bloodGroup}</span>
                    </span>
                  )}
                  {selectedPatient.allergies && selectedPatient.allergies.length > 0 && (
                    <span className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-1">
                      ⚠️ {t('patients.allergies')}: {selectedPatient.allergies.join(', ')}
                    </span>
                  )}
                  {selectedPatient.chronicDiseases && selectedPatient.chronicDiseases.length > 0 && (
                    <span className="text-slate-500 dark:text-slate-400">
                      {t('patients.chronicDiseases')}: {selectedPatient.chronicDiseases.join(', ')}
                    </span>
                  )}
                </div>
              )}

              {/* Reference Catalogue Disclaimer Banner */}
              <div className="px-3.5 py-2 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/50 rounded-xl flex items-center justify-between text-2xs text-blue-800 dark:text-blue-300">
                <span className="flex items-center gap-1.5 font-medium">
                  <Info className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  {t('prescriptions.nomenclatureNote', 'Référence issue de la nomenclature nationale — édition juin 2026.')}
                </span>
                <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">
                  {t('prescriptions.practitionerResponsibilityNote', 'Prescription sous la responsabilité exclusive du médecin praticien.')}
                </span>
              </div>

              {/* Add Medication Box */}
              <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Pill className="w-4 h-4 text-blue-600" />
                    {t('prescriptions.addMedication', 'Ajouter un médicament')}
                  </h3>
                  <span className="text-2xs text-slate-500">
                    {t('prescriptions.catalogueNote', 'Recherche dans le catalogue national (5 381 médicaments) ou saisie libre')}
                  </span>
                </div>

                {/* Catalogue Search Autocomplete */}
                <div ref={searchContainerRef} className="relative">
                  <div className="relative">
                    <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder={t('prescriptions.searchMedPlaceholder', 'Rechercher par nom commercial, DCI ou dosage (ex: Doliprane, Paracetamol, Amoxicilline, ARTIZ)...')}
                      value={medSearch}
                      onChange={handleSearchChange}
                      onKeyDown={handleSearchKeyDown}
                      onFocus={() => {
                        if (searchResults.length > 0) setShowDropdown(true);
                      }}
                      className="w-full ps-9 pe-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                    />
                    {isSearching && (
                      <span className="absolute end-3 top-2.5 text-2xs text-slate-400 animate-pulse">
                        {t('prescriptions.searching', 'Recherche...')}
                      </span>
                    )}
                  </div>

                  {/* Autocomplete Suggestions Dropdown */}
                  {showDropdown && (
                    <div
                      ref={dropdownRef}
                      className="absolute top-full inset-x-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl z-[1050] max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-700/60"
                    >
                      {searchResults.length > 0 ? (
                        searchResults.map((med, idx) => (
                          <button
                            key={med.id + '-' + idx}
                            type="button"
                            onClick={() => handleSelectNationalMedication(med)}
                            className={`w-full px-3.5 py-2 text-start flex items-center justify-between text-xs transition-colors ${
                              focusedIdx === idx
                                ? 'bg-blue-100/70 dark:bg-blue-900/60 text-blue-900 dark:text-blue-100'
                                : 'hover:bg-blue-50/70 dark:hover:bg-blue-950/40 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-sm text-slate-900 dark:text-white">
                                  {med.brandName}
                                </span>
                                {med.dosage && (
                                  <span dir="ltr" className="text-2xs font-mono px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-semibold">
                                    {med.dosage}
                                  </span>
                                )}
                                {med.list && (
                                  <span className="text-3xs px-1 py-0.5 rounded bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800">
                                    {med.list}
                                  </span>
                                )}
                              </div>

                              <div className="text-2xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                                <span className="font-medium text-slate-700 dark:text-slate-300">DCI: {med.dci}</span>
                                {med.form && <span>• {med.form}</span>}
                                {med.packaging && <span>• {med.packaging}</span>}
                              </div>

                              {med.laboratory && (
                                <div className="text-3xs text-slate-400 dark:text-slate-500 flex items-center gap-1">
                                  <Building2 className="w-3 h-3 shrink-0" />
                                  <span>{med.laboratory} {med.country ? `(${med.country})` : ''}</span>
                                </div>
                              )}
                            </div>

                            <span className="text-3xs px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 font-medium shrink-0 ms-2">
                              {t('prescriptions.selectBtn', 'Sélectionner')}
                            </span>
                          </button>
                        ))
                      ) : (
                        <div className="p-3.5 text-center text-xs space-y-2">
                          <p className="text-slate-500 dark:text-slate-400">
                            {t('prescriptions.noNationalResult', 'Aucun résultat dans le catalogue national pour')} « {medSearch} ».
                          </p>
                          <button
                            type="button"
                            onClick={handleFreeEntry}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {t('prescriptions.useFreeEntry', 'Utiliser en Saisie Libre')} (« {medSearch} »)
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Selected National Med Tag indicator */}
                {selectedNationalMed && (
                  <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg flex items-center justify-between text-xs text-emerald-800 dark:text-emerald-300">
                    <div className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        <strong className="font-bold">{selectedNationalMed.commercialName}</strong> ({selectedNationalMed.dci} - {selectedNationalMed.dosage}) • {selectedNationalMed.form}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedNationalMed(null)}
                      className="text-emerald-600 hover:text-emerald-800 dark:hover:text-emerald-200 text-2xs font-semibold underline"
                    >
                      {t('prescriptions.clearSelection', 'Effacer la sélection')}
                    </button>
                  </div>
                )}

                {/* Editable Medication Input Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 pt-1">
                  <div className="sm:col-span-2">
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      {t('prescriptions.medCommercialLabel', 'Nom commercial du médicament')} *
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      placeholder="DOLIPRANE, AMOXICILLINE..."
                      value={customMedName}
                      onFocus={() => setShowDropdown(false)}
                      onChange={(e) => {
                        setCustomMedName(e.target.value);
                        if (selectedNationalMed && e.target.value !== selectedNationalMed.commercialName) {
                          setSelectedNationalMed(null);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      {t('prescriptions.dosageLabel', 'Dosage / Force')}
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder="1000 mg, 500 mg"
                      value={dosage}
                      onFocus={() => setShowDropdown(false)}
                      onChange={(e) => setDosage(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      {t('prescriptions.quantityLabel', 'Quantité prescrite')}
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder={t('prescriptions.quantityPlaceholder', 'ex: 1 boîte, 2 flacons')}
                      value={quantity}
                      onFocus={() => setShowDropdown(false)}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      {t('prescriptions.posologyLabel', 'Posologie / Prises (saisie libre du médecin)')} *
                    </label>
                    <input
                      ref={frequencyInputRef}
                      type="text"
                      required
                      autoComplete="off"
                      placeholder={t('prescriptions.posologyPlaceholder', 'ex: 1 comprimé 3 fois par jour')}
                      value={frequency}
                      onFocus={() => setShowDropdown(false)}
                      onChange={(e) => setFrequency(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-2xs font-semibold text-slate-600 dark:text-slate-400 mb-0.5">
                      {t('prescriptions.durationLabel', 'Durée du traitement')}
                    </label>
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder={t('prescriptions.durationPlaceholder', 'ex: 7 jours, 1 mois')}
                      value={duration}
                      onFocus={() => setShowDropdown(false)}
                      onChange={(e) => setDuration(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="flex items-end">
                    <button
                      type="button"
                      disabled={!canSave}
                      onClick={handleAddItem}
                      className="w-full py-1.5 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1 transition-colors shadow-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {t('prescriptions.addMedication', "Ajouter à l'ordonnance")}
                    </button>
                  </div>
                </div>
              </div>

              {/* Items List */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-2">
                  {t('prescriptions.prescribedMedsHeader', 'Médicaments prescrits')} ({items.length})
                </h3>

                {items.length === 0 ? (
                  <div className="p-8 text-center border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-slate-400 text-xs">
                    {t('prescriptions.noMedsAdded', "Aucun médicament ajouté pour l'instant. Utilisez le formulaire ci-dessus pour composer l'ordonnance.")}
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
                                <span dir="ltr" className="text-xs px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono">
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
                              {item.frequency}
                              {item.duration ? ` ${t('prescriptions.duringDuration', 'pendant')} ${item.duration}` : ''}
                            </p>
                            {item.instructions && (
                              <p className="text-2xs text-slate-500 dark:text-slate-400 italic">
                                {t('common.notes', 'Note')}: {item.instructions}
                              </p>
                            )}
                          </div>
                        </div>

                        {canSave && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            className="text-slate-400 hover:text-rose-600 p-1 rounded-lg"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Diagnosis & Advice */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('prescriptions.diagnosisOptionalLabel', 'Indication / Diagnostic (optionnel)')}
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    placeholder={t('prescriptions.diagnosisPlaceholder', 'ex: Rhinopharyngite aiguë, HTA')}
                    value={diagnosis}
                    onFocus={() => setShowDropdown(false)}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('prescriptions.adviceLabel', 'Conseils hygiéno-diététiques / Recommandations')}
                  </label>
                  <input
                    type="text"
                    autoComplete="off"
                    placeholder={t('prescriptions.advicePlaceholder', "ex: Boire beaucoup d'eau, repos 3 jours")}
                    value={notes}
                    onFocus={() => setShowDropdown(false)}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </>
          ) : (
            /* Printable Algerian Ordonnance Preview (A4 / A5 Configured) */
            <div className="flex flex-col items-center w-full">
              <div className="mb-3 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400 print:hidden">
                <span>{t('printFormat.activePaperLabel', 'Format configuré :')}</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {prescriptionPaperSize}
                </span>
                <span className="font-mono text-[11px]" dir="ltr">
                  ({paperSpec.dimensionsLabel})
                </span>
                {activeOrdonnanceModel && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                    {t('ordonnanceModel.activeBadge', 'Modèle PDF du cabinet actif')}
                  </span>
                )}
              </div>

              <OrdonnanceDocument
                settings={currentSettings}
                logoUrl={currentLogo}
                patient={selectedPatient}
                prescriptionDate={date}
                reference={prescriptionToEdit?.reference || 'ORD-PREVIEW'}
                items={items}
                notes={notes}
                language={language}
                paperSize={prescriptionPaperSize}
              />

              {canPrint && (
                <div className="mt-4 flex gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold flex items-center gap-2 hover:bg-slate-800 transition-colors shadow-sm cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    {`${t('printFormat.printPrescriptionBase', "Imprimer l'ordonnance")} (${prescriptionPaperSize})`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {t('common.cancel', 'Annuler')}
          </button>

          {canSave && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isSaving}
                onClick={handleSave}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-blue-500/20 disabled:opacity-50"
              >
                {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSignature className="w-4 h-4" />}
                {t('common.save', 'Enregistrer l\'ordonnance')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
