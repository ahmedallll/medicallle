import React, { useState } from 'react';
import {
  Pill,
  Plus,
  Search,
  Star,
  Edit2,
  Trash2,
  Filter,
  CheckCircle2,
  Archive,
  ShieldAlert,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { ArchiveService } from '../../services/archiveService';
import { ArchiveConfirmModal } from '../archive/ArchiveConfirmModal';
import { Medication } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { MedicationModal } from './MedicationModal';

export const MedicationsView: React.FC = () => {
  const { t, dir } = useTranslation();
  const { hasPermission, currentUser } = useAuth();
  const [medications, setMedications] = useState<Medication[]>(() =>
    StorageRepository.getMedications()
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [formFilter, setFormFilter] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedMed, setSelectedMed] = useState<Medication | null>(null);
  const [medToArchive, setMedToArchive] = useState<Medication | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const canView = hasPermission('medications.view');
  const canCreate = hasPermission('medications.create');
  const canUpdate = hasPermission('medications.update');
  const canArchive = hasPermission('medications.archive');
  const canDeletePermanent = hasPermission('medications.delete_permanent');

  const refreshList = () => {
    setMedications(StorageRepository.getMedications());
  };

  const toggleFavorite = (med: Medication) => {
    if (!canUpdate) return;
    StorageRepository.saveMedication({
      ...med,
      isFavorite: !med.isFavorite,
    });
    refreshList();
  };

  const handleDelete = (id: string) => {
    if (!canDeletePermanent) return;
    StorageRepository.deleteMedication(id);
    setConfirmDeleteId(null);
    refreshList();
  };

  const forms = Array.from(new Set(medications.map((m) => m.form))).filter(Boolean);

  const filteredMeds = medications.filter((m) => {
    const query = searchQuery.toLowerCase();
    const matchesSearch =
      !query ||
      m.commercialName?.toLowerCase().includes(query) ||
      m.dci?.toLowerCase().includes(query) ||
      (m.indications && m.indications.toLowerCase().includes(query));

    const matchesForm = !formFilter || m.form === formFilter;
    const matchesFav = !onlyFavorites || !!m.isFavorite;

    return matchesSearch && matchesForm && matchesFav;
  });

  const getFormLabel = (form: string): string => {
    const map: Record<string, string> = {
      'Comprimé': t('medications.formTablet', 'Comprimé'),
      'Gélule': t('medications.formCapsule', 'Gélule'),
      'Sirop': t('medications.formSyrup', 'Sirop'),
      'Suspension buvable': t('medications.formSuspension', 'Suspension buvable'),
      'Injectable': t('medications.formInjectable', 'Injectable (IM / IV)'),
      'Pommade / Gel': t('medications.formOintment', 'Pommade / Gel'),
      'Gouttes / Collyre': t('medications.formDrops', 'Gouttes / Collyre'),
      'Suppositoire': t('medications.formSuppository', 'Suppositoire'),
      'Spray': t('medications.formSpray', 'Spray'),
      'Sachet': t('medications.formSachet', 'Sachet'),
    };
    return map[form] || form;
  };

  if (!canView) {
    return (
      <div dir={dir} className="max-w-3xl mx-auto p-6 bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-800 shadow-xs text-center space-y-2">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {t('common.accessDenied', 'Accès non autorisé')}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('medications.accessDeniedDesc', 'Votre rôle ne dispose pas de la permission requise pour consulter le catalogue des médicaments.')}
        </p>
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Pill className="w-6 h-6 text-purple-600" />
            {t('medications.title', t('meds.title', 'Catalogue des Médicaments'))}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('medications.subtitle', t('meds.subtitle', 'Base de données pharmaceutique, DCI, formes et posologies usuelles'))}
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setSelectedMed(null);
              setIsModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold shadow-sm shadow-purple-500/20 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {t('medications.new', t('meds.addMedication', 'Nouveau médicament'))}
          </button>
        )}
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder={t('medications.searchPlaceholder', t('meds.searchPlaceholder', 'Rechercher par nom de marque, DCI, molécule...'))}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full ps-9 pe-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 text-slate-900 dark:text-white"
          />
        </div>

        <select
          value={formFilter}
          onChange={(e) => setFormFilter(e.target.value)}
          className="px-3 py-2 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-700 dark:text-slate-200"
        >
          <option value="">{t('meds.filterAllForms', t('meds.allForms', 'Toutes les formes'))}</option>
          {forms.map((f) => (
            <option key={f} value={f}>
              {getFormLabel(f)}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setOnlyFavorites(!onlyFavorites)}
          className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors border ${
            onlyFavorites
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
              : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${onlyFavorites ? 'fill-amber-400 text-amber-500' : 'text-slate-400'}`} />
          {t('meds.favorites', 'Favoris')} ({medications.filter((m) => m.isFavorite).length})
        </button>
      </div>

      {/* Medications Table */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
        {filteredMeds.length === 0 ? (
          <div className="p-12 text-center text-slate-400 text-xs">
            {t('meds.emptyList', 'Aucun médicament trouvé dans le catalogue.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-semibold uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-3 text-center w-10">{t('meds.colFav', 'Fav')}</th>
                  <th className="py-3 px-4 text-start">{t('meds.brandName', 'Nom Commercial')}</th>
                  <th className="py-3 px-4 text-start">{t('meds.genericName', 'DCI (Molécule)')}</th>
                  <th className="py-3 px-4 text-start">{t('meds.colFormDosage', 'Forme & Dosage')}</th>
                  <th className="py-3 px-4 text-start">{t('meds.colPosology', 'Posologie Standard')}</th>
                  <th className="py-3 px-4 text-start">{t('meds.colIndications', 'Indications')}</th>
                  <th className="py-3 px-4 text-end">{t('common.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMeds.map((med) => (
                  <tr
                    key={med.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-3 text-center">
                      <button
                        type="button"
                        disabled={!canUpdate}
                        onClick={() => toggleFavorite(med)}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-300 hover:text-amber-500 transition-colors disabled:cursor-default"
                      >
                        <Star
                          className={`w-4 h-4 ${
                            med.isFavorite ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                          }`}
                        />
                      </button>
                    </td>
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                      {med.commercialName}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">
                      {med.dci}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800 text-purple-700 dark:text-purple-300 font-medium">
                        {getFormLabel(med.form)} • <span dir="ltr">{med.dosage}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300 italic">
                      {med.defaultPosology || '—'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {med.indications || '—'}
                    </td>
                    <td className="py-3 px-4 text-end">
                      <div className="inline-flex items-center gap-1">
                        {canUpdate && (
                          <button
                            type="button"
                            title={t('common.edit', 'Modifier')}
                            onClick={() => {
                              setSelectedMed(med);
                              setIsModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-purple-600 dark:hover:text-purple-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        )}
                        {canArchive && (
                          <button
                            type="button"
                            title={t('common.archive', 'Archiver')}
                            onClick={() => setMedToArchive(med)}
                            className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded-lg transition-colors"
                          >
                            <Archive className="w-4 h-4" />
                          </button>
                        )}
                        {canDeletePermanent && (
                          confirmDeleteId === med.id ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 rounded-lg px-1.5 py-0.5">
                              <button
                                type="button"
                                onClick={() => handleDelete(med.id)}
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
                              onClick={() => setConfirmDeleteId(med.id)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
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

      <MedicationModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setSelectedMed(null);
        }}
        medicationToEdit={selectedMed}
        onSaved={refreshList}
      />

      {medToArchive && canArchive && (
        <ArchiveConfirmModal
          isOpen={Boolean(medToArchive)}
          onClose={() => setMedToArchive(null)}
          module="medications"
          itemName={medToArchive.commercialName || medToArchive.brandName || t('medications.itemFallback', 'Médicament')}
          itemReference={medToArchive.dci || medToArchive.genericName}
          onConfirm={async (reason) => {
            const res = await ArchiveService.archiveRecord(
              'medications',
              medToArchive.id,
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
