import React, { useState, useEffect } from 'react';
import {
  FileSignature,
  Plus,
  Search,
  Calendar,
  Printer,
  Trash2,
  Eye,
  User,
  Filter,
  Archive,
  ShieldAlert,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { Prescription } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../utils/formatters';
import { PrescriptionModal } from './PrescriptionModal';
import { getPrescriptionPaperSize } from '../../utils/printLayout';

export const PrescriptionsView: React.FC = () => {
  const { t, language, dir } = useTranslation();
  const { hasPermission, hasAnyPermission, currentUser } = useAuth();
  const db = StorageRepository.getDatabase();
  const [prescriptionPaperSize, setPrescriptionPaperSize] = useState(() =>
    getPrescriptionPaperSize(StorageRepository.getSettings())
  );
  const [prescriptions, setPrescriptions] = useState<Prescription[]>(() =>
    StorageRepository.getPrescriptions().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );

  useEffect(() => {
    const syncPaperSize = () => {
      setPrescriptionPaperSize(getPrescriptionPaperSize(StorageRepository.getSettings()));
    };
    window.addEventListener('mediflow_settings_changed', syncPaperSize);
    window.addEventListener('mediflow_data_imported', syncPaperSize);
    return () => {
      window.removeEventListener('mediflow_settings_changed', syncPaperSize);
      window.removeEventListener('mediflow_data_imported', syncPaperSize);
    };
  }, []);

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedPrescription, setSelectedPrescription] = useState<Prescription | null>(null);
  const [prescriptionToArchive, setPrescriptionToArchive] = useState<Prescription | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const canView = hasPermission('prescriptions.view');
  const canCreate = hasPermission('prescriptions.create');
  const canOpenExisting = hasAnyPermission(['prescriptions.print', 'prescriptions.update']);
  const canArchive = hasPermission('prescriptions.archive');
  const canDeletePermanent = hasPermission('prescriptions.delete_permanent');

  const patients = db.patients;

  const refreshList = () => {
    setPrescriptions(
      StorageRepository.getPrescriptions().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
  };

  const filteredPrescriptions = prescriptions.filter((p) => {
    const patient = patients.find((pt) => pt.id === p.patientId);
    const patientName = patient ? `${patient.lastName} ${patient.firstName}`.toLowerCase() : '';
    const medNames = (p.items || []).map((i) => i.medicationName.toLowerCase()).join(' ');
    const query = searchQuery.toLowerCase();

    const matchesSearch =
      !query ||
      p.reference.toLowerCase().includes(query) ||
      patientName.includes(query) ||
      medNames.includes(query) ||
      (p.diagnosis && p.diagnosis.toLowerCase().includes(query));

    const matchesDate = !dateFilter || p.date === dateFilter;

    return matchesSearch && matchesDate;
  });

  const handleDelete = async (id: string) => {
    if (!canDeletePermanent) return;
    setDeleteError(null);
    const res = await StorageRepository.deletePrescription(id);
    if (!res.success) {
      setDeleteError(res.error || t('prescriptions.deleteError', "Erreur lors de la suppression de l'ordonnance."));
      return;
    }
    setConfirmDeleteId(null);
    refreshList();
  };

  if (!canView) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('prescriptions.accessDeniedDesc', 'Votre rôle ne dispose pas de la permission requise pour consulter les ordonnances.')}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {deleteError && (
        <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-semibold text-rose-700 dark:text-rose-300 flex items-center justify-between">
          <span>{deleteError}</span>
          <button type="button" onClick={() => setDeleteError(null)} className="underline cursor-pointer">
            {t('common.close', 'Fermer')}
          </button>
        </div>
      )}
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileSignature className="w-6 h-6 text-blue-600" />
            {t('prescriptions.title', 'Ordonnances Médicales')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {`${t('printFormat.prescriptionsSubtitleBase', 'Historique des ordonnances, délivrances et réimpressions')} (${prescriptionPaperSize})`}
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setSelectedPrescription(null);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm shadow-blue-500/20 transition-colors"
          >
            <Plus className="w-4 h-4" />
            {t('topbar.newPrescription', 'Nouvelle ordonnance')}
          </button>
        )}
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder={t('prescriptions.searchPlaceholder', 'Rechercher par patient, référence ORD, médicament...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full ps-9 pe-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
          />
        </div>

        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-slate-400" />
          <input
            type="date"
            dir="ltr"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => setDateFilter('')}
              className="text-xs text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {t('common.clear', 'Effacer')}
            </button>
          )}
        </div>
      </div>

      {/* Prescriptions List Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {filteredPrescriptions.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            {t('common.noData', 'Aucune ordonnance trouvée.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4 text-start">{t('prescriptions.colRef', 'Réf.')}</th>
                  <th className="py-3 px-4 text-start">{t('common.date', 'Date')}</th>
                  <th className="py-3 px-4 text-start">{t('prescriptions.colPatient', 'Patient')}</th>
                  <th className="py-3 px-4 text-start">{t('prescriptions.colDiagnosis', 'Diagnostic / Indication')}</th>
                  <th className="py-3 px-4 text-start">{t('prescriptions.colMedications', 'Médicaments')}</th>
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPrescriptions.map((presc) => {
                  const patient = patients.find((p) => p.id === presc.patientId);
                  return (
                    <tr
                      key={presc.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono font-semibold text-blue-600 dark:text-blue-400">
                        <span dir="ltr" className="inline-block">{presc.reference}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        <span dir="ltr" className="inline-block">{formatDate(presc.date, language)}</span>
                      </td>
                      <td className="py-3 px-4">
                        {patient ? (
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {patient.lastName.toUpperCase()} {patient.firstName}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">{t('common.unknown', 'Inconnu')}</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                        {presc.diagnosis || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {presc.items.slice(0, 3).map((item) => (
                            <span
                              key={item.id}
                              className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 text-2xs font-medium"
                            >
                              {item.medicationName} {item.dosage || ''}
                            </span>
                          ))}
                          {presc.items.length > 3 && (
                            <span className="text-2xs text-slate-500 font-bold self-center">
                              +{presc.items.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-end">
                        <div className="inline-flex items-center gap-1">
                          {canOpenExisting && (
                            <button
                              type="button"
                              title={`${t('printFormat.previewAndPrintTip', 'Aperçu & Impression')} (${prescriptionPaperSize})`}
                              onClick={() => {
                                setSelectedPrescription(presc);
                                setIsModalOpen(true);
                              }}
                              className="p-1.5 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                            >
                              <Printer className="w-4 h-4" />
                            </button>
                          )}
                          {canArchive && (
                            <button
                              type="button"
                              title={t('common.archive', 'Archiver')}
                              onClick={() => setPrescriptionToArchive(presc)}
                              className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors cursor-pointer"
                            >
                              <Archive className="w-4 h-4" />
                            </button>
                          )}
                          {canDeletePermanent && (
                            confirmDeleteId === presc.id ? (
                              <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-1.5 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleDelete(presc.id)}
                                  className="text-[11px] font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                                >
                                  {t('common.confirm', 'Confirmer')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="text-[11px] text-slate-500 hover:text-slate-700 cursor-pointer"
                                >
                                  {t('common.cancel', 'Annuler')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                title={t('common.delete', 'Supprimer')}
                                onClick={() => setConfirmDeleteId(presc.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Prescription Modal */}
      <PrescriptionModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedPrescription(null);
        }}
        prescriptionToEdit={selectedPrescription}
        onSaved={refreshList}
      />

      {prescriptionToArchive && canArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(prescriptionToArchive)}
          onClose={() => setPrescriptionToArchive(null)}
          module="prescriptions"
          itemName={`${t('consultations.prescriptionBtn', 'Ordonnance')} ${prescriptionToArchive.patientName}`}
          itemReference={prescriptionToArchive.reference}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord(
              'prescriptions',
              prescriptionToArchive.id,
              reason,
              currentUser?.username || currentUser?.fullName || 'admin'
            );
            if (res.success) {
              refreshList();
            }
          }}
        />
      )}
    </div>
  );
};
