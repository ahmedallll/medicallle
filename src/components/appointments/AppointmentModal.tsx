import React, { useState, useEffect } from 'react';
import { X, CalendarDays, Clock, User, UserPlus, AlertCircle } from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { Appointment, AppointmentStatus, AppointmentType, Patient } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { calculateAge } from '../../utils/formatters';
import { PatientModal } from '../patients/PatientModal';

interface AppointmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialDate?: string;
  initialPatientId?: string;
  appointmentToEdit?: Appointment | null;
  onSaved: (appointment: Appointment) => void;
}

export const AppointmentModal: React.FC<AppointmentModalProps> = ({
  isOpen,
  onClose,
  initialDate,
  initialPatientId,
  appointmentToEdit,
  onSaved,
}) => {
  const { t, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const [patients, setPatients] = useState<Patient[]>(() =>
    StorageRepository.getDatabase().patients.filter((p) => !p.archived)
  );
  const [isNewPatientModalOpen, setIsNewPatientModalOpen] = useState(false);

  const canSaveAppointment = appointmentToEdit
    ? hasPermission('appointments.update')
    : hasPermission('appointments.create');
  const canCreatePatient = hasPermission('patients.create');

  const [patientId, setPatientId] = useState(initialPatientId || '');
  const [date, setDate] = useState(initialDate || new Date().toISOString().slice(0, 10));
  const [time, setTime] = useState('');
  const [duration, setDuration] = useState(20);
  const [type, setType] = useState<AppointmentType>('CONSULTATION');
  const [status, setStatus] = useState<AppointmentStatus>('SCHEDULED');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setPatients(StorageRepository.getDatabase().patients.filter((p) => !p.archived));
    if (appointmentToEdit) {
      setPatientId(appointmentToEdit.patientId);
      setDate(appointmentToEdit.date);
      setTime(appointmentToEdit.startTime || appointmentToEdit.time || '');
      setDuration(appointmentToEdit.durationMinutes || 20);
      setType(appointmentToEdit.type || 'CONSULTATION');
      setStatus(appointmentToEdit.status);
      setReason(appointmentToEdit.reason || '');
      setNotes(appointmentToEdit.notes || '');
    } else {
      setPatientId(initialPatientId || '');
      setDate(initialDate || new Date().toISOString().slice(0, 10));
      setTime('');
      setDuration(20);
      setType('CONSULTATION');
      setStatus('SCHEDULED');
      setReason('');
      setNotes('');
    }
    setError(null);
  }, [appointmentToEdit, initialDate, initialPatientId, isOpen]);

  if (!isOpen) return null;

  const handleCreateNewPatient = async (
    patientData: Omit<Patient, 'id' | 'reference' | 'createdAt' | 'updatedAt'>
  ) => {
    if (!canCreatePatient) {
      throw new Error(t('common.accessDenied', 'Accès non autorisé'));
    }
    const res = await StorageRepository.addPatient(patientData);
    if (!res.success || !res.data) {
      throw new Error(res.error || t('appointments.patientSaveError', "Erreur lors de l'enregistrement du patient."));
    }
    const updatedList = StorageRepository.getDatabase().patients.filter((p) => !p.archived);
    setPatients(updatedList);
    setPatientId(res.data.id);
    setError(null);
    setIsNewPatientModalOpen(false);
  };

  const handleSave = async () => {
    if (!canSaveAppointment) {
      setError(t('common.accessDenied', 'Autorisation insuffisante pour enregistrer ce rendez-vous.'));
      return;
    }
    if (!patientId) {
      setError(t('appointments.patientRequired', 'Veuillez sélectionner un patient'));
      return;
    }
    if (!date) {
      setError(t('appointments.dateRequired', 'Veuillez sélectionner une date'));
      return;
    }

    const patient = patients.find((p) => p.id === patientId);
    if (!patient) {
      setError(t('appointments.patientNotFound', 'Patient introuvable.'));
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      let res;
      const apptData = {
        patientId,
        patientName: `${patient.lastName.toUpperCase()} ${patient.firstName}`,
        patientPhone: patient.phone || '',
        date,
        startTime: time.trim(),
        durationMinutes: duration,
        type,
        status,
        reason: reason.trim() || '',
        notes: notes.trim() || '',
      };

      if (appointmentToEdit) {
        res = await StorageRepository.updateAppointment(appointmentToEdit.id, apptData);
      } else {
        res = await StorageRepository.addAppointment(apptData);
      }

      if (!res.success || !res.data) {
        setError(res.error || t('appointments.saveError', "Erreur lors de l'enregistrement du rendez-vous."));
        return;
      }

      onSaved(res.data);
      onClose();
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Erreur inattendue.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div dir={dir} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden animate-in fade-in duration-150">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {appointmentToEdit ? t('appointments.edit', 'Modifier le rendez-vous') : t('appointments.new', 'Nouveau Rendez-vous')}
              </h2>
              <p className="text-xs text-slate-500">
                {t('appointments.modalSubtitle', 'Planning des consultations du cabinet')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('appointments.patient', 'Patient concerné')} *
              </label>
              {canCreatePatient && (
                <button
                  type="button"
                  onClick={() => setIsNewPatientModalOpen(true)}
                  className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>+ {t('patients.newPatient', 'Nouveau patient')}</span>
                </button>
              )}
            </div>
            <select
              value={patientId}
              onChange={(e) => {
                if (e.target.value === '__NEW_PATIENT__') {
                  if (canCreatePatient) setIsNewPatientModalOpen(true);
                  return;
                }
                setPatientId(e.target.value);
              }}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
            >
              <option value="">-- {t('prescriptions.selectPatient', 'Sélectionner un patient')} --</option>
              {canCreatePatient && (
                <option value="__NEW_PATIENT__" className="font-bold text-blue-600">
                  + {t('appointments.addNewPatientOption', 'Ajouter un nouveau patient...')}
                </option>
              )}
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.lastName.toUpperCase()} {p.firstName} ({calculateAge(p.birthDate)} {t('common.yearsOld', 'ans')}){p.phone ? ` - ${p.phone}` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('common.date', 'Date')} *
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                dir="ltr"
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('appointments.time', 'Heure')}
              </label>
              <input
                type="time"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                dir="ltr"
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('appointments.duration', 'Durée')}
              </label>
              <select
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              >
                <option value={15}>15 {t('appointments.minutesUnit', 'minutes')}</option>
                <option value={20}>20 {t('appointments.minutesUnit', 'minutes')}</option>
                <option value={30}>30 {t('appointments.minutesUnit', 'minutes')}</option>
                <option value={45}>45 {t('appointments.minutesUnit', 'minutes')}</option>
                <option value={60}>60 {t('appointments.minutesUnit', 'minutes')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('appointments.typeLabel', 'Type de rendez-vous')}
              </label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as AppointmentType)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              >
                <option value="CONSULTATION">{t('appointments.typeConsultation', 'Consultation standard')}</option>
                <option value="FOLLOW_UP">{t('appointments.typeFollowUp', 'Contrôle / Suivi')}</option>
                <option value="EMERGENCY">{t('appointments.typeEmergency', 'Urgence')}</option>
                <option value="ROUTINE">{t('appointments.typeRoutine', 'Bilan de routine')}</option>
                <option value="OTHER">{t('appointments.typeOther', 'Autre motif')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('common.status', 'Statut')}
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as AppointmentStatus)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
              >
                <option value="SCHEDULED">{t('appointments.statusOptionScheduled', 'Planifié (Programmé)')}</option>
                <option value="CONFIRMED">{t('appointments.statusOptionConfirmed', 'Confirmé par le patient')}</option>
                <option value="WAITING">{t('appointments.statusOptionWaiting', "En salle d'attente")}</option>
                <option value="IN_CONSULTATION">{t('appointments.statusOptionInConsultation', 'En consultation')}</option>
                <option value="COMPLETED">{t('appointments.statusOptionCompleted', 'Terminé')}</option>
                <option value="CANCELLED">{t('appointments.statusOptionCancelled', 'Annulé')}</option>
                <option value="NO_SHOW">{t('appointments.statusOptionNoShow', 'Absent (Non venu)')}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('appointments.reasonLabel', 'Motif du rendez-vous')}
            </label>
            <input
              type="text"
              placeholder={t('appointments.reasonPlaceholder', "ex: Céphalées persistantes, lecture d'analyses, renouvellement")}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('appointments.internalNotesLabel', 'Notes internes / Consignes pour le secrétariat')}
            </label>
            <textarea
              rows={2}
              placeholder={t('appointments.internalNotesPlaceholder', "ex: Demander d'apporter l'échographie précédente...")}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white resize-none"
            />
          </div>
        </div>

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
            disabled={!canSaveAppointment || isSubmitting}
            onClick={handleSave}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-blue-500/20"
          >
            <CalendarDays className="w-4 h-4" />
            {t('common.save', 'Enregistrer')}
          </button>
        </div>
      </div>

      {canCreatePatient && (
        <PatientModal
          isOpen={isNewPatientModalOpen}
          onClose={() => setIsNewPatientModalOpen(false)}
          onSave={handleCreateNewPatient}
        />
      )}
    </div>
  );
};
