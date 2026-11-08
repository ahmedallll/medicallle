import React, { useState } from 'react';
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
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { Prescription } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { formatDate } from '../../utils/formatters';
import { PrescriptionModal } from './PrescriptionModal';

export const PrescriptionsView: React.FC = () => {
  const { t, language } = useTranslation();
  const db = StorageRepository.getDatabase();
  const [prescriptions, setPrescriptions] = useState<Prescription[]>(() =>
    StorageRepository.getPrescriptions().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedPrescription, setSelectedPrescription] = useState<Prescription | null>(null);
  const [prescriptionToArchive, setPrescriptionToArchive] = useState<Prescription | null>(null);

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
    if (window.confirm(t('prescriptions.confirmDelete', 'Voulez-vous vraiment supprimer cette ordonnance ?'))) {
      const res = await StorageRepository.deletePrescription(id);
      if (!res.success) {
        alert(res.error || 'Erreur lors de la suppression de l\'ordonnance.');
        return;
      }
      refreshList();
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FileSignature className="w-6 h-6 text-blue-600" />
            {t('prescriptions.title', 'Ordonnances Médicales')}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('prescriptions.subtitle', 'Historique des ordonnances, délivrances et réimpressions A5')}
          </p>
        </div>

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
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder={t('prescriptions.searchPlaceholder', 'Rechercher par patient, référence ORD, médicament...')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
          />
        </div>

        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-slate-400" />
          <input
            type="date"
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
                        {presc.reference}
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                        {formatDate(presc.date, language)}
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
                          <button
                            type="button"
                            title={t('prescriptions.printTip', 'Aperçu & Impression A5')}
                            onClick={() => {
                              setSelectedPrescription(presc);
                              setIsModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title={t('common.archive', 'Archiver')}
                            onClick={() => setPrescriptionToArchive(presc)}
                            className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors cursor-pointer"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            title={t('common.delete', 'Supprimer')}
                            onClick={() => handleDelete(presc.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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

      {prescriptionToArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(prescriptionToArchive)}
          onClose={() => setPrescriptionToArchive(null)}
          module="prescriptions"
          itemName={`Ordonnance ${prescriptionToArchive.patientName}`}
          itemReference={prescriptionToArchive.reference}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord('prescriptions', prescriptionToArchive.id, reason);
            if (res.success) {
              refreshList();
            }
          }}
        />
      )}
    </div>
  );
};
