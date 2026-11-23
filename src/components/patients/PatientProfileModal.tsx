import React, { useState } from 'react';
import {
  X,
  User,
  HeartPulse,
  Stethoscope,
  FileSignature,
  FileText,
  Calendar,
  CreditCard,
  Phone,
  Mail,
  MapPin,
  AlertTriangle,
  Activity,
  Plus,
  Eye,
  Edit,
  Printer,
  History,
  FileImage,
  Banknote,
} from 'lucide-react';
import { Patient, Consultation, Prescription, MedicalDocument, Appointment, BillingRecord } from '../../types';
import { StorageRepository } from '../../services/storage';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import {
  calculateAge,
  formatDate,
  formatDateTime,
  formatDZD,
  getAppointmentStatusBadge,
  getDocumentTypeLabel,
} from '../../utils/formatters';
import { PatientMedicalHistorySection } from './PatientMedicalHistorySection';
import { PatientVitalsSection } from './PatientVitalsSection';
import { PatientImagingSection } from './PatientImagingSection';
import { DebtPaymentModal } from '../billing/DebtPaymentModal';

interface PatientProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  patientId: string | null;
  onEditPatient: (patient: Patient) => void;
  onStartConsultation: (patientId: string) => void;
  onNewPrescription: (patientId: string) => void;
  onNewDocument: (patientId: string) => void;
}

