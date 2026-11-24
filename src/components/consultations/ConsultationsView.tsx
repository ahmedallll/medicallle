import React, { useState } from 'react';
import {
  Stethoscope,
  Search,
  Plus,
  Calendar,
  CheckCircle2,
  Clock,
  ChevronRight,
  FileSignature,
  FileText,
  User,
  Archive,
  ShieldAlert,
} from 'lucide-react';
import { Consultation } from '../../types';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime, formatDZD } from '../../utils/formatters';

interface ConsultationsViewProps {
  onOpenNewConsultation: (patientId?: string) => void;
  onSelectPatient: (patientId: string) => void;
  onNewPrescriptionForConsultation: (consultation: Consultation) => void;
}

export const ConsultationsView: React.FC<ConsultationsViewProps> = ({
  onOpenNewConsultation,
  onSelectPatient,
  onNewPrescriptionForConsultation,
}) => {
  const { t, dir } = useTranslation();
  const { hasPermission, currentUser } = useAuth();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'FINALIZED' | 'DRAFT'>('ALL');
  const [consultationToArchive, setConsultationToArchive] = useState<Consultation | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const canView = hasPermission('consultations.view');
  const canCreate = hasPermission('consultations.create');
  const canArchive = hasPermission('consultations.archive');
  const canViewPatients = hasPermission('patients.view');
  const canCreatePrescription = hasPermission('prescriptions.create');

  const db = StorageRepository.getDatabase();
  const consultations = db.consultations.filter((c) => !c.archived);

  if (!canView) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('consultations.accessDeniedDesc', 'Votre rôle ne dispose pas de la permission requise pour consulter les dossiers de consultation.')}
        </p>
      </div>
    );
  }

  const filtered = consultations.filter((c) => {
    const term = search.toLowerCase().trim();
    const matchSearch =
      !term ||
      c.patientName.toLowerCase().includes(term) ||
      c.reference.toLowerCase().includes(term) ||
      c.reason.toLowerCase().includes(term) ||
      (c.diagnosis && c.diagnosis.toLowerCase().includes(term));

    const matchStatus = statusFilter === 'ALL' || c.status === statusFilter;
    return matchSearch && matchStatus;
  });

  return (
    <div dir={dir} className="space-y-4 max-w-7xl mx-auto">
      {/* Header */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Stethoscope className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <span>{t('consultations.title')}</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {consultations.length} {t('consultations.recordsCount', 'consultation(s) enregistrée(s)')}
          </p>
        </div>

        {canCreate && (
          <button
            onClick={() => onOpenNewConsultation()}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center gap-2 shadow-xs transition-transform active:scale-95 cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>{t('consultations.newConsultation')}</span>
          </button>
        )}
      </div>

      {/* Filter / Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full">
          <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('consultations.searchPlaceholder', 'Rechercher par patient, motif, diagnostic ou référence...')}
            className="w-full ps-9 pe-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          />
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto text-xs">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as any)}
            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
          >
            <option value="ALL">{t('consultations.filterAll', 'Toutes les consultations')}</option>
            <option value="FINALIZED">{t('consultations.filterFinalized', 'Finalisées & Signées')}</option>
            <option value="DRAFT">{t('consultations.filterDraft', 'Brouillons')}</option>
          </select>
        </div>
      </div>

      {/* Consultation Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-16 text-center text-slate-400 dark:text-slate-500">
            <Stethoscope className="w-12 h-12 mx-auto text-slate-300 dark:text-slate-600 mb-3" />
            <p className="text-sm font-semibold">{t('consultations.emptyList')}</p>
            {canCreate && (
              <button
                onClick={() => onOpenNewConsultation()}
                className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> {t('consultations.startConsultation', 'Démarrer une consultation')}
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 font-bold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-4 text-start">{t('consultations.colRef', 'Réf.')}</th>
                  <th className="py-3 px-4 text-start">{t('consultations.colDateTime', 'Date & Heure')}</th>
                  <th className="py-3 px-4 text-start">{t('consultations.colPatient', 'Patient')}</th>
                  <th className="py-3 px-4 text-start">{t('consultations.colReasonDiag', 'Motif & Diagnostic')}</th>
                  <th className="py-3 px-4 text-start">{t('consultations.colVitals', 'Constantes')}</th>
                  <th className="py-3 px-4 text-start">{t('consultations.colFee', 'Honoraires')}</th>
                  <th className="py-3 px-4 text-start">{t('common.status', 'Statut')}</th>
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                      <span dir="ltr" className="inline-block">{c.reference}</span>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap text-slate-600 dark:text-slate-300">
                      <span dir="ltr" className="inline-block">{formatDateTime(c.date)}</span>
                    </td>

                    <td className="py-3 px-4">
                      {canViewPatients ? (
                        <button
                          onClick={() => onSelectPatient(c.patientId)}
                          className="font-bold text-slate-900 dark:text-white hover:text-blue-600 dark:hover:text-blue-400 text-start cursor-pointer block"
                        >
                          {c.patientName}
                        </button>
                      ) : (
                        <span className="font-bold text-slate-900 dark:text-white block">
                          {c.patientName}
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-4 max-w-xs">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                        {c.reason}
                      </div>
                      {c.diagnosis && (
                        <div className="text-[11px] text-blue-700 dark:text-blue-400 font-medium truncate mt-0.5">
                          {t('consultations.diagPrefix', 'Diag:')} {c.diagnosis}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      <span dir="ltr" className="inline-block">
                        {c.vitals.systolicBp && c.vitals.diastolicBp ? (
                          <span>{c.vitals.systolicBp}/{c.vitals.diastolicBp} mmHg</span>
                        ) : (
                          <span>-</span>
                        )}
                        {c.vitals.weight && <span className="ms-2">({c.vitals.weight}kg)</span>}
                      </span>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap font-mono font-bold text-slate-900 dark:text-white">
                      <span dir="ltr" className="inline-block">{formatDZD(c.fee)}</span>
                    </td>

                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                          c.status === 'FINALIZED'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {c.status === 'FINALIZED' ? t('consultations.signed', 'Signée') : t('consultations.statusDraft', 'Brouillon')}
                      </span>
                    </td>

                    <td className="py-3 px-4 text-end whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {canCreatePrescription && (
                          <button
                            onClick={() => onNewPrescriptionForConsultation(c)}
                            title={t('consultations.writePrescriptionTip', 'Rédiger une ordonnance liée')}
                            className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 dark:bg-purple-950/60 dark:text-purple-300 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                          >
                            <FileSignature className="w-3.5 h-3.5" />
                            <span className="hidden md:inline">{t('consultations.prescriptionBtn', 'Ordonnance')}</span>
                          </button>
                        )}
                        {canArchive && (
                          <button
                            onClick={() => setConsultationToArchive(c)}
                            title={t('consultations.archiveTip', 'Archiver cette consultation')}
                            className="p-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canViewPatients && (
                          <button
                            onClick={() => onSelectPatient(c.patientId)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                            title={t('patients.viewDossier', 'Dossier')}
                          >
                            <User className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {consultationToArchive && canArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(consultationToArchive)}
          onClose={() => setConsultationToArchive(null)}
          module="consultations"
          itemName={`${t('consultations.consultationPrefix', 'Consultation')} ${consultationToArchive.patientName}`}
          itemReference={consultationToArchive.reference}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord(
              'consultations',
              consultationToArchive.id,
              reason,
              currentUser?.username || currentUser?.fullName || 'admin'
            );
            if (res.success) {
              setRefreshKey((k) => k + 1);
            }
          }}
        />
      )}
    </div>
  );
};
