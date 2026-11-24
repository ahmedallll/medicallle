import React from 'react';
import {
  BarChart3,
  TrendingUp,
  Users,
  Stethoscope,
  CreditCard,
  CalendarCheck,
  PieChart,
  Activity,
  ShieldAlert,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDZD } from '../../utils/formatters';

export const StatisticsView: React.FC = () => {
  const { t, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const db = StorageRepository.getDatabase();

  const canViewBasic = hasPermission('reports.view_basic');
  const canViewMedical = hasPermission('reports.view_medical');
  const canViewFinancial = hasPermission('reports.view_financial');
  const canViewAnyReport = canViewBasic || canViewMedical || canViewFinancial;

  const patients = db.patients.filter((p) => !p.archived);
  const consultations = db.consultations;
  const billing = db.billingRecords;
  const appointments = db.appointments;

  // Demographics
  const maleCount = patients.filter((p) => p.gender === 'M').length;
  const femaleCount = patients.filter((p) => p.gender === 'F').length;

  // Revenue totals
  const totalRevenue = billing.reduce((sum, b) => sum + b.amountPaid, 0);

  // Revenue by method
  const revenueByMethod: Record<string, number> = {};
  billing.forEach((b) => {
    revenueByMethod[b.paymentMethod] = (revenueByMethod[b.paymentMethod] || 0) + b.amountPaid;
  });

  // Common diagnoses
  const diagnosisCounts: Record<string, number> = {};
  consultations.forEach((c) => {
    if (c.diagnosis) {
      const d = c.diagnosis.trim();
      diagnosisCounts[d] = (diagnosisCounts[d] || 0) + 1;
    }
  });

  const topDiagnoses = Object.entries(diagnosisCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  // Appointment attendance
  const totalAppts = appointments.length;
  const completedAppts = appointments.filter((a) => a.status === 'COMPLETED').length;
  const cancelledAppts = appointments.filter((a) => a.status === 'CANCELLED' || a.status === 'NO_SHOW').length;
  const attendanceRate = totalAppts > 0 ? Math.round((completedAppts / totalAppts) * 100) : 100;

  const getPaymentMethodDisplay = (method: string) => {
    const norm = (method || '').toUpperCase();
    if (norm.includes('ESP') || norm.includes('CASH')) return t('bill.methodCash', 'Espèces');
    if (norm.includes('CIB')) return t('bill.methodCIB', 'Carte CIB');
    if (norm.includes('EDAHABIA') || norm.includes('DAHABIA')) return t('bill.methodEdahabia', 'Carte EDAHABIA');
    if (norm.includes('BARIDIMOB')) return t('bill.methodBaridiMob', 'BaridiMob');
    if (norm.includes('VIREMENT') || norm.includes('TRANSFER')) return t('bill.methodTransfer', 'Virement bancaire');
    return method || t('bill.methodOther', 'Autre');
  };

  if (!canViewAnyReport) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('statistics.accessDeniedDesc', 'Votre rôle ne dispose pas des permissions requises pour consulter les statistiques du cabinet.')}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {/* Top Header */}
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <BarChart3 className="w-6 h-6 text-blue-600" />
          {t('statistics.title', 'Statistiques & Bilan d\'Activité')}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('statistics.subtitle', 'Indicateurs de santé du cabinet, flux de patientèle et analyse financière')}
        </p>
      </div>

      {/* Top Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {(canViewBasic || canViewMedical) && (
          <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-2xs font-bold uppercase tracking-wider">{t('statistics.totalPatients', 'Patientèle Totale')}</span>
              <Users className="w-4 h-4 text-blue-600" />
            </div>
            <p dir="ltr" className="text-2xl font-black text-slate-900 dark:text-white inline-block">{patients.length}</p>
            <span className="block text-2xs text-slate-400">{t('statistics.activeFiles', 'Dossiers actifs')}</span>
          </div>
        )}

        {canViewMedical && (
          <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-2xs font-bold uppercase tracking-wider">{t('statistics.consultationsCount', 'Consultations')}</span>
              <Stethoscope className="w-4 h-4 text-emerald-600" />
            </div>
            <p dir="ltr" className="text-2xl font-black text-slate-900 dark:text-white inline-block">{consultations.length}</p>
            <span className="block text-2xs text-slate-400">{t('statistics.clinicalActsLogged', 'Actes cliniques consignés')}</span>
          </div>
        )}

        {(canViewBasic || canViewMedical) && (
          <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-2xs font-bold uppercase tracking-wider">{t('statistics.apptAttendanceRate', 'Taux de Présence RDV')}</span>
              <CalendarCheck className="w-4 h-4 text-purple-600" />
            </div>
            <p dir="ltr" className="text-2xl font-black text-slate-900 dark:text-white inline-block">{attendanceRate}%</p>
            <span className="block text-2xs text-slate-400">{completedAppts} {t('dash.confirmed', 'honorés')} / {cancelledAppts} {t('appt.statusCancelled', 'annulés')}</span>
          </div>
        )}

        {canViewFinancial && (
          <div className="p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
            <div className="flex items-center justify-between text-slate-500 mb-2">
              <span className="text-2xs font-bold uppercase tracking-wider">{t('statistics.globalRevenue', 'Recette Globale')}</span>
              <CreditCard className="w-4 h-4 text-amber-600" />
            </div>
            <p dir="ltr" className="text-xl font-black font-mono text-emerald-600 inline-block">{formatDZD(totalRevenue)}</p>
            <span className="block text-2xs text-slate-400">{t('statistics.totalReceipts', 'Total des encaissements')}</span>
          </div>
        )}
      </div>

      {/* Grid of Analytical Panels */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {(canViewBasic || canViewMedical) && (
          <div className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                {t('statistics.genderBreakdown', 'Répartition par Sexe')}
              </h2>
              <PieChart className="w-4 h-4 text-slate-400" />
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <div className="flex justify-between mb-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{t('patients.genderFPlural', 'Femmes')} ({femaleCount})</span>
                  <span className="font-mono text-slate-500">
                    {patients.length > 0 ? Math.round((femaleCount / patients.length) * 100) : 0}%
                  </span>
                </div>
                <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-pink-500 h-full rounded-full transition-all duration-500"
                    style={{ width: `${patients.length > 0 ? (femaleCount / patients.length) * 100 : 0}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{t('patients.genderMPlural', 'Hommes')} ({maleCount})</span>
                  <span className="font-mono text-slate-500">
                    {patients.length > 0 ? Math.round((maleCount / patients.length) * 100) : 0}%
                  </span>
                </div>
                <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden">
                  <div
                    className="bg-blue-500 h-full rounded-full transition-all duration-500"
                    style={{ width: `${patients.length > 0 ? (maleCount / patients.length) * 100 : 0}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {canViewMedical && (
          <div className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                {t('stats.topDiagnoses', 'Pathologies les plus fréquentes')}
              </h2>
              <Activity className="w-4 h-4 text-slate-400" />
            </div>

            <div className="space-y-2.5 text-xs">
              {topDiagnoses.length === 0 ? (
                <p className="text-slate-400 italic text-center py-4">{t('statistics.noDataYet', 'Pas encore assez de données de consultation.')}</p>
              ) : (
                topDiagnoses.map(([diag, count], idx) => (
                  <div key={idx} className="flex items-center justify-between p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{diag}</span>
                    <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-bold font-mono text-2xs">
                      {count} {t('statistics.casesCount', 'cas')}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {canViewFinancial && (
          <div className="p-5 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs space-y-4 md:col-span-2">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">
                {t('statistics.paymentChannelBreakdown', 'Répartition des Règlements par Canal de Paiement')}
              </h2>
              <CreditCard className="w-4 h-4 text-slate-400" />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {Object.entries(revenueByMethod).map(([method, amount]) => (
                <div key={method} className="p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-700/60">
                  <span className="text-2xs font-semibold text-slate-500 uppercase">{getPaymentMethodDisplay(method)}</span>
                  <p dir="ltr" className="text-base font-bold font-mono text-slate-900 dark:text-white mt-1">
                    {formatDZD(amount)}
                  </p>
                  <span className="text-3xs text-slate-400">
                    {totalRevenue > 0 ? Math.round((amount / totalRevenue) * 100) : 0} {t('statistics.pctOfTotal', '% du total')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