export const PatientProfileModal: React.FC<PatientProfileModalProps> = ({
  isOpen,
  onClose,
  patientId,
  onEditPatient,
  onStartConsultation,
  onNewPrescription,
  onNewDocument,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const [activeTab, setActiveTab] = useState<
    'SUMMARY' | 'HISTORY' | 'VITALS' | 'IMAGING' | 'CONSULTATIONS' | 'PRESCRIPTIONS' | 'DOCS' | 'APPTS' | 'BILLING'
  >('SUMMARY');
  const [isDebtModalOpen, setIsDebtModalOpen] = useState(false);
  const [selectedBillForDebt, setSelectedBillForDebt] = useState<BillingRecord | null>(null);

  const canEditBasic = hasPermission('patients.update_basic');
  const canViewMedical = hasPermission('patients.view_medical');
  const canViewHistory = hasPermission('medical_history.view');
  const canViewVitals = hasPermission('vitals.view');
  const canViewImaging = hasPermission('medical_attachments.view');
  const canViewConsultations = hasPermission('consultations.view');
  const canStartConsultation = hasPermission('consultations.create');
  const canViewPrescriptions = hasPermission('prescriptions.view');
  const canNewPrescription = hasPermission('prescriptions.create');
  const canViewDocuments = hasPermission('medical_documents.view');
  const canNewDocument = hasPermission('medical_documents.create');
  const canViewAppointments = hasPermission('appointments.view');
  const canViewBilling = hasPermission('billing.view');
  const canRecordPayment = hasPermission('billing.record_payment');

  const isTabAllowed = (tab: typeof activeTab): boolean => {
    switch (tab) {
      case 'SUMMARY':
        return true;
      case 'HISTORY':
        return canViewHistory;
      case 'VITALS':
        return canViewVitals;
      case 'IMAGING':
        return canViewImaging;
      case 'CONSULTATIONS':
        return canViewConsultations;
      case 'PRESCRIPTIONS':
        return canViewPrescriptions;
      case 'DOCS':
        return canViewDocuments;
      case 'APPTS':
        return canViewAppointments;
      case 'BILLING':
        return canViewBilling;
      default:
        return false;
    }
  };

  const currentTab = isTabAllowed(activeTab) ? activeTab : 'SUMMARY';

  if (!isOpen || !patientId) return null;

  const db = StorageRepository.getDatabase();
  const patient = db.patients.find((p) => p.id === patientId);

  if (!patient) return null;

  const consultations = canViewConsultations ? db.consultations.filter((c) => c.patientId === patient.id) : [];
  const prescriptions = canViewPrescriptions ? db.prescriptions.filter((rx) => rx.patientId === patient.id) : [];
  const documents = canViewDocuments ? db.medicalDocuments.filter((d) => d.patientId === patient.id) : [];
  const appointments = canViewAppointments ? db.appointments.filter((a) => a.patientId === patient.id) : [];
  const billings = canViewBilling ? db.billingRecords.filter((b) => b.patientId === patient.id) : [];

  const totalBilled = billings.reduce((sum, b) => sum + (b.totalAmount || 0), 0);
  const totalPaid = billings.reduce((sum, b) => sum + (b.amountPaid || 0), 0);
  const totalBalanceDue = billings.reduce((sum, b) => sum + (b.balanceDue || 0), 0);

  return (
    <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-5xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Profile Header */}
        <div className="p-6 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 text-white font-extrabold text-xl flex items-center justify-center shadow-md shrink-0">
              {patient.lastName.slice(0, 1)}
              {patient.firstName.slice(0, 1)}
            </div>

            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h1 className="text-lg md:text-xl font-extrabold text-slate-900 dark:text-white">
                  {patient.lastName.toUpperCase()} {patient.firstName}
                </h1>
                <span dir="ltr" className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300">
                  {patient.reference}
                </span>
                {canViewMedical && patient.bloodGroup && patient.bloodGroup !== 'UNKNOWN' && (
                  <span dir="ltr" className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300">
                    {patient.bloodGroup}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 mt-1 flex-wrap">
                <span>
                  {patient.gender === 'M' ? t('patientProfile.male', 'Homme') : t('patientProfile.female', 'Femme')}, {calculateAge(patient.birthDate)} {t('patientProfile.yearsOld', 'ans')} (<span dir="ltr">{formatDate(patient.birthDate)}</span>)
                </span>
                <span className="flex items-center gap-1 font-mono" dir="ltr">
                  <Phone className="w-3.5 h-3.5 text-slate-400" /> {patient.phone}
                </span>
                {patient.address && (
                  <span className="flex items-center gap-1 truncate max-w-xs">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" /> {patient.address}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-end md:self-center">
            {canStartConsultation && (
              <button
                onClick={() => onStartConsultation(patient.id)}
                className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition-transform active:scale-95 cursor-pointer"
              >
                <Stethoscope className="w-4 h-4" />
                <span>{t('patientProfile.consult', 'Consulter')}</span>
              </button>
            )}
            {canEditBasic && (
              <button
                onClick={() => onEditPatient(patient)}
                className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Edit className="w-3.5 h-3.5" />
                <span>{t('common.edit', 'Modifier')}</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 dark:border-slate-800 px-6 bg-slate-50/50 dark:bg-slate-950/50 overflow-x-auto scrollbar-none text-xs font-bold">
          <button
            onClick={() => setActiveTab('SUMMARY')}
            className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              currentTab === 'SUMMARY'
                ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <HeartPulse className="w-3.5 h-3.5" />
            <span>{t('patientProfile.tabs.summary', 'Synthèse')}</span>
          </button>
          {canViewHistory && (
            <button
              onClick={() => setActiveTab('HISTORY')}
              className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                currentTab === 'HISTORY'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>{t('patientProfile.tabs.medicalHistory', 'Historique médical')}</span>
            </button>
          )}
          {canViewVitals && (
            <button
              onClick={() => setActiveTab('VITALS')}
              className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                currentTab === 'VITALS'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{t('patientProfile.tabs.vitals', 'Constantes vitales')}</span>
            </button>
          )}
          {canViewImaging && (
            <button
              onClick={() => setActiveTab('IMAGING')}
              className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                currentTab === 'IMAGING'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <FileImage className="w-3.5 h-3.5" />
              <span>{t('patientProfile.tabs.imaging', 'Imagerie & Fichiers')}</span>
            </button>
          )}
          {canViewConsultations && (
            <button
              onClick={() => setActiveTab('CONSULTATIONS')}
              className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                currentTab === 'CONSULTATIONS'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Stethoscope className="w-3.5 h-3.5" />
              <span>{t('patientProfile.tabs.consultations', 'Consultations')} ({consultations.length})</span>
            </button>
          )}
          {canViewPrescriptions && (
            <button
              onClick={() => setActiveTab('PRESCRIPTIONS')}
              className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                currentTab === 'PRESCRIPTIONS'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <FileSignature className="w-3.5 h-3.5" />
              <span>{t('patientProfile.tabs.prescriptions', 'Ordonnances')} ({prescriptions.length})</span>
            </button>
          )}
          {canViewDocuments && (
            <button
              onClick={() => setActiveTab('DOCS')}
              className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                currentTab === 'DOCS'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{t('patientProfile.tabs.documents', 'Documents')} ({documents.length})</span>
            </button>
          )}
          {canViewAppointments && (
            <button
              onClick={() => setActiveTab('APPTS')}
              className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                currentTab === 'APPTS'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>{t('patientProfile.tabs.appointments', 'Rendez-vous')} ({appointments.length})</span>
            </button>
          )}
          {canViewBilling && (
            <button
              onClick={() => setActiveTab('BILLING')}
              className={`py-3 px-3.5 border-b-2 transition-colors whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
                currentTab === 'BILLING'
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>{t('patientProfile.tabs.billing', 'Caisse & Dettes')} ({billings.length})</span>
            </button>
          )}
        </div>

        {/* Tab Body */}
        <div className="p-6 overflow-y-auto flex-1 text-xs">
          {currentTab === 'HISTORY' && canViewHistory && (
            <PatientMedicalHistorySection patient={patient} />
          )}

          {currentTab === 'VITALS' && canViewVitals && (
            <PatientVitalsSection patient={patient} />
          )}

          {currentTab === 'IMAGING' && canViewImaging && (
            <PatientImagingSection patient={patient} />
          )}
          {currentTab === 'SUMMARY' && (
            <div className="space-y-6">
              {canViewMedical ? (
                <>
                  {/* Critical Alerts Banner (Allergies & Chronic Diseases) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/60">
                      <div className="flex items-center gap-2 font-bold text-rose-700 dark:text-rose-400 mb-2 text-sm">
                        <AlertTriangle className="w-4 h-4" />
                        <span>{t('patientProfile.knownAllergies', 'Allergies connues & Intolérances')}</span>
                      </div>
                      {patient.allergies && patient.allergies.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {patient.allergies.map((a, i) => (
                            <span
                              key={i}
                              className="px-2.5 py-1 rounded-md bg-rose-100 dark:bg-rose-900/60 text-rose-800 dark:text-rose-200 font-bold text-xs"
                            >
                              {a}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-slate-500 italic">{t('patientProfile.noAllergies', 'Aucune allergie signalée.')}</p>
                      )}
                    </div>

                    <div className="p-4 rounded-xl bg-indigo-50/80 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900/60">
                      <div className="flex items-center gap-2 font-bold text-indigo-700 dark:text-indigo-400 mb-2 text-sm">
                        <Activity className="w-4 h-4" />
                        <span>{t('patientProfile.chronicConditions', 'Affections & Pathologies Chroniques')}</span>
                      </div>
                      {patient.chronicDiseases && patient.chronicDiseases.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {patient.chronicDiseases.map((c, i) => (
                            <span
                              key={i}
                              className="px-2.5 py-1 rounded-md bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 font-bold text-xs"
                            >
                              {c}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-slate-500 italic">{t('patientProfile.noChronicConditions', 'Aucune maladie chronique déclarée.')}</p>
                      )}
                    </div>
                  </div>

                  {/* Clinical History Blocks */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <h3 className="font-bold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-wider mb-2">
                        {t('history.cat.ANTECEDENT', 'Antécédents médicaux')}
                      </h3>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {patient.medicalHistory || t('patientProfile.noMedicalHistory', 'Aucun antécédent médical noté.')}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <h3 className="font-bold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-wider mb-2">
                        {t('history.cat.CHIRURGICAL', 'Antécédents chirurgicaux')}
                      </h3>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                        {patient.surgicalHistory || t('patientProfile.noSurgicalHistory', 'Aucun antécédent chirurgical noté.')}
                      </p>
                    </div>
                  </div>

                  {/* Current Treatments */}
                  <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <h3 className="font-bold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-wider mb-2">
                      {t('patientProfile.currentTreatments', 'Traitements habituels en cours')}
                    </h3>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed font-mono whitespace-pre-line">
                      {patient.currentTreatments || t('patientProfile.noCurrentTreatments', 'Aucun traitement régulier en cours.')}
                    </p>
                  </div>
                </>
              ) : (
                <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-xs font-medium">
                  Les données cliniques détaillées (allergies, pathologies, antécédents, traitements et constantes) sont réservées au personnel médical autorisé.
                </div>
              )}

              {/* Administrative & Contact Information */}
              <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
                <h3 className="font-bold text-slate-800 dark:text-slate-200 text-xs uppercase tracking-wider mb-3">
                  {t('patientProfile.contactUrgency', 'Informations de contact & Urgence')}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <span className="text-slate-400 block text-[10px]">{t('patients.phone', 'Téléphone')}</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200" dir="ltr">{patient.phone}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{t('patients.emergencyContact', "Contact d'urgence")}</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">{patient.emergencyContact || '-'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{t('patients.emergencyPhone', "Téléphone d'urgence")}</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200" dir="ltr">{patient.emergencyPhone || '-'}</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {currentTab === 'CONSULTATIONS' && canViewConsultations && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  {t('patientProfile.consultationsHistory', 'Historique des consultations')} ({consultations.length})
                </span>
                {canStartConsultation && (
                  <button
                    onClick={() => onStartConsultation(patient.id)}
                    className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t('patientProfile.newConsultation', 'Nouvelle consultation')}
                  </button>
                )}
              </div>

              {consultations.length === 0 ? (
                <div className="p-8 text-center text-slate-400">{t('patientProfile.noConsultations', 'Aucune consultation enregistrée pour ce patient.')}</div>
              ) : (
                <div className="space-y-3">
                  {consultations.map((c) => (
                    <div
                      key={c.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span dir="ltr" className="font-mono font-bold text-blue-600 dark:text-blue-400">{c.reference}</span>
                          <span className="text-slate-400">•</span>
                          <span dir="ltr" className="text-slate-600 dark:text-slate-300 font-semibold">{formatDateTime(c.date)}</span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            c.status === 'FINALIZED'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {c.status === 'FINALIZED' ? t('consultations.statusFinalized', 'Finalisée') : t('consultations.statusDraft', 'Brouillon')}
                        </span>
                      </div>

                      <div className="font-bold text-slate-900 dark:text-white text-sm mb-1">
                        {t('consultations.reason', 'Motif')} : {c.reason}
                      </div>

                      {c.diagnosis && (
                        <div className="p-2.5 rounded-lg bg-blue-50/50 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/40 text-blue-900 dark:text-blue-200 mb-2">
                          <span className="font-bold">{t('consultations.diagnosis', 'Diagnostic')} : </span>
                          <span>{c.diagnosis}</span>
                        </div>
                      )}

                      {c.actionPlan && (
                        <div className="text-slate-600 dark:text-slate-300 mb-2">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">{t('consultations.actionPlan', 'Conduite à tenir')} : </span>
                          <span>{c.actionPlan}</span>
                        </div>
                      )}

                      {/* Vitals Summary Strip */}
                      <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                        {c.vitals.systolicBp && c.vitals.diastolicBp && (
                          <span className="font-mono" dir="ltr">
                            {t('vitals.shortBp', 'TA')}: {c.vitals.systolicBp}/{c.vitals.diastolicBp} mmHg
                          </span>
                        )}
                        {c.vitals.weight && <span className="font-mono" dir="ltr">{t('vitals.shortWeight', 'Poids')}: {c.vitals.weight} kg</span>}
                        {c.vitals.bmi && <span className="font-mono" dir="ltr">{t('vitals.shortBmi', 'IMC')}: {c.vitals.bmi}</span>}
                        {c.vitals.temperature && <span className="font-mono" dir="ltr">{t('vitals.shortTemp', 'T°')}: {c.vitals.temperature}°C</span>}
                        {c.vitals.heartRate && <span className="font-mono" dir="ltr">{t('vitals.shortPulse', 'Pouls')}: {c.vitals.heartRate} bpm</span>}
                        {c.vitals.bloodSugar && <span className="font-mono" dir="ltr">{t('vitals.shortGlucose', 'Glycémie')}: {c.vitals.bloodSugar} g/L</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {currentTab === 'PRESCRIPTIONS' && canViewPrescriptions && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  {t('patientProfile.deliveredPrescriptions', 'Ordonnances délivrées')} ({prescriptions.length})
                </span>
                {canNewPrescription && (
                  <button
                    onClick={() => onNewPrescription(patient.id)}
                    className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t('patientProfile.newPrescription', 'Nouvelle ordonnance')}
                  </button>
                )}
              </div>

              {prescriptions.length === 0 ? (
                <div className="p-8 text-center text-slate-400">{t('patientProfile.noPrescriptions', 'Aucune ordonnance émise pour ce patient.')}</div>
              ) : (
                <div className="space-y-3">
                  {prescriptions.map((rx) => (
                    <div
                      key={rx.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="flex items-center gap-2">
                          <span dir="ltr" className="font-mono font-bold text-purple-600 dark:text-purple-400">{rx.reference}</span>
                          <span className="text-slate-400">•</span>
                          <span dir="ltr" className="font-semibold">{formatDate(rx.date)}</span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold">
                            {rx.type === 'STANDARD'
                              ? t('prescriptions.typeStandard', 'Standard')
                              : rx.type === 'CHRONIQUE'
                              ? t('prescriptions.typeChronic', 'Chronique')
                              : rx.type === 'URGENCE'
                              ? t('prescriptions.typeUrgent', 'Urgence')
                              : rx.type === 'RENOUVELLEMENT'
                              ? t('prescriptions.typeRenewal', 'Renouvellement')
                              : rx.type}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5 ps-2 border-s-2 border-purple-300 dark:border-purple-700 my-2">
                        {rx.items.map((item, idx) => (
                          <div key={idx} className="text-xs">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {item.medicationName} {item.dosage}
                            </span>
                            <span className="text-slate-500 mx-1">—</span>
                            <span className="text-slate-700 dark:text-slate-300">{item.frequency}</span>
                            <span className="text-slate-500 mx-1">({item.duration})</span>
                          </div>
                        ))}
                      </div>

                      {rx.notes && (
                        <p className="text-[11px] text-slate-500 italic mt-1">{rx.notes}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {currentTab === 'DOCS' && canViewDocuments && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  {t('patientProfile.docsCertificates', 'Documents & Certificats')} ({documents.length})
                </span>
                {canNewDocument && (
                  <button
                    onClick={() => onNewDocument(patient.id)}
                    className="px-3 py-1.5 bg-blue-600 text-white rounded-lg font-bold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t('patientProfile.issueDocument', 'Émettre document')}
                  </button>
                )}
              </div>

              {documents.length === 0 ? (
                <div className="p-8 text-center text-slate-400">{t('patientProfile.noDocuments', 'Aucun document médical émis.')}</div>
              ) : (
                <div className="space-y-3">
                  {documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs flex items-start justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span dir="ltr" className="font-mono font-bold text-amber-600 dark:text-amber-400">{doc.reference}</span>
                          <span className="text-slate-400">•</span>
                          <span dir="ltr">{formatDate(doc.date)}</span>
                          <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                            {getDocumentTypeLabel(doc.type, language)}
                          </span>
                        </div>
                        <h4 className="font-bold text-slate-900 dark:text-white text-sm">{doc.title}</h4>
                        <p className="text-slate-600 dark:text-slate-300 line-clamp-2 mt-1 whitespace-pre-line text-[11px]">
                          {doc.content}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {currentTab === 'APPTS' && canViewAppointments && (
            <div className="space-y-4">
              <span className="font-bold text-slate-700 dark:text-slate-300 block">
                {t('patientProfile.appointmentsHistory', 'Rendez-vous programmés & historiques')} ({appointments.length})
              </span>
              {appointments.length === 0 ? (
                <div className="p-8 text-center text-slate-400">{t('patientProfile.noAppointments', 'Aucun rendez-vous enregistré.')}</div>
              ) : (
                <div className="space-y-2">
                  {appointments.map((a) => {
                    const badge = getAppointmentStatusBadge(a.status, language);
                    return (
                      <div
                        key={a.id}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between"
                      >
                        <div className="flex items-center gap-3">
                          <div className="w-12 text-center py-1 rounded bg-slate-100 dark:bg-slate-800 font-mono font-bold text-xs text-blue-600" dir="ltr">
                            {a.startTime}
                          </div>
                          <div>
                            <div dir="ltr" className="font-bold text-slate-800 dark:text-slate-200">{formatDate(a.date)}</div>
                            <div className="text-slate-500 text-[11px]">{a.reason}</div>
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.className}`}>
                          {badge.label}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {currentTab === 'BILLING' && canViewBilling && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-3 gap-3 flex-1">
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('billing.totalBilled', 'Total Facturé')}</span>
                    <span className="text-sm font-bold font-mono text-slate-900 dark:text-white" dir="ltr">{formatDZD(totalBilled)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('billing.totalPaid', 'Total Réglé')}</span>
                    <span className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400" dir="ltr">{formatDZD(totalPaid)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 text-[10px] block">{t('billing.balanceDue', 'Reste à payer')}</span>
                    <span className="text-sm font-bold font-mono text-rose-600 dark:text-rose-400" dir="ltr">{formatDZD(totalBalanceDue)}</span>
                  </div>
                </div>

                {totalBalanceDue > 0 && canRecordPayment && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBillForDebt(null);
                      setIsDebtModalOpen(true);
                    }}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer self-start sm:self-center shrink-0"
                  >
                    <Banknote className="w-4 h-4" />
                    <span>{t('billing.payDebt', 'Régler la créance')}</span>
                  </button>
                )}
              </div>

              {billings.length === 0 ? (
                <div className="p-8 text-center text-slate-400">{t('billing.noRecords', 'Aucun règlement enregistré.')}</div>
              ) : (
                <div className="space-y-3">
                  {billings.map((b) => (
                    <div
                      key={b.id}
                      className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2">
                            <span dir="ltr" className="font-mono font-bold text-slate-800 dark:text-slate-200">{b.reference}</span>
                            <span className="text-slate-400">•</span>
                            <span dir="ltr">{formatDate(b.date)}</span>
                            <span className="text-slate-500">
                              ({b.paymentMethod === 'ESPECES'
                                ? t('billing.cash', 'Espèces')
                                : b.paymentMethod === 'CARTE'
                                ? t('billing.card', 'Carte / CIB')
                                : b.paymentMethod === 'CHEQUE'
                                ? t('billing.check', 'Chèque')
                                : b.paymentMethod === 'VIREMENT'
                                ? t('billing.transfer', 'Virement')
                                : b.paymentMethod})
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {b.acts.map((act) => act.name).join(', ')}
                          </div>
                        </div>
                        <div className="text-end">
                          <div className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">{formatDZD(b.totalAmount)}</div>
                          <div className="text-[10px] font-semibold text-emerald-600" dir="ltr">{t('billing.paid', 'Payé')}: {formatDZD(b.amountPaid)}</div>
                          {b.balanceDue > 0 && (
                            <div className="text-[10px] font-bold text-rose-600" dir="ltr">{t('billing.due', 'Dû')}: {formatDZD(b.balanceDue)}</div>
                          )}
                        </div>
                      </div>

                      {/* Payment transactions ledger if partial payments exist */}
                      {b.paymentTransactions && b.paymentTransactions.length > 0 && (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1">
                          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                            {t('billing.paymentHistory', 'Historique des versements')} ({b.paymentTransactions.length}) :
                          </span>
                          <div className="space-y-1">
                            {b.paymentTransactions.map((tx) => (
                              <div
                                key={tx.id}
                                className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 flex items-center justify-between text-[11px]"
                              >
                                <span className="font-mono text-slate-600 dark:text-slate-400" dir="ltr">
                                  {tx.receiptNumber} ({formatDate(tx.date.slice(0, 10))})
                                </span>
                                <span className="font-mono font-bold text-emerald-600" dir="ltr">
                                  +{formatDZD(tx.amount)} ({tx.paymentMethod})
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {b.balanceDue > 0 && canRecordPayment && (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedBillForDebt(b);
                              setIsDebtModalOpen(true);
                            }}
                            className="text-emerald-600 dark:text-emerald-400 hover:underline font-bold text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>{t('billing.payBalance', 'Payer le solde restant')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {isDebtModalOpen && (
        <DebtPaymentModal
          isOpen={isDebtModalOpen}
          onClose={() => {
            setIsDebtModalOpen(false);
            setSelectedBillForDebt(null);
          }}
          targetBillingRecord={selectedBillForDebt}
          patientId={patient.id}
          onPaymentSuccess={() => {
            // refresh data
          }}
        />
      )}
    </div>
  );
};
