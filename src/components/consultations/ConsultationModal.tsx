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
  const { t } = useTranslation();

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
  const [temperature, setTemperature] = useState<string>('37.0');
  const [heartRate, setHeartRate] = useState<string>('72');
  const [bloodSugar, setBloodSugar] = useState<string>('');
  const [spO2, setSpO2] = useState<string>('98');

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

  // Template insertion & Follow-up scheduling state
  const [isTemplateModalOpen, setIsTemplateModalOpen] = useState(false);
  const [templateTarget, setTemplateTarget] = useState<'clinicalExamination' | 'diagnosis' | 'observations'>('clinicalExamination');
  const [templateCategory, setTemplateCategory] = useState<ClinicalTemplateCategory>('EXAMEN_CLINIQUE');
  const [scheduleFollowUp, setScheduleFollowUp] = useState(false);
  const [followUpTime, setFollowUpTime] = useState('09:00');

  const openTemplatePicker = (target: 'clinicalExamination' | 'diagnosis' | 'observations', category: ClinicalTemplateCategory) => {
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
      setDate(new Date().toISOString().slice(0, 16));
      setSystolicBp('');
      setDiastolicBp('');
      setWeight('');
      setHeight('');
      setTemperature('37.0');
      setHeartRate('72');
      setBloodSugar('');
      setSpO2('98');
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

  const filteredPatients = patients.filter((p) => {
    const q = patientSearchQuery.toLowerCase().trim();
    if (!q) return true;
    const fullName = `${p.lastName} ${p.firstName}`.toLowerCase();
    const reverseName = `${p.firstName} ${p.lastName}`.toLowerCase();
    return (
      fullName.includes(q) ||
      reverseName.includes(q) ||
      p.phone.includes(q) ||
      p.reference.toLowerCase().includes(q)
    );
  }).slice(0, 8);

  const handleNext = () => {
    if (step === 1) {
      if (!patientId || !patientId.trim()) {
        setError('Veuillez sélectionner un patient avant de continuer.');
        return;
      }
      const found = patients.find((p) => p.id === patientId);
      if (!found) {
        setError('Le patient sélectionné est introuvable. Veuillez le sélectionner à nouveau.');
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
  const bmiCategory = bmi ? getBMICategory(bmi) : null;

  const handleSave = async (status: ConsultationStatus) => {
    if (!patientId || !patientId.trim()) {
      setError('Veuillez sélectionner un patient.');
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
      setError('Patient introuvable.');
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

      // Automatically schedule follow-up appointment if requested
      if (scheduleFollowUp && followUpDate) {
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
            reason: `Visite de contrôle suite à la consultation : ${reason || diagnosis}`,
            status: 'SCHEDULED',
          });
        }
      }

      onClose();
    } catch (err: any) {
      setError(err?.message || 'Erreur lors de l\'enregistrement de la consultation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-4xl overflow-hidden my-6 flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {consultationToEdit ? 'Modifier la consultation' : t('consultations.newConsultation')}
              </h2>
              <p className="text-xs text-slate-500">Examen clinique, constantes et conduite médicale</p>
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
            <span className="hidden sm:inline">1. Patient</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!patientId) {
                setError('Veuillez sélectionner un patient avant de continuer.');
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
            <span className="hidden sm:inline">2. Constantes</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!patientId) {
                setError('Veuillez sélectionner un patient avant de continuer.');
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
            <span className="hidden sm:inline">3. Examen & Conduite</span>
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
                {onOpenNewPatient && (
                  <button
                    type="button"
                    onClick={onOpenNewPatient}
                    className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 shadow-xs transition-transform active:scale-95 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" /> + Nouveau patient
                  </button>
                )}
              </div>

              {!selectedPatient ? (
                <div className="relative">
                  <div className="relative flex items-center">
                    <Search className="w-4 h-4 absolute start-3 text-slate-400 pointer-events-none" />
                    <input
                      type="text"
                      value={patientSearchQuery}
                      onChange={(e) => {
                        setPatientSearchQuery(e.target.value);
                        setShowPatientDropdown(true);
                      }}
                      onFocus={() => setShowPatientDropdown(true)}
                      placeholder="Rechercher par nom, prénom, téléphone ou référence..."
                      className="w-full ps-9 pe-3 py-2.5 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-semibold text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                    />
                  </div>

                  {showPatientDropdown && (
                    <div className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden z-50 max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredPatients.length === 0 ? (
                        <div className="p-4 text-center space-y-2">
                          <p className="text-slate-500 text-xs">Aucun patient trouvé pour « {patientSearchQuery} »</p>
                          {onOpenNewPatient && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowPatientDropdown(false);
                                onOpenNewPatient();
                              }}
                              className="px-3 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <UserPlus className="w-3.5 h-3.5" /> Créer ce patient
                            </button>
                          )}
                        </div>
                      ) : (
                        filteredPatients.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setPatientId(p.id);
                              setPatientSearchQuery('');
                              setShowPatientDropdown(false);
                              setError(null);
                            }}
                            className="w-full p-3 text-start hover:bg-blue-50/70 dark:hover:bg-slate-800 flex items-center justify-between transition-colors cursor-pointer group"
                          >
                            <div>
                              <div className="font-bold text-slate-900 dark:text-white group-hover:text-blue-600 transition-colors text-xs">
                                {p.lastName.toUpperCase()} {p.firstName}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5 font-mono">
                                <span className="text-blue-600 dark:text-blue-400 font-semibold">{p.reference}</span>
                                <span>•</span>
                                <span>{p.phone || 'Pas de tél'}</span>
                                <span>•</span>
                                <span>{p.gender === 'M' ? 'H' : 'F'}</span>
                              </div>
                            </div>
                            <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 group-hover:translate-x-1 transition-transform">
                              Sélectionner →
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 space-y-2 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-900 dark:text-blue-100 text-sm flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      {selectedPatient.lastName.toUpperCase()} {selectedPatient.firstName}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-blue-700 dark:text-blue-300">
                        {selectedPatient.reference}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setPatientId('');
                          setPatientSearchQuery('');
                          setShowPatientDropdown(true);
                        }}
                        className="px-2.5 py-1 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer"
                      >
                        Changer de patient
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <div>Sexe: {selectedPatient.gender === 'M' ? 'Homme' : 'Femme'}</div>
                    <div>Tél: {selectedPatient.phone || '-'}</div>
                    <div>Groupe: {selectedPatient.bloodGroup || 'Inconnu'}</div>
                    <div>Naissance: {selectedPatient.birthDate || '-'}</div>
                  </div>

                  {selectedPatient.allergies && selectedPatient.allergies.length > 0 && (
                    <div className="text-[11px] text-rose-700 dark:text-rose-400 font-bold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Allergies: {selectedPatient.allergies.join(', ')}</span>
                    </div>
                  )}

                  {selectedPatient.chronicDiseases && selectedPatient.chronicDiseases.length > 0 && (
                    <div className="text-[11px] text-indigo-700 dark:text-indigo-300 font-semibold flex items-center gap-1">
                      <Activity className="w-3.5 h-3.5" />
                      <span>Maladies chroniques: {selectedPatient.chronicDiseases.join(', ')}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Date & Heure de la consultation
                  </label>
                  <input
                    type="datetime-local"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Honoraires de consultation (DA)
                  </label>
                  <input
                    type="number"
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
                Saisissez les constantes vitales du patient mesurées lors de l'examen (tous les champs sont optionnels).
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tension Systolique (mmHg)
                  </label>
                  <input
                    type="number"
                    value={systolicBp}
                    onChange={(e) => setSystolicBp(e.target.value)}
                    placeholder="ex: 120"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Tension Diastolique (mmHg)
                  </label>
                  <input
                    type="number"
                    value={diastolicBp}
                    onChange={(e) => setDiastolicBp(e.target.value)}
                    placeholder="ex: 80"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Pouls (bpm)
                  </label>
                  <input
                    type="number"
                    value={heartRate}
                    onChange={(e) => setHeartRate(e.target.value)}
                    placeholder="ex: 72"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Température (°C)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value)}
                    placeholder="ex: 37.0"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Poids (kg)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    placeholder="ex: 75"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Taille (cm)
                  </label>
                  <input
                    type="number"
                    value={height}
                    onChange={(e) => setHeight(e.target.value)}
                    placeholder="ex: 175"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Glycémie (g/L)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={bloodSugar}
                    onChange={(e) => setBloodSugar(e.target.value)}
                    placeholder="ex: 1.05"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Saturation SpO2 (%)
                  </label>
                  <input
                    type="number"
                    value={spO2}
                    onChange={(e) => setSpO2(e.target.value)}
                    placeholder="ex: 98"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              {bmi && bmiCategory && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-slate-700 dark:text-slate-300 block">Indice de Masse Corporelle (IMC) :</span>
                    <span className="text-[11px] text-slate-500">Calculé automatiquement selon le poids et la taille</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xl font-mono font-black text-slate-900 dark:text-white">{bmi}</span>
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
                    <button
                      type="button"
                      onClick={() => openTemplatePicker('clinicalExamination', 'EXAMEN_CLINIQUE')}
                      className="text-blue-600 dark:text-blue-400 text-[11px] font-bold flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Modèle</span>
                    </button>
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
                    Observations & Données d'interrogatoire
                  </label>
                  <textarea
                    rows={3}
                    value={observations}
                    onChange={(e) => setObservations(e.target.value)}
                    placeholder="Évolution des symptômes, facteurs déclenchants..."
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-blue-50/50 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-900/60">
                <div className="flex items-center justify-between mb-1">
                  <label className="block font-bold text-blue-950 dark:text-blue-100">
                    {t('consultations.diagnosis')} *
                  </label>
                  <button
                    type="button"
                    onClick={() => openTemplatePicker('diagnosis', 'DIAGNOSTIC')}
                    className="text-blue-700 dark:text-blue-300 text-[11px] font-bold flex items-center gap-1 hover:underline cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Modèle diagnostic</span>
                  </button>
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
                    placeholder="Conseils hygiéno-diététiques, surveillance..."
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
                    value={followUpDate}
                    onChange={(e) => {
                      setFollowUpDate(e.target.value);
                      if (e.target.value) setScheduleFollowUp(true);
                    }}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />

                  {followUpDate && (
                    <div className="mt-2 p-2.5 rounded-lg bg-blue-50/60 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-900/60 space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-blue-900 dark:text-blue-200">
                        <input
                          type="checkbox"
                          checked={scheduleFollowUp}
                          onChange={(e) => setScheduleFollowUp(e.target.checked)}
                          className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span>Planifier le rendez-vous de suivi dans l'agenda</span>
                      </label>

                      {scheduleFollowUp && (
                        <div className="flex items-center gap-2 text-xs pt-1">
                          <Clock className="w-3.5 h-3.5 text-blue-600" />
                          <span className="text-slate-600 dark:text-slate-400">Heure du RDV :</span>
                          <input
                            type="time"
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
                    Règlement des honoraires
                  </label>
                  <select
                    value={billingStatus}
                    onChange={(e) => setBillingStatus(e.target.value as any)}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  >
                    <option value="PAID">Payé ({formatDZD(fee)})</option>
                    <option value="UNPAID">Non payé (À régler)</option>
                    <option value="PARTIAL">Règlement partiel</option>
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
                <ArrowLeft className="w-3.5 h-3.5" /> Précédent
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
                Suivant <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSave('DRAFT')}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>Enregistrer brouillon</span>
                </button>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleSave('FINALIZED')}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-transform active:scale-95 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Finaliser & Signer</span>
                </button>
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
    </div>,
    document.body
  );
};
