import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Save,
  CheckCircle2,
  Stethoscope,
  Activity,
  HeartPulse,
  Scale,
  Thermometer,
  FileText,
  User,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Calendar,
  UserPlus,
  Search,
  BookOpen,
  Sparkles,
  Clock,
  Layers,
} from 'lucide-react';
import { Consultation, MedicalVitals, ConsultationStatus, Patient, ClinicalTemplateCategory } from '../../types';
import { StorageRepository } from '../../services/storage';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { calculateBMI, getBMICategory, formatDZD } from '../../utils/formatters';
import { ClinicalTemplateModal } from './ClinicalTemplateModal';

interface ConsultationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Omit<Consultation, 'id' | 'reference' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  preselectedPatientId?: string;
  consultationToEdit?: Consultation | null;
  onOpenNewPatient?: () => void;
}

export const ConsultationModal: React.FC<ConsultationModalProps> = ({
  isOpen,
  onClose,
  onSave,
  preselectedPatientId,
  consultationToEdit,
  onOpenNewPatient,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();

  const canCreatePatient = hasPermission('patients.create');
  const canUseTemplates = hasPermission('clinical_templates.view');
  const canSaveDraft = hasPermission(consultationToEdit ? 'consultations.update' : 'consultations.create');
  const canFinalize = hasPermission('consultations.finalize') && canSaveDraft;
  const canCreateFollowUpAppointment = hasPermission('appointments.create');

  const [patients, setPatients] = useState<Patient[]>([]);
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [patientId, setPatientId] = useState<string>('');
  const [patientSearchQuery, setPatientSearchQuery] = useState<string>('');
  const [showPatientDropdown, setShowPatientDropdown] = useState<boolean>(false);
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 16));

  const [systolicBp, setSystolicBp] = useState<string>('');
  const [diastolicBp, setDiastolicBp] = useState<string>('');
  const [weight, setWeight] = useState<string>('');
  const [height, setHeight] = useState<string>('');
  const [temperature, setTemperature] = useState<string>('');
  const [heartRate, setHeartRate] = useState<string>('');
  const [bloodSugar, setBloodSugar] = useState<string>('');
  const [spO2, setSpO2] = useState<string>('');

  const [reason, setReason] = useState<string>('');
  const [relevantHistory, setRelevantHistory] = useState<string>('');
  const [clinicalExamination, setClinicalExamination] = useState<string>('');
  const [observations, setObservations] = useState<string>('');
  const [diagnosis, setDiagnosis] = useState<string>('');
  const [actionPlan, setActionPlan] = useState<string>('');
  const [plannedTreatment, setPlannedTreatment] = useState<string>('');
  const [recommendations, setRecommendations] = useState<string>('');
  const [followUpDate, setFollowUpDate] = useState<string>('');
  const [fee, setFee] = useState<number>(2000);
  const [billingStatus, setBillingStatus] = useState<'PAID' | 'UNPAID' | 'PARTIAL'>('PAID');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Separate tall patient search window state
  const [isPatientSearchModalOpen, setIsPatientSearchModalOpen] = useState(false);
  const [patientFilter, setPatientFilter] = useState<'ALL' | 'M' | 'F' | 'RISK'>('ALL');

  // Template insertion & Follow-up scheduling state
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [templateTarget, setTemplateTarget] = useState<'clinicalExamination' | 'diagnosis' | 'observations'>('clinicalExamination');
  const [templateCategory, setTemplateCategory] = useState<ClinicalTemplateCategory>('EXAMEN_CLINIQUE');
  const [scheduleFollowUp, setScheduleFollowUp] = useState(false);
  const [followUpTime, setFollowUpTime] = useState('09:00');

  const openTemplatePicker = (target: 'clinicalExamination' | 'diagnosis' | 'observations', category: ClinicalTemplateCategory) => {
    if (!canUseTemplates) return;
    setTemplateTarget(target);
    setTemplateCategory(category);
    setIsTemplateModalOpen(true);
  };

  const handleApplyTemplate = (content: string, mode: 'replace' | 'append') => {
    if (templateTarget === 'clinicalExamination') {
      setClinicalExamination((prev) => (mode === 'replace' ? content : prev ? `${prev}\n\n${content}` : content));
    } else if (templateTarget === 'diagnosis') {
      setDiagnosis((prev) => (mode === 'replace' ? content : prev ? `${prev} | ${content}` : content));
    } else if (templateTarget === 'observations') {
      setObservations((prev) => (mode === 'replace' ? content : prev ? `${prev}\n\n${content}` : content));
    }
  };

  useEffect(() => {
    const list = (StorageRepository.getPatients() as any[]).filter((p: any) => !p.archived && p.id);
    setPatients(list);

    if (consultationToEdit) {
      setPatientId(consultationToEdit.patientId);
      setDate(consultationToEdit.date.slice(0, 16));
      setSystolicBp(consultationToEdit.vitals.systolicBp ? String(consultationToEdit.vitals.systolicBp) : '');
      setDiastolicBp(consultationToEdit.vitals.diastolicBp ? String(consultationToEdit.vitals.diastolicBp) : '');
      setWeight(consultationToEdit.vitals.weight ? String(consultationToEdit.vitals.weight) : '');
      setHeight(consultationToEdit.vitals.height ? String(consultationToEdit.vitals.height) : '');
      setTemperature(consultationToEdit.vitals.temperature ? String(consultationToEdit.vitals.temperature) : '');
      setHeartRate(consultationToEdit.vitals.heartRate ? String(consultationToEdit.vitals.heartRate) : '');
      setBloodSugar(consultationToEdit.vitals.bloodSugar ? String(consultationToEdit.vitals.bloodSugar) : '');
      setSpO2(consultationToEdit.vitals.spO2 ? String(consultationToEdit.vitals.spO2) : '');
      setReason(consultationToEdit.reason);
      setRelevantHistory(consultationToEdit.relevantHistory || '');
      setClinicalExamination(consultationToEdit.clinicalExamination);
      setObservations(consultationToEdit.observations || '');
      setDiagnosis(consultationToEdit.diagnosis);
      setActionPlan(consultationToEdit.actionPlan);
      setPlannedTreatment(consultationToEdit.plannedTreatment || '');
      setRecommendations(consultationToEdit.recommendations || '');
      setFollowUpDate(consultationToEdit.followUpDate || '');
      setFee(consultationToEdit.fee || 2000);
      setBillingStatus(consultationToEdit.billingStatus || 'PAID');
    } else {
      if (preselectedPatientId && list.some((p: any) => p.id === preselectedPatientId)) {
        setPatientId(preselectedPatientId);
      } else {
        setPatientId('');
      }
      setPatientSearchQuery('');
      setShowPatientDropdown(false);
      setIsPatientSearchModalOpen(false);
      setPatientFilter('ALL');
      setDate(new Date().toISOString().slice(0, 16));
      setSystolicBp('');
      setDiastolicBp('');
      setWeight('');
      setHeight('');
      setTemperature('');
      setHeartRate('');
      setBloodSugar('');
      setSpO2('');
      setReason('');
      setRelevantHistory('');
      setClinicalExamination('');
      setObservations('');
      setDiagnosis('');
      setActionPlan('');
      setPlannedTreatment('');
      setRecommendations('');
      setFollowUpDate('');
      setFee(2000);
      setBillingStatus('PAID');
      setStep(1);
    }
    setError(null);
  }, [consultationToEdit, preselectedPatientId, isOpen]);

  useEffect(() => {
    if (preselectedPatientId) {
      setPatientId(preselectedPatientId);
    }
  }, [preselectedPatientId]);

  if (!isOpen) return null;

  const searchedPatients = patients.filter((p) => {
    if (patientFilter === 'M' && p.gender !== 'M') return false;
    if (patientFilter === 'F' && p.gender !== 'F') return false;
    if (patientFilter === 'RISK' && (!p.allergies?.length && !p.chronicDiseases?.length)) return false;

    const q = patientSearchQuery.toLowerCase().trim();
    if (!q) return true;
    const fullName = `${p.lastName} ${p.firstName}`.toLowerCase();
    const reverseName = `${p.firstName} ${p.lastName}`.toLowerCase();
    const phone = (p.phone || '').toLowerCase();
    const ref = (p.reference || '').toLowerCase();
    const blood = (p.bloodGroup || '').toLowerCase();
    return (
      fullName.includes(q) ||
      reverseName.includes(q) ||
      phone.includes(q) ||
      ref.includes(q) ||
      blood.includes(q)
    );
  });

  const handleNext = () => {
    if (step === 1) {
      if (!patientId || !patientId.trim()) {
        setError(t('consultations.selectPatientBeforeContinue', 'Veuillez sélectionner un patient avant de continuer.'));
        return;
      }
      const found = patients.find((p) => p.id === patientId);
      if (!found) {
        setError(t('consultations.patientNotFoundRefresh', 'Le patient sélectionné est introuvable. Veuillez le sélectionner à nouveau.'));
        return;
      }
      setError(null);
      setStep(2);
    } else if (step === 2) {
      setError(null);
      setStep(3);
    }
  };

  const selectedPatient = patients.find((p) => p.id === patientId);

  const numWeight = weight ? parseFloat(weight) : undefined;
  const numHeight = height ? parseFloat(height) : undefined;
  const bmi = calculateBMI(numWeight, numHeight);
  const bmiCategory = bmi ? getBMICategory(bmi, language) : null;

  const handleSave = async (status: ConsultationStatus) => {
    const allowed = status === 'FINALIZED' ? canFinalize : canSaveDraft;
    if (!allowed) {
      setError(t('common.accessDenied', 'Permission insuffisante pour enregistrer cette consultation.'));
      return;
    }
    if (!patientId || !patientId.trim()) {
      setError(t('consultations.selectPatientRequired', 'Veuillez sélectionner un patient.'));
      setStep(1);
      return;
    }
    if (!reason.trim()) {
      setError(t('consultations.reason') + ' ' + t('common.required'));
      setStep(3);
      return;
    }
    if (!diagnosis.trim()) {
      setError(t('consultations.diagnosis') + ' ' + t('common.required'));
      setStep(3);
      return;
    }

    const patient = patients.find((p) => p.id === patientId);
    if (!patient) {
      setError(t('consultations.patientNotFound', 'Patient introuvable.'));
      setStep(1);
      return;
    }

    const vitals: MedicalVitals = {
      systolicBp: systolicBp ? parseFloat(systolicBp) : undefined,
      diastolicBp: diastolicBp ? parseFloat(diastolicBp) : undefined,
      weight: numWeight,
      height: numHeight,
      bmi,
      temperature: temperature ? parseFloat(temperature) : undefined,
      heartRate: heartRate ? parseInt(heartRate, 10) : undefined,
      bloodSugar: bloodSugar ? parseFloat(bloodSugar) : undefined,
      spO2: spO2 ? parseFloat(spO2) : undefined,
    };

    setIsSubmitting(true);
    setError(null);

    try {
      await onSave({
        patientId,
        patientName: `${patient.lastName.toUpperCase()} ${patient.firstName}`,
        date: new Date(date).toISOString(),
        vitals,
        reason: reason.trim(),
        relevantHistory: relevantHistory.trim() || undefined,
        clinicalExamination: clinicalExamination.trim(),
        observations: observations.trim() || undefined,
        diagnosis: diagnosis.trim(),
        actionPlan: actionPlan.trim(),
        plannedTreatment: plannedTreatment.trim() || undefined,
        recommendations: recommendations.trim() || undefined,
        followUpDate: followUpDate || undefined,
        status,
        finalizedAt: status === 'FINALIZED' ? new Date().toISOString() : undefined,
        fee,
        billingStatus,
      });

      // Automatically schedule follow-up appointment if requested and authorized
      if (canCreateFollowUpAppointment && scheduleFollowUp && followUpDate) {
        const existingAppts = StorageRepository.getAppointments().filter(
          (a) => a.patientId === patientId && a.date === followUpDate && a.status !== 'CANCELLED'
        );
        if (existingAppts.length === 0) {
          await StorageRepository.addAppointment({
            patientId,
            patientName: `${patient.lastName.toUpperCase()} ${patient.firstName}`,
            patientPhone: patient.phone || '',
            date: followUpDate,
            startTime: followUpTime || '09:00',
            durationMinutes: 20,
            type: 'FOLLOW_UP',
            reason:
              language === 'ar'
                ? `زيارة متابعة بعد الاستشارة: ${reason || diagnosis}`
                : `Visite de contrôle suite à la consultation : ${reason || diagnosis}`,
            status: 'SCHEDULED',
          });
        }
      }

      onClose();
    } catch (err: any) {
      setError(err?.message || t('consultations.saveError', "Erreur lors de l'enregistrement de la consultation."));
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl overflow-hidden my-6 flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {consultationToEdit ? t('consultations.editTitle', 'Modifier la consultation') : t('consultations.newConsultation')}
              </h2>
              <p className="text-xs text-slate-500">{t('consultations.modalSubtitle', 'Examen clinique, constantes et conduite médicale')}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 3-Step Wizard Navigation */}
        <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 text-xs font-bold shrink-0">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`py-3 px-4 flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              step === 1
                ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <User className="w-4 h-4" />
            <span className="hidden sm:inline">{t('consultations.stepPatient', '1. Patient')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!patientId) {
                setError(t('consultations.selectPatientBeforeContinue', 'Veuillez sélectionner un patient avant de continuer.'));
                return;
              }
              setError(null);
              setStep(2);
            }}
            className={`py-3 px-4 flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              step === 2
                ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <Activity className="w-4 h-4" />
            <span className="hidden sm:inline">{t('consultations.stepVitals', '2. Constantes')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!patientId) {
                setError(t('consultations.selectPatientBeforeContinue', 'Veuillez sélectionner un patient avant de continuer.'));
                return;
              }
              setError(null);
              setStep(3);
            }}
            className={`py-3 px-4 flex items-center justify-center gap-2 border-b-2 transition-colors cursor-pointer ${
              step === 3
                ? 'border-blue-600 text-blue-600 dark:text-blue-400 bg-white dark:bg-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span className="hidden sm:inline">{t('consultations.stepClinical', '3. Examen & Conduite')}</span>
          </button>
        </div>

        {/* Modal Form Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6 text-xs">
          {error && (
            <div className="p-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs flex items-center gap-2 font-medium shadow-xs">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: PATIENT SELECTION */}
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <label className="block font-bold text-slate-700 dark:text-slate-300">
                  {t('consultations.selectPatient')} *
                </label>
                {onOpenNewPatient && canCreatePatient && (
                  <button
                    type="button"
                    onClick={onOpenNewPatient}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-transform active:scale-95 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> + {t('patients.newPatient', 'Nouveau patient')}
                  </button>
                )}
              </div>

              {!selectedPatient ? (
                <div className="space-y-2">
                  <div
                    onClick={() => setIsPatientSearchModalOpen(true)}
                    className="relative flex items-center cursor-pointer group"
                  >
                    <Search className="w-4 h-4 absolute start-3 text-slate-400 group-hover:text-blue-600 transition-colors pointer-events-none" />
                    <input
                      type="text"
                      readOnly
                      value={patientSearchQuery}
                      placeholder={t('consultations.searchPatientHintPlaceholder', 'Rechercher par nom, prénom, téléphone ou référence...')}
                      className="w-full ps-9 pe-28 py-3 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer shadow-xs group-hover:border-blue-400 transition-colors"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPatientSearchModalOpen(true);
                      }}
                      className="absolute end-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
                    >
                      <Search className="w-3.5 h-3.5" />
                      <span>{t('consultations.browseBtn', 'Parcourir')}</span>
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('consultations.clickToOpenFullSearch', "Cliquez sur le champ pour ouvrir la recherche complète sur tout l'écran.")}
                  </p>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 space-y-2 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-900 dark:text-blue-100 text-sm flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      {selectedPatient.lastName.toUpperCase()} {selectedPatient.firstName}
                    </span>
                    <div className="flex items-center gap-2">
                      <span dir="ltr" className="font-mono text-xs font-bold text-blue-700 dark:text-blue-300">
                        {selectedPatient.reference}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPatientId('');
                          setPatientSearchQuery('');
                          setIsPatientSearchModalOpen(true);
                        }}
                        className="px-2.5 py-1 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                      >
                        {t('consultations.changePatient', 'Changer de patient')}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <div>{t('patients.gender')}: {selectedPatient.gender === 'M' ? t('patients.male', 'Homme') : t('patients.female', 'Femme')}</div>
                    <div>{t('patients.phone')}: <span dir="ltr">{selectedPatient.phone || '-'}</span></div>
                    <div>{t('patients.bloodGroup')}: <span dir="ltr">{selectedPatient.bloodGroup || t('common.unknown', 'Inconnu')}</span></div>
                    <div>{t('patients.birthDate')}: <span dir="ltr">{selectedPatient.birthDate || '-'}</span></div>
                  </div>

                  {selectedPatient.allergies && selectedPatient.allergies.length > 0 && (
                    <div className="text-[11px] text-rose-700 dark:text-rose-400 font-bold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{t('patients.allergies')}: {selectedPatient.allergies.join(', ')}</span>
                    </div>
                  )}

                  {selectedPatient.chronicDiseases && selectedPatient.chronicDiseases.length > 0 && (
                    <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold flex items-center gap-1">
                      <Activity className="w-3.5 h-3.5" />
                      <span>{t('patients.chronicDiseases')}: {selectedPatient.chronicDiseases.join(', ')}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.dateTimeLabel', 'Date & Heure de la consultation')}
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.fee')} ({t('common.currency', 'DA')})
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={fee}
                    onChange={(e) => setFee(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono font-bold"
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: VITALS & MEASUREMENTS */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="text-slate-500 text-xs">
                {t('consultations.vitalsHelp', "Saisissez les constantes vitales du patient mesurées lors de l'examen (tous les champs sont optionnels).")}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.systolicBp', 'Tension Systolique (mmHg)')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={systolicBp}
                    onChange={(e) => setSystolicBp(e.target.value)}
                    placeholder="120"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.diastolicBp', 'Tension Diastolique (mmHg)')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={diastolicBp}
                    onChange={(e) => setDiastolicBp(e.target.value)}
                    placeholder="80"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.heartRate', 'Pouls (bpm)')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={heartRate}
                    onChange={(e) => setHeartRate(e.target.value)}
                    placeholder="72"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.temperature', 'Température (°C)')}
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    dir="ltr"
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value)}
                    placeholder="37.0"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.weight', 'Poids (kg)')}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    dir="ltr"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    placeholder="75"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.height', 'Taille (cm)')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={height}
                    onChange={(e) => setHeight(e.target.value)}
                    placeholder="175"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.bloodSugar', 'Glycémie (g/L)')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    dir="ltr"
                    value={bloodSugar}
                    onChange={(e) => setBloodSugar(e.target.value)}
                    placeholder="1.05"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.spO2', 'Saturation SpO2 (%)')}
                  </label>
                  <input
                    type="number"
                    dir="ltr"
                    value={spO2}
                    onChange={(e) => setSpO2(e.target.value)}
                    placeholder="98"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              {bmi && bmiCategory && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-slate-700 dark:text-slate-300 block">{t('consultations.bmiTitle', 'Indice de Masse Corporelle (IMC) :')}</span>
                    <span className="text-[11px] text-slate-500">{t('consultations.bmiAutoNote', 'Calculé automatiquement selon le poids et la taille')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span dir="ltr" className="text-xl font-mono font-black text-slate-900 dark:text-white">{bmi}</span>
                    <span className={`px-2.5 py-1 rounded-md text-xs font-bold border ${bmiCategory.color}`}>
                      {bmiCategory.label}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 3: CLINICAL EXAMINATION, DIAGNOSIS & MANAGEMENT */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('consultations.reason')} *
                </label>
                <input
                  type="text"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t('consultations.reasonPlaceholder')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-semibold text-slate-700 dark:text-slate-300">
                      {t('consultations.clinicalExamination')}
                    </label>
                    {canUseTemplates && (
                      <button
                        type="button"
                        onClick={() => openTemplatePicker('clinicalExamination', 'EXAMEN_CLINIQUE')}
                        className="text-blue-600 dark:text-blue-400 text-[11px] font-bold flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>{t('consultations.templateBtn', 'Modèle')}</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={clinicalExamination}
                    onChange={(e) => setClinicalExamination(e.target.value)}
                    placeholder={t('consultations.clinicalExamPlaceholder')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.observationsLabel', "Observations & Données d'interrogatoire")}
                  </label>
                  <textarea
                    rows={3}
                    value={observations}
                    onChange={(e) => setObservations(e.target.value)}
                    placeholder={t('consultations.observationsPlaceholder', 'Évolution des symptômes, facteurs déclenchants...')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-blue-50/50 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60">
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-blue-950 dark:text-blue-100">
                    {t('consultations.diagnosis')} *
                  </label>
                  {canUseTemplates && (
                    <button
                      type="button"
                      onClick={() => openTemplatePicker('diagnosis', 'DIAGNOSTIC')}
                      className="text-blue-700 dark:text-blue-300 text-[11px] font-bold flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>{t('consultations.diagnosisTemplateBtn', 'Modèle diagnostic')}</span>
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  placeholder={t('consultations.diagnosisPlaceholder')}
                  className="w-full px-3 py-2 border border-blue-300 dark:border-blue-800 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.actionPlan')}
                  </label>
                  <textarea
                    rows={2}
                    value={actionPlan}
                    onChange={(e) => setActionPlan(e.target.value)}
                    placeholder={t('consultations.actionPlanPlaceholder')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.recommendations')}
                  </label>
                  <textarea
                    rows={2}
                    value={recommendations}
                    onChange={(e) => setRecommendations(e.target.value)}
                    placeholder={t('consultations.recommendationsPlaceholder', 'Conseils hygiéno-diététiques, surveillance...')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.followUpDate')}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={followUpDate}
                    onChange={(e) => {
                      setFollowUpDate(e.target.value);
                      if (e.target.value) setScheduleFollowUp(true);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />

                  {followUpDate && canCreateFollowUpAppointment && (
                    <div className="mt-2 p-2.5 rounded-lg bg-blue-50/60 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-blue-900 dark:text-blue-200">
                        <input
                          type="checkbox"
                          checked={scheduleFollowUp}
                          onChange={(e) => setScheduleFollowUp(e.target.checked)}
                          className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span>{t('consultations.scheduleFollowUpCheck', "Planifier le rendez-vous de suivi dans l'agenda")}</span>
                      </label>

                      {scheduleFollowUp && (
                        <div className="flex items-center gap-2 text-xs pt-1">
                          <Clock className="w-3.5 h-3.5 text-blue-600" />
                          <span className="text-slate-600 dark:text-slate-400">{t('consultations.followUpTimeLabel', 'Heure du RDV :')}</span>
                          <input
                            type="time"
                            dir="ltr"
                            value={followUpTime}
                            onChange={(e) => setFollowUpTime(e.target.value)}
                            className="px-2 py-1 rounded border border-blue-300 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs font-mono font-bold"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('consultations.feeSettlementLabel', 'Règlement des honoraires')}
                  </label>
                  <select
                    value={billingStatus}
                    onChange={(e) => setBillingStatus(e.target.value as any)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    <option value="PAID">{t('consultations.feePaid', 'Payé')} ({formatDZD(fee)})</option>
                    <option value="UNPAID">{t('consultations.feeUnpaid', 'Non payé (À régler)')}</option>
                    <option value="PARTIAL">{t('consultations.feePartial', 'Règlement partiel')}</option>
                  </select>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between shrink-0">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep((s) => (s - 1) as any);
                }}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" /> {t('common.previous', 'Précédent')}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-transform active:scale-95 cursor-pointer"
              >
                {t('common.next', 'Suivant')} <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            ) : (
              <>
                {canSaveDraft && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleSave('DRAFT')}
                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    <span>{t('consultations.saveDraftBtn', 'Enregistrer brouillon')}</span>
                  </button>
                )}

                {canFinalize && (
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleSave('FINALIZED')}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-transform active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t('consultations.finalizeSignBtn', 'Finaliser & Signer')}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {isTemplateModalOpen && (
        <ClinicalTemplateModal
          isOpen={isTemplateModalOpen}
          onClose={() => setIsTemplateModalOpen(false)}
          defaultCategory={templateCategory}
          currentText={
            templateTarget === 'clinicalExamination'
              ? clinicalExamination
              : templateTarget === 'diagnosis'
              ? diagnosis
              : observations
          }
          onSelectTemplate={handleApplyTemplate}
        />
      )}

      {/* Separate Tall Patient Search Window (Detached from consultation window, as tall as the screen) */}
      {isPatientSearchModalOpen && (
        <div dir={dir} className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl h-[94vh] max-h-[94vh] flex flex-col overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <span>{t('consultations.selectPatientTitle', 'Sélectionner un dossier patient')}</span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300">
                      {patients.length} {t('consultations.foldersCount', 'dossiers')}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('consultations.selectPatientSubtitle', 'Choisissez le patient pour ouvrir la consultation médicale')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {onOpenNewPatient && canCreatePatient && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsPatientSearchModalOpen(false);
                      onOpenNewPatient();
                    }}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>+ {t('patients.newPatient', 'Nouveau patient')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsPatientSearchModalOpen(false)}
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title={t('common.close', 'Fermer')}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Search Input Bar & Quick Filters */}
            <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 shrink-0">
              <div className="relative flex items-center">
                <Search className="w-5 h-5 absolute start-3.5 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={patientSearchQuery}
                  onChange={(e) => setPatientSearchQuery(e.target.value)}
                  placeholder={t('consultations.searchPatientPlaceholder', 'Rechercher par nom, prénom, téléphone, référence, groupe sanguin...')}
                  className="w-full ps-11 pe-10 py-3 border border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                />
                {patientSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setPatientSearchQuery('')}
                    className="absolute end-3 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Filters */}
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
                  <button
                    type="button"
                    onClick={() => setPatientFilter('ALL')}
                    className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                      patientFilter === 'ALL'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                    }`}
                  >
                    {t('common.all', 'Tous')} ({patients.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPatientFilter('M')}
                    className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                      patientFilter === 'M'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                    }`}
                  >
                    {t('consultations.filterMen', 'Hommes')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPatientFilter('F')}
                    className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                      patientFilter === 'F'
                        ? 'bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                    }`}
                  >
                    {t('consultations.filterWomen', 'Femmes')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPatientFilter('RISK')}
                    className={`px-3 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                      patientFilter === 'RISK'
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                    }`}
                  >
                    {t('consultations.filterRisk', 'Allergies / Chroniques')}
                  </button>
                </div>
                <span className="text-slate-400 font-mono text-[11px] hidden sm:inline">
                  {searchedPatients.length} {t('consultations.resultsLabel', 'résultat(s)')}
                </span>
              </div>
            </div>

            {/* Tall Scrollable Patient List (Takes full screen height) */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
              {searchedPatients.length === 0 ? (
                <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center p-6 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                    <User className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="font-bold text-slate-800 dark:text-white text-sm">
                      {t('consultations.noPatientFound', 'Aucun patient trouvé')}
                    </h4>
                    <p className="text-xs text-slate-500 mt-1 max-w-sm">
                      {t('consultations.noPatientMatchDesc', 'Vous pouvez modifier votre recherche ou créer un nouveau dossier.')}
                    </p>
                  </div>
                  {onOpenNewPatient && canCreatePatient && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsPatientSearchModalOpen(false);
                        onOpenNewPatient();
                      }}
                      className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>{t('consultations.createPatientBtn', 'Créer le dossier patient')}</span>
                    </button>
                  )}
                </div>
              ) : (
                searchedPatients.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => {
                      setPatientId(p.id);
                      setIsPatientSearchModalOpen(false);
                      setError(null);
                    }}
                    className="p-3.5 sm:p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/80 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 hover:border-blue-300 dark:hover:border-blue-700/60 transition-all cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3 group"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                        p.gender === 'F'
                          ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-400'
                          : 'bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400'
                      }`}>
                        {p.lastName.charAt(0)}{p.firstName.charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors text-sm">
                            {p.lastName.toUpperCase()} {p.firstName}
                          </span>
                          <span dir="ltr" className="font-mono text-xs font-bold text-blue-600 dark:text-blue-400 px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800">
                            {p.reference}
                          </span>
                          {p.bloodGroup && (
                            <span dir="ltr" className="text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                              {p.bloodGroup}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 mt-1 flex-wrap">
                          <span>{p.gender === 'M' ? t('patients.male', 'Homme') : t('patients.female', 'Femme')}</span>
                          <span>•</span>
                          <span dir="ltr">{p.phone || t('patients.noPhone', 'Pas de numéro')}</span>
                          {p.birthDate && (
                            <>
                              <span>•</span>
                              <span>{t('patients.bornOn', 'Né(e) le')} <span dir="ltr">{p.birthDate}</span></span>
                            </>
                          )}
                        </div>

                        {((p.allergies && p.allergies.length > 0) || (p.chronicDiseases && p.chronicDiseases.length > 0)) && (
                          <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                            {p.allergies?.map((a, i) => (
                              <span key={i} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60">
                                {t('patients.allergyPrefix', 'Allergie:')} {a}
                              </span>
                            ))}
                            {p.chronicDiseases?.map((c, i) => (
                              <span key={i} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60">
                                {c}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      className="px-4 py-2 bg-blue-600 group-hover:bg-blue-700 text-white rounded-xl text-xs font-bold shrink-0 transition-colors inline-flex items-center justify-center gap-1.5 shadow-xs cursor-pointer sm:self-center"
                    >
                      <span>{t('prescriptions.selectBtn', 'Sélectionner')}</span>
                      <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5 transition-transform" />
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Footer with summary and close */}
            <div className="px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-xs text-slate-500 shrink-0">
              <span>{t('consultations.clickToInsertPatient', "Cliquez sur un patient pour l'insérer dans la consultation")}</span>
              <button
                type="button"
                onClick={() => setIsPatientSearchModalOpen(false)}
                className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-300 font-semibold hover:bg-slate-100 cursor-pointer"
              >
                {t('common.close', 'Fermer')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
};
