import React, { useState } from 'react';
import {
  CalendarDays,
  Plus,
  ChevronLeft,
  ChevronRight,
  Clock,
  UserCheck,
  Stethoscope,
  CheckCircle,
  XCircle,
  Edit2,
  Trash2,
  Filter,
  Archive,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { Appointment, AppointmentStatus } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import {
  formatDate,
  calculateAge,
  getAppointmentStatusBadge,
} from '../../utils/formatters';
import { AppointmentModal } from './AppointmentModal';
import { ConsultationModal } from '../consultations/ConsultationModal';

interface AppointmentsViewProps {
  onOpenConsultationForPatient?: (patientId: string) => void;
}

export const AppointmentsView: React.FC<AppointmentsViewProps> = ({
  onOpenConsultationForPatient,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const canCreateAppt = hasPermission('appointments.create');
  const canEditAppt = hasPermission('appointments.edit');
  const canDeleteAppt = hasPermission('appointments.delete');
  const canManageWaiting = hasPermission('waiting_room.manage');
  const canStartConsult = hasPermission('consultations.create');
  const db = StorageRepository.getDatabase();
  const patients = db.patients;

  const [currentDate, setCurrentDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [viewMode, setViewMode] = useState<'day' | 'week' | 'all'>('day');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedAppt, setSelectedAppt] = useState<Appointment | null>(null);
  const [apptToArchive, setApptToArchive] = useState<Appointment | null>(null);

  // In-line consultation modal state
  const [consultModalOpen, setConsultModalOpen] = useState(false);
  const [consultPatientId, setConsultPatientId] = useState<string>('');

  const [appointments, setAppointments] = useState<Appointment[]>(() =>
    StorageRepository.getAppointments()
  );

  const refreshList = () => {
    setAppointments(StorageRepository.getAppointments());
  };

  const handlePrevDay = () => {
    const d = new Date(currentDate);
    d.setDate(d.getDate() - 1);
    setCurrentDate(d.toISOString().slice(0, 10));
  };

  const handleNextDay = () => {
    const d = new Date(currentDate);
    d.setDate(d.getDate() + 1);
    setCurrentDate(d.toISOString().slice(0, 10));
  };

  const handleToday = () => {
    setCurrentDate(new Date().toISOString().slice(0, 10));
  };

  // Mark patient arrived: updates status to WAITING and adds to waiting queue!
  const handleMarkArrived = async (appt: Appointment) => {
    if (!canEditAppt && !canManageWaiting) return;
    await StorageRepository.saveAppointment({
      ...appt,
      status: 'WAITING',
    });

    // Check if not already in waiting queue
    const queue = StorageRepository.getWaitingQueue();
    const alreadyInQueue = queue.some(
      (q) => q.patientId === appt.patientId && (q.status === 'WAITING' || q.status === 'CALLED')
    );

    if (!alreadyInQueue) {
      await StorageRepository.addToWaitingQueue({
        patientId: appt.patientId,
        patientName: appt.patientName,
        appointmentId: appt.id,
        isWalkIn: false,
        priority: 'NORMAL',
        notes: appt.reason || t('appointments.defaultReason', 'Rendez-vous planifié'),
      });
    }

    refreshList();
  };

  const handleStartConsultation = async (appt: Appointment) => {
    if (!canStartConsult) return;
    await StorageRepository.saveAppointment({
      ...appt,
      status: 'IN_CONSULTATION',
    });
    refreshList();
    if (onOpenConsultationForPatient) {
      onOpenConsultationForPatient(appt.patientId);
    } else {
      setConsultPatientId(appt.patientId);
      setConsultModalOpen(true);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canDeleteAppt) return;
    if (window.confirm(t('appointments.confirmDelete'))) {
      await StorageRepository.deleteAppointment(id);
      refreshList();
    }
  };

  const filteredAppointments = appointments
    .filter((a) => {
      if (viewMode === 'day') {
        return a.date === currentDate;
      }
      return true;
    })
    .filter((a) => {
      if (statusFilter === 'ALL') return true;
      return a.status === statusFilter;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return (a.startTime || a.time || '').localeCompare(b.startTime || b.time || '');
    });

  const todayCount = appointments.filter((a) => a.date === currentDate).length;
  const completedCount = appointments.filter((a) => a.date === currentDate && a.status === 'COMPLETED').length;
  const waitingCount = appointments.filter((a) => a.date === currentDate && a.status === 'WAITING').length;

  return (
    <div dir={dir} className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <CalendarDays className="w-6 h-6 text-blue-600" />
            {t('appointments.title', t('appt.title', 'Planning & Rendez-vous'))}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('appointments.subtitle', t('appt.subtitle', 'Gestion des créneaux, prise de rendez-vous et flux d\'arrivée'))}
          </p>
        </div>

        {canCreateAppt && (
          <button
            type="button"
            onClick={() => {
              setSelectedAppt(null);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('topbar.newAppointment', 'Nouveau RDV')}
          </button>
        )}
      </div>

      {/* Date Navigation & Filters */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrevDay}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
          </button>
          <input
            type="date"
            value={currentDate}
            onChange={(e) => setCurrentDate(e.target.value)}
            dir="ltr"
            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white"
          />
          <button
            type="button"
            onClick={handleNextDay}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4 rtl:rotate-180" />
          </button>

          <button
            type="button"
            onClick={handleToday}
            className="px-3 py-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-lg transition-colors cursor-pointer"
          >
            {t('appt.today', "Aujourd'hui")}
          </button>

          <span dir="ltr" className="text-xs text-slate-500 font-medium ms-2">
            ({formatDate(currentDate, language)})
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('day')}
              className={`px-3 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                viewMode === 'day'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t('appt.viewDay', 'Jour')} ({todayCount})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`px-3 py-1 rounded-md font-semibold transition-colors cursor-pointer ${
                viewMode === 'all'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t('common.all', 'Tous')} ({appointments.length})
            </button>
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">{t('appointments.allStatuses', 'Tous les statuts')}</option>
            <option value="SCHEDULED">{t('appt.statusScheduled', 'Planifiés')}</option>
            <option value="CONFIRMED">{t('appt.statusConfirmed', 'Confirmés')}</option>
            <option value="WAITING">{t('wait.statusWaiting', 'En attente')}</option>
            <option value="COMPLETED">{t('appt.statusCompleted', 'Terminés')}</option>
            <option value="CANCELLED">{t('appt.statusCancelled', 'Annulés')}</option>
          </select>
        </div>
      </div>

      {/* Stats summary strip */}
      {viewMode === 'day' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-2xs text-slate-500 uppercase font-semibold">{t('appointments.totalToday', t('appt.totalToday', 'Total RDV ce jour'))}</span>
            <p className="text-lg font-bold text-slate-900 dark:text-white">{todayCount}</p>
          </div>
          <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-2xs text-amber-600 uppercase font-semibold">{t('appointments.inWaiting', t('appt.waitingInClinic', 'En attente au cabinet'))}</span>
            <p className="text-lg font-bold text-amber-600">{waitingCount}</p>
          </div>
          <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-2xs text-emerald-600 uppercase font-semibold">{t('appointments.completed', t('appt.completedConsultations', 'Consultations achevées'))}</span>
            <p className="text-lg font-bold text-emerald-600">{completedCount}</p>
          </div>
          <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <span className="text-2xs text-blue-600 uppercase font-semibold">{t('appointments.remainingToReceive', t('appt.remainingToReceive', 'Restants à recevoir'))}</span>
            <p className="text-lg font-bold text-blue-600">
              {Math.max(0, todayCount - completedCount)}
            </p>
          </div>
        </div>
      )}

      {/* Appointments List */}
      <div className="space-y-3">
        {filteredAppointments.length === 0 ? (
          <div className="p-12 text-center bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-400 text-xs">
            {t('appt.noAppointmentsForDate', 'Aucun rendez-vous trouvé pour cette sélection.')}
          </div>
        ) : (
          filteredAppointments.map((appt) => {
            const patient = patients.find((p) => p.id === appt.patientId);
            const statusBadge = getAppointmentStatusBadge(appt.status, language);

            return (
              <div
                key={appt.id}
                className={`p-4 bg-white dark:bg-slate-900 rounded-xl border shadow-xs transition-all flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  appt.status === 'WAITING'
                    ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50/20'
                    : appt.status === 'IN_CONSULTATION'
                    ? 'border-blue-400 dark:border-blue-700 bg-blue-50/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* Time and Patient Info */}
                <div className="flex items-start gap-4">
                  <div className="flex flex-col items-center justify-center w-16 h-16 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white shrink-0">
                    <Clock className="w-4 h-4 text-blue-600 mb-0.5" />
                    <span dir="ltr" className="font-bold text-sm tracking-tight">{appt.startTime || appt.time || '--:--'}</span>
                    <span dir="ltr" className="text-3xs text-slate-500 font-mono">{appt.durationMinutes} {language === 'ar' ? 'د' : 'min'}</span>
                  </div>

                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-slate-900 dark:text-white">
                        {patient ? `${patient.lastName.toUpperCase()} ${patient.firstName}` : t('common.unknown', 'Patient non trouvé')}
                      </span>
                      {patient && (
                        <span className="text-xs text-slate-500">
                          ({calculateAge(patient.birthDate)} {t('common.yearsOld', 'ans')}){patient.phone ? <> • <span dir="ltr">{patient.phone}</span></> : null}
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-md text-2xs font-semibold ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-slate-300 mt-1">
                      <span className="font-semibold text-slate-500">{t('appt.reason', 'Motif')}: </span>
                      {appt.reason || t('appointments.routineReason', 'Consultation de routine')}
                    </p>

                    {appt.notes && (
                      <p className="text-2xs text-slate-500 dark:text-slate-400 italic mt-0.5">
                        {t('common.notes', 'Remarques')}: {appt.notes}
                      </p>
                    )}

                    <div className="text-3xs font-mono text-slate-400 mt-1 flex items-center gap-3">
                      <span>{t('appointments.refPrefix', 'Réf')}: <span dir="ltr">{appt.reference}</span></span>
                      <span>{t('common.date', 'Date')}: <span dir="ltr">{formatDate(appt.date, language)}</span></span>
                    </div>
                  </div>
                </div>

                {/* Direct Action Buttons */}
                <div className="flex items-center gap-2 self-end md:self-center flex-wrap">
                  {(canEditAppt || canManageWaiting) && appt.status !== 'WAITING' && appt.status !== 'IN_CONSULTATION' && appt.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      onClick={() => handleMarkArrived(appt)}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      {t('appt.markArrived', 'Arrivé au cabinet')}
                    </button>
                  )}

                  {canStartConsult && appt.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      onClick={() => handleStartConsultation(appt)}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs"
                    >
                      <Stethoscope className="w-3.5 h-3.5" />
                      {t('dash.consult', 'Consulter')}
                    </button>
                  )}

                  {canEditAppt && (
                    <button
                      type="button"
                      title={t('common.edit', 'Modifier')}
                      onClick={() => {
                        setSelectedAppt(appt);
                        setIsModalOpen(true);
                      }}
                      className="p-1.5 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                    >
                      <Edit2 className="w-4 h-4" />
                    </button>
                  )}

                  {canDeleteAppt && (
                    <>
                      <button
                        type="button"
                        title={t('appointments.archiveTitle', 'Archiver ce rendez-vous')}
                        onClick={() => setApptToArchive(appt)}
                        className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors"
                      >
                        <Archive className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        title={t('common.delete', 'Supprimer')}
                        onClick={() => handleDelete(appt.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Appointment Modal */}
      <AppointmentModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedAppt(null);
        }}
        initialDate={currentDate}
        appointmentToEdit={selectedAppt}
        onSaved={refreshList}
      />

      {/* Consultation Modal if triggered directly */}
      <ConsultationModal
        isOpen={consultModalOpen}
        onClose={() => {
          setConsultModalOpen(false);
          setConsultPatientId('');
          refreshList();
        }}
        preselectedPatientId={consultPatientId}
        onSave={async (data) => {
          StorageRepository.addConsultation(data);
          refreshList();
        }}
      />

      {apptToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(apptToArchive)}
          onClose={() => setApptToArchive(null)}
          module="appointments"
          itemName={`${t('appointments.archivePrefix', 'RDV')} ${apptToArchive.patientName}`}
          itemReference={apptToArchive.reference}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord('appointments', apptToArchive.id, reason);
            if (res.success) {
              refreshList();
            }
          }}
        />
      )}
    </div>
  );
};
