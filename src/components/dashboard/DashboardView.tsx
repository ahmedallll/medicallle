import React, { useState, useEffect } from 'react';
import {
  Users,
  Stethoscope,
  CalendarDays,
  UserCheck,
  CreditCard,
  UserPlus,
  FileSignature,
  FileText,
  Clock,
  ArrowRight,
  TrendingUp,
  ChevronRight,
  AlertCircle,
  Plus,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { playPatientCallSound } from '../../utils/audio';
import {
  formatDZD,
  formatDateTime,
  formatWaitingDuration,
  getAppointmentStatusBadge,
  getWaitingStatusBadge,
  calculateAge,
} from '../../utils/formatters';

interface DashboardViewProps {
  onNavigate: (module: string) => void;
  onQuickAction: (action: 'patient' | 'consultation' | 'appointment' | 'prescription' | 'document' | 'payment', patientId?: string) => void;
  onSelectPatient: (patientId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onNavigate,
  onQuickAction,
  onSelectPatient,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const [clinicSettings, setClinicSettings] = useState(() => StorageRepository.getSettings());

  const canViewPatients = hasPermission('patients.view');
  const canCreatePatient = hasPermission('patients.create');
  const canViewAppointments = hasPermission('appointments.view');
  const canCreateAppointment = hasPermission('appointments.create');
  const canViewWaiting = hasPermission('waiting_queue.view');
  const canCallNext = hasPermission('waiting_queue.call');
  const canViewConsultations = hasPermission('consultations.view');
  const canCreateConsultation = hasPermission('consultations.create');
  const canViewPrescriptions = hasPermission('prescriptions.view');
  const canCreatePrescription = hasPermission('prescriptions.create');
  const canCreateDocument = hasPermission('medical_documents.create');
  const canViewFinancial = hasPermission('reports.view_financial');
  const canViewBilling = hasPermission('billing.view');
  const canCreatePayment = hasPermission('billing.create') || hasPermission('billing.record_payment');

  const hasAnyQuickAction =
    canCreatePatient ||
    canCreateConsultation ||
    canCreateAppointment ||
    canCreatePrescription ||
    canCreateDocument ||
    canCreatePayment;

  useEffect(() => {
    const handleSettingsChange = () => {
      setClinicSettings(StorageRepository.getSettings());
    };
    window.addEventListener('mediflow_settings_changed', handleSettingsChange);
    window.addEventListener('mediflow_data_imported', handleSettingsChange);
    return () => {
      window.removeEventListener('mediflow_settings_changed', handleSettingsChange);
      window.removeEventListener('mediflow_data_imported', handleSettingsChange);
    };
  }, []);

  const db = StorageRepository.getDatabase();

  const todayStr = new Date().toISOString().slice(0, 10);
  const thisMonthStr = todayStr.slice(0, 7);

  // KPIs
  const totalPatients = canViewPatients ? db.patients.filter((p) => !p.archived).length : 0;
  const newPatientsThisMonth = canViewPatients
    ? db.patients.filter((p) => !p.archived && p.createdAt.startsWith(thisMonthStr)).length
    : 0;

  const todayAppointments = canViewAppointments
    ? db.appointments.filter((a) => a.date === todayStr)
    : [];
  const completedConsultationsToday = canViewConsultations
    ? db.consultations.filter((c) => c.date.startsWith(todayStr) && c.status === 'FINALIZED').length
    : 0;

  const waitingQueueActive = canViewWaiting
    ? db.waitingQueue.filter((q) => q.status === 'WAITING' || q.status === 'CALLED')
    : [];

  const todayRevenue = canViewFinancial
    ? db.billingRecords
        .filter((b) => b.date.startsWith(todayStr))
        .reduce((acc, b) => acc + (b.amountPaid || 0), 0)
    : 0;

  // Call next patient handler
  const handleCallNext = async () => {
    if (!canCallNext) return;
    const res = await StorageRepository.callNextPatient();
    if (res.success && res.data) {
      if (clinicSettings.soundAlertsEnabled !== false) {
        const p = db.patients.find((pt) => pt.id === res.data!.patientId);
        const displayName = p
          ? `${p.lastName} ${p.firstName}`.trim()
          : res.data.patientName?.trim() || undefined;
        playPatientCallSound({
          ticketNumber: res.data.ticketNumber,
          patientName: displayName,
          language,
          style: clinicSettings.callChimeStyle || 'hospital_pa',
          announceVoice: clinicSettings.callVoiceAnnouncement ?? true,
          soundEnabled: true,
          callSignature: `${res.data.id}:${res.data.calledAt || ''}`,
        });
      }
      // Refresh by trigger or navigate
      onNavigate('waiting_room');
    }
  };

  return (
    <div dir={dir} className="space-y-6 max-w-7xl mx-auto">
      {/* Top Banner / Welcome Strip */}
      <div className="bg-gradient-to-r from-[#1265F4] via-[#087FCB] to-[#10B981] text-white p-5 rounded-2xl shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">
            {clinicSettings.clinicName || t('app.defaultClinicName', 'Cabinet Médical')}
          </h1>
          <p className="text-xs md:text-sm text-blue-100 mt-1">
            {clinicSettings.doctorName ? (clinicSettings.doctorName.toLowerCase().startsWith('dr') ? clinicSettings.doctorName : `${language === 'ar' ? 'د.' : 'Dr.'} ${clinicSettings.doctorName}`) : t('app.doctorNotConfigured', 'Médecin non configuré')} • {clinicSettings.specialty || t('app.specialtyNotConfigured', 'Spécialité non configurée')} • {new Date().toLocaleDateString(language === 'ar' ? 'ar-DZ' : 'fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}
          </p>
        </div>

        {/* Quick CTA to Call Next or New Consultation / Appointment */}
        <div className="flex items-center gap-2">
          {waitingQueueActive.length > 0 && canCallNext ? (
            <button
              onClick={handleCallNext}
              className="px-4 py-2 bg-amber-400 hover:bg-amber-300 text-slate-900 font-bold rounded-xl text-xs flex items-center gap-2 shadow-sm transition-transform active:scale-95 cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              <span>{t('dash.callNext')} ({waitingQueueActive.length})</span>
            </button>
          ) : canCreateConsultation ? (
            <button
              type="button"
              onClick={() => onQuickAction('consultation')}
              className="px-4 py-2 bg-white text-[#1265F4] hover:bg-blue-50 font-bold rounded-xl text-xs flex items-center gap-2 shadow-sm transition-transform active:scale-95 cursor-pointer"
            >
              <Stethoscope className="w-4 h-4 text-[#1265F4]" />
              <span>{t('topbar.newConsultation')}</span>
            </button>
          ) : canCreateAppointment ? (
            <button
              type="button"
              onClick={() => onQuickAction('appointment')}
              className="px-4 py-2 bg-white text-[#1265F4] hover:bg-blue-50 font-bold rounded-xl text-xs flex items-center gap-2 shadow-sm transition-transform active:scale-95 cursor-pointer"
            >
              <CalendarDays className="w-4 h-4 text-[#1265F4]" />
              <span>{t('topbar.newAppointment')}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Key Performance Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {/* Metric 1: Total Patients */}
        {canViewPatients && (
          <div
            onClick={() => onNavigate('patients')}
            className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-[#1265F4] dark:hover:border-[#1265F4] transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                {t('dash.totalPatients')}
              </span>
              <div className="w-7 h-7 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-[#1265F4] dark:text-blue-400 flex items-center justify-center">
                <Users className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-2">
              {totalPatients}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1">
              <span className="text-[#10B981] dark:text-[#10B981] font-bold font-mono">+{newPatientsThisMonth}</span>
              <span>{t('dash.thisMonth', 'ce mois')}</span>
            </div>
          </div>
        )}

        {/* Metric 2: Today's Appointments */}
        {canViewAppointments && (
          <div
            onClick={() => onNavigate('appointments')}
            className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-[#087FCB] dark:hover:border-[#087FCB] transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                {t('dash.todayAppointments')}
              </span>
              <div className="w-7 h-7 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-[#087FCB] dark:text-sky-400 flex items-center justify-center">
                <CalendarDays className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-2">
              {todayAppointments.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {todayAppointments.filter((a) => a.status === 'CONFIRMED' || a.status === 'ARRIVED').length} {t('dash.confirmed', 'confirmés')}
            </div>
          </div>
        )}

        {/* Metric 3: Waiting Queue */}
        {canViewWaiting && (
          <div
            onClick={() => onNavigate('waiting_room')}
            className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-[#08B89B] dark:hover:border-[#08B89B] transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                {t('dash.waitingPatients')}
              </span>
              <div className="w-7 h-7 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-[#08B89B] dark:text-teal-400 flex items-center justify-center">
                <UserCheck className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-2xl font-black font-mono text-[#08B89B] dark:text-teal-400 mt-2">
              {waitingQueueActive.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {t('dash.inWaitingRoom', "En salle d'attente")}
            </div>
          </div>
        )}

        {/* Metric 4: Completed Consultations */}
        {canViewConsultations && (
          <div
            onClick={() => onNavigate('consultations')}
            className="bg-white dark:bg-slate-900 p-3.5 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs hover:border-[#10B981] dark:hover:border-[#10B981] transition-all cursor-pointer group"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                {t('dash.completedConsultations')}
              </span>
              <div className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-[#10B981] dark:text-emerald-400 flex items-center justify-center">
                <Stethoscope className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-2">
              {completedConsultationsToday}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {t('dash.today', "Aujourd'hui")}
            </div>
          </div>
        )}

        {/* Metric 5: Today's Revenue (Protected by reports.view_financial) */}
        {canViewFinancial && (
          <div
            onClick={() => canViewBilling && onNavigate('billing')}
            className="col-span-2 md:col-span-2 lg:col-span-2 bg-gradient-to-br from-[#1265F4] via-[#087FCB] to-[#10B981] text-white p-3.5 rounded-xl shadow-xs hover:shadow-md transition-shadow cursor-pointer"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-blue-100 uppercase tracking-wider">
                {t('dash.todayRevenue')}
              </span>
              <div className="w-7 h-7 rounded-lg bg-white/20 text-white flex items-center justify-center">
                <CreditCard className="w-3.5 h-3.5" />
              </div>
            </div>
            <div dir="ltr" className="text-2xl font-black font-mono text-white mt-2 tracking-tight text-start">
              {formatDZD(todayRevenue)}
            </div>
            <div className="text-[11px] text-blue-100 mt-1 flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-emerald-200" />
              <span>{t('dash.dailyRevenueRecorded', 'Recettes journalières enregistrées')}</span>
            </div>
          </div>
        )}
      </div>

      {/* Quick Action Ribbon */}
      {hasAnyQuickAction && (
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-2">
            <Plus className="w-3.5 h-3.5 text-[#1265F4] dark:text-[#08B89B]" />
            <span>{t('dash.quickActions')}</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {canCreatePatient && (
              <button
                type="button"
                data-quick-action="patient"
                aria-label={t('topbar.newPatient')}
                onClick={() => onQuickAction('patient')}
                className="p-3 bg-slate-50 dark:bg-slate-800 hover:bg-blue-50 dark:hover:bg-blue-950/60 border border-slate-200/80 dark:border-slate-700 hover:border-[#1265F4] focus:outline-none focus:ring-2 focus:ring-[#1265F4] focus:ring-offset-2 rounded-xl flex flex-col items-center justify-center text-center gap-2 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-blue-100/80 dark:bg-blue-900/60 text-[#1265F4] dark:text-blue-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <UserPlus className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-[#1265F4] dark:group-hover:text-blue-400">
                  {t('topbar.newPatient')}
                </span>
              </button>
            )}

            {canCreateConsultation && (
              <button
                type="button"
                data-quick-action="consultation"
                aria-label={t('topbar.newConsultation')}
                onClick={() => onQuickAction('consultation')}
                className="p-3 bg-slate-50 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 border border-slate-200/80 dark:border-slate-700 hover:border-[#08B89B] focus:outline-none focus:ring-2 focus:ring-[#08B89B] focus:ring-offset-2 rounded-xl flex flex-col items-center justify-center text-center gap-2 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-teal-100/80 dark:bg-teal-900/60 text-[#08B89B] dark:text-teal-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <Stethoscope className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-[#08B89B] dark:group-hover:text-teal-400">
                  {t('topbar.newConsultation')}
                </span>
              </button>
            )}

            {canCreateAppointment && (
              <button
                type="button"
                data-quick-action="appointment"
                aria-label={t('topbar.newAppointment')}
                onClick={() => onQuickAction('appointment')}
                className="p-3 bg-slate-50 dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/60 border border-slate-200/80 dark:border-slate-700 hover:border-[#087FCB] focus:outline-none focus:ring-2 focus:ring-[#087FCB] focus:ring-offset-2 rounded-xl flex flex-col items-center justify-center text-center gap-2 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-sky-100/80 dark:bg-sky-900/60 text-[#087FCB] dark:text-sky-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <CalendarDays className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-[#087FCB] dark:group-hover:text-sky-400">
                  {t('topbar.newAppointment')}
                </span>
              </button>
            )}

            {canCreatePrescription && (
              <button
                type="button"
                data-quick-action="prescription"
                aria-label={t('topbar.newPrescription')}
                onClick={() => onQuickAction('prescription')}
                className="p-3 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-200/80 dark:border-slate-700 hover:border-[#10B981] focus:outline-none focus:ring-2 focus:ring-[#10B981] focus:ring-offset-2 rounded-xl flex flex-col items-center justify-center text-center gap-2 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/60 text-[#10B981] dark:text-emerald-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <FileSignature className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-[#10B981] dark:group-hover:text-emerald-400">
                  {t('topbar.newPrescription')}
                </span>
              </button>
            )}

            {canCreateDocument && (
              <button
                type="button"
                data-quick-action="document"
                aria-label={t('topbar.newDocument')}
                onClick={() => onQuickAction('document')}
                className="p-3 bg-slate-50 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/60 border border-slate-200/80 dark:border-slate-700 hover:border-[#08B89B] focus:outline-none focus:ring-2 focus:ring-[#08B89B] focus:ring-offset-2 rounded-xl flex flex-col items-center justify-center text-center gap-2 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-teal-100/80 dark:bg-teal-900/60 text-[#08B89B] dark:text-teal-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <FileText className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-[#08B89B] dark:group-hover:text-teal-400">
                  {t('topbar.newDocument')}
                </span>
              </button>
            )}

            {canCreatePayment && (
              <button
                type="button"
                data-quick-action="payment"
                aria-label={t('topbar.newPayment')}
                onClick={() => onQuickAction('payment')}
                className="p-3 bg-slate-50 dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/60 border border-slate-200/80 dark:border-slate-700 hover:border-[#10B981] focus:outline-none focus:ring-2 focus:ring-[#10B981] focus:ring-offset-2 rounded-xl flex flex-col items-center justify-center text-center gap-2 transition-all cursor-pointer group"
              >
                <div className="w-9 h-9 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/60 text-[#10B981] dark:text-emerald-400 flex items-center justify-center group-hover:scale-110 transition-transform">
                  <CreditCard className="w-5 h-5" />
                </div>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-200 group-hover:text-[#10B981] dark:group-hover:text-emerald-400">
                  {t('topbar.newPayment')}
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Two-Column Workflow Section */}
      {(canViewAppointments || canViewWaiting) && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Column: Rendez-vous du jour */}
        {canViewAppointments && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                {t('dash.todayAppointmentsTitle')} ({todayAppointments.length})
              </h2>
            </div>
            <button
              onClick={() => onNavigate('appointments')}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
            >
              <span>{t('dash.viewCalendar')}</span>
              <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs flex-1">
            {todayAppointments.length === 0 ? (
              <div className="p-12 text-center text-slate-400 dark:text-slate-500">
                <CalendarDays className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                <p>{t('dash.noAppointmentsToday')}</p>
                {canCreateAppointment && (
                  <button
                    onClick={() => onQuickAction('appointment')}
                    className="mt-3 px-3 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-100 rounded-lg font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> {t('dash.takeAppointment', 'Prendre un rendez-vous')}
                  </button>
                )}
              </div>
            ) : (
              todayAppointments.map((appt) => {
                const badge = getAppointmentStatusBadge(appt.status, language);
                return (
                  <div
                    key={appt.id}
                    className="p-3.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div dir="ltr" className="w-12 text-center py-1 rounded bg-slate-100 dark:bg-slate-800 font-mono font-bold text-xs text-blue-700 dark:text-blue-300 shrink-0">
                        {appt.startTime}
                      </div>
                      <div className="min-w-0">
                        <button
                          onClick={() => canViewPatients && onSelectPatient(appt.patientId)}
                          className="font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 truncate text-start cursor-pointer block"
                        >
                          {appt.patientName}
                        </button>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {appt.reason}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.className}`}>
                        {badge.label}
                      </span>
                      {appt.status !== 'COMPLETED' && canCreateConsultation && (
                        <button
                          type="button"
                          onClick={() => onQuickAction('consultation', appt.patientId)}
                          title={t('dash.consult', 'Consulter')}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 shadow-xs transition-transform active:scale-95 cursor-pointer"
                        >
                          <Stethoscope className="w-3 h-3" />
                          <span className="hidden sm:inline">{t('dash.consult', 'Consulter')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
        )}

        {/* Right Column: File d'attente en direct */}
        {canViewWaiting && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-amber-500" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                {t('dash.waitingRoomTitle')} ({waitingQueueActive.length})
              </h2>
            </div>
            <button
              onClick={() => onNavigate('waiting_room')}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
            >
              <span>{t('dash.manageQueue', 'Gérer la file')}</span>
              <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs flex-1">
            {waitingQueueActive.length === 0 ? (
              <div className="p-12 text-center text-slate-400 dark:text-slate-500">
                <UserCheck className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-2" />
                <p>{t('dash.noWaitingPatients')}</p>
                <button
                  onClick={() => onNavigate('waiting_room')}
                  className="mt-3 px-3 py-1.5 bg-amber-50 text-amber-700 hover:bg-amber-100 rounded-lg font-bold text-xs inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> {t('dash.registerArrival', 'Enregistrer une arrivée')}
                </button>
              </div>
            ) : (
              waitingQueueActive.map((entry) => {
                const badge = getWaitingStatusBadge(entry.status, language);
                return (
                  <div
                    key={entry.id}
                    className="p-3.5 flex items-center justify-between hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div dir="ltr" className="w-9 h-9 rounded-xl bg-amber-500 text-white font-mono font-black text-sm flex items-center justify-center shrink-0 shadow-xs">
                        #{entry.ticketNumber}
                      </div>
                      <div className="min-w-0">
                        <button
                          onClick={() => onSelectPatient(entry.patientId)}
                          className="font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 truncate text-start cursor-pointer block"
                        >
                          {entry.patientName}
                        </button>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3 text-slate-400" />
                            <span>{formatWaitingDuration(entry.arrivalTime, language)}</span>
                          </span>
                          {entry.isWalkIn ? (
                            <span className="text-[10px] text-slate-400 font-medium">{t('waiting.walkIn', 'Sans RDV')}</span>
                          ) : (
                            <span className="text-[10px] text-blue-600 dark:text-blue-400 font-medium">{t('waiting.withAppt', 'Avec RDV')}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.className}`}>
                        {badge.label}
                      </span>
                      {canCreateConsultation && (
                        <button
                          type="button"
                          onClick={() => onQuickAction('consultation', entry.patientId)}
                          className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-[11px] flex items-center gap-1 cursor-pointer shadow-xs"
                        >
                          <Stethoscope className="w-3 h-3" />
                          <span>{t('dash.callIn', 'Faire entrer')}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
        )}
      </div>
      )}

      {/* Bottom Row: Recent Clinical Activity (Doctor/Admin only) */}
      {(canViewConsultations || canViewPrescriptions) && (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200 flex items-center gap-2">
              <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <span>{t('dash.recentActivity')}</span>
            </h2>
            {canViewPatients && (
              <button
                onClick={() => onNavigate('patients')}
                className="text-xs text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
              >
                <span>{t('dash.viewPatients')}</span>
                <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
              </button>
            )}
          </div>

          <div className="p-4">
            {(!canViewConsultations || db.consultations.length === 0) &&
            (!canViewPrescriptions || db.prescriptions.length === 0) ? (
              <div className="p-8 text-center text-slate-400 dark:text-slate-500">
                {t('dash.noRecentActivity')}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                {canViewConsultations &&
                  db.consultations.slice(0, 3).map((c) => (
                    <div
                      key={c.id}
                      onClick={() => canViewPatients && onSelectPatient(c.patientId)}
                      className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-[10px] mb-1">
                        <span dir="ltr" className="font-mono font-bold text-blue-600 dark:text-blue-400">{c.reference}</span>
                        <span dir="ltr">{formatDateTime(c.date)}</span>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {c.patientName}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                        {c.diagnosis || c.reason}
                      </p>
                    </div>
                  ))}

                {canViewPrescriptions &&
                  db.prescriptions.slice(0, 3).map((rx) => (
                    <div
                      key={rx.id}
                      onClick={() => onNavigate('prescriptions')}
                      className="p-3 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-[10px] mb-1">
                        <span dir="ltr" className="font-mono font-bold text-purple-600 dark:text-purple-400">{rx.reference}</span>
                        <span dir="ltr">{rx.date}</span>
                      </div>
                      <div className="font-bold text-slate-900 dark:text-white truncate">
                        {rx.patientName}
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                        {rx.items.length} {t('dash.medsPrescribed', 'médicament(s) prescrit(s)')}
                      </p>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
