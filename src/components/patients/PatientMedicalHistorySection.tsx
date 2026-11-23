import React, { useState } from 'react';
import {
  HeartPulse,
  Plus,
  Edit2,
  Trash2,
  History,
  Calendar,
  AlertTriangle,
  ShieldAlert,
  Activity,
  FileText,
  X,
} from 'lucide-react';
import {
  Patient,
  PatientMedicalHistoryEntry,
  PatientMedicalHistoryCategory,
} from '../../types';
import { StorageRepository } from '../../services/storage';
import { PREDEFINED_HISTORY_TYPES } from '../../services/mockData';
import { formatDate } from '../../utils/formatters';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface PatientMedicalHistorySectionProps {
  patient: Patient;
  onRefresh?: () => void;
}

export const PatientMedicalHistorySection: React.FC<PatientMedicalHistorySectionProps> = ({
  patient,
  onRefresh,
}) => {
  const { t, language, dir } = useTranslation();
  const { currentUser, actor, hasPermission } = useAuth();
  const canView = hasPermission('medical_history.view');
  const canCreate = hasPermission('medical_history.create');
  const canUpdate = hasPermission('medical_history.update');

  const [entries, setEntries] = useState<PatientMedicalHistoryEntry[]>(() =>
    canView ? StorageRepository.getPatientMedicalHistories(patient.id) : []
  );

  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<'ALL' | PatientMedicalHistoryCategory>('ALL');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [entryToEdit, setEntryToEdit] = useState<PatientMedicalHistoryEntry | null>(null);
  const [viewHistoryModalEntry, setViewHistoryModalEntry] = useState<PatientMedicalHistoryEntry | null>(null);

  // Form states
  const [formCategory, setFormCategory] = useState<PatientMedicalHistoryCategory>('ANTECEDENT');
  const [formType, setFormType] = useState('');
  const [customType, setCustomType] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formReaction, setFormReaction] = useState('');
  const [formEventDate, setFormEventDate] = useState('');
  const [editReason, setEditReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const refreshEntries = () => {
    setEntries(canView ? StorageRepository.getPatientMedicalHistories(patient.id) : []);
    onRefresh?.();
  };

  const openAddModal = (category: PatientMedicalHistoryCategory = 'ANTECEDENT') => {
    if (!canCreate) return;
    setEntryToEdit(null);
    setFormCategory(category);
    setFormType(PREDEFINED_HISTORY_TYPES[category][0] || '');
    setCustomType('');
    setFormContent('');
    setFormReaction('');
    setFormEventDate('');
    setEditReason('');
    setError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (entry: PatientMedicalHistoryEntry) => {
    if (!canUpdate) return;
    setEntryToEdit(entry);
    setFormCategory(entry.category);
    const predefinedList = PREDEFINED_HISTORY_TYPES[entry.category] || [];
    if (predefinedList.includes(entry.type)) {
      setFormType(entry.type);
      setCustomType('');
    } else {
      setFormType('__CUSTOM__');
      setCustomType(entry.type);
    }
    setFormContent(entry.content);
    setFormReaction(entry.reaction || '');
    setFormEventDate(entry.eventDate || '');
    setEditReason('');
    setError(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (entryToEdit && !canUpdate) return;
    if (!entryToEdit && !canCreate) return;

    const finalType = formType === '__CUSTOM__' ? customType.trim() : formType.trim();
    if (!finalType) {
      setError(t('history.typeLabel', "Veuillez préciser le type ou nom de l'antécédent / pathologie."));
      return;
    }

    const actorDisplay = currentUser?.username || currentUser?.fullName || (language === 'ar' ? 'د. الممارس' : 'Dr. Praticien');

    if (entryToEdit) {
      // Update with audit trail
      const res = await StorageRepository.updatePatientMedicalHistory(
        entryToEdit.id,
        {
          category: formCategory,
          type: finalType,
          content: formContent.trim(),
          reaction: formCategory === 'ALLERGIE' ? formReaction.trim() : undefined,
          eventDate: formEventDate || undefined,
        },
        actorDisplay,
        editReason.trim() || t('history.defaultUpdateNote', 'Mise à jour médicale')
      );
      if (!res.success) {
        setError(res.error || t('common.error', 'Erreur lors de la mise à jour.'));
        return;
      }
    } else {
      // Add new entry
      const res = await StorageRepository.addPatientMedicalHistory({
        patientId: patient.id,
        category: formCategory,
        type: finalType,
        content: formContent.trim(),
        reaction: formCategory === 'ALLERGIE' ? formReaction.trim() : undefined,
        eventDate: formEventDate || undefined,
        createdBy: actorDisplay,
      });
      if (!res.success) {
        setError(res.error || t('common.error', "Erreur lors de l'enregistrement."));
        return;
      }
    }

    setIsModalOpen(false);
    refreshEntries();
  };

  const handleDelete = async (id: string) => {
    if (!canUpdate) return;
    await StorageRepository.deletePatientMedicalHistory(id);
    refreshEntries();
  };

  const categoryLabels: Record<PatientMedicalHistoryCategory, { label: string; icon: any; color: string }> = {
    ANTECEDENT: {
      label: t('history.cat.ANTECEDENT', 'Antécédents'),
      icon: History,
      color: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800',
    },
    ALLERGIE: {
      label: t('history.cat.ALLERGIE', 'Allergies'),
      icon: ShieldAlert,
      color: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800',
    },
    PATHOLOGIE: {
      label: t('referral.chronicDiseases', 'Pathologies chroniques'),
      icon: Activity,
      color: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
    },
    AUTRE: {
      label: t('history.cat.AUTRE', 'Autres informations'),
      icon: FileText,
      color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    },
  };

  const filteredEntries = entries.filter((e) => {
    if (selectedCategoryFilter === 'ALL') return true;
    return e.category === selectedCategoryFilter;
  });

  if (!canView) {
    return (
      <div className="p-8 text-center text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 rounded-xl">
        Accès à l'historique médical restreint.
      </div>
    );
  }

  return (
    <div dir={dir} className="space-y-6">
      {/* Top Banner & Action */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <HeartPulse className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <span>{t('history.title', 'Sécures Cliniques & Antécédents Médicaux')}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {t('history.subtitle', 'Historique exhaustif : antécédents, allergies, chirurgies, antécédents familiaux et habitudes')}
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => openAddModal()}
            className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>{t('history.addEntry', 'Ajouter un antécédent')}</span>
          </button>
        )}
      </div>

      {/* Legacy Patient Info Summary */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          {t('history.title', 'Synthèse du dossier patient')}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <span className="font-bold text-slate-700 dark:text-slate-300">{t('referral.allergies', 'Allergies')} : </span>
            <span className="text-slate-600 dark:text-slate-400">
              {patient.allergies && patient.allergies.length > 0
                ? patient.allergies.join(', ')
                : t('history.none', 'Aucune')}
            </span>
          </div>
          <div>
            <span className="font-bold text-slate-700 dark:text-slate-300">{t('referral.chronicDiseases', 'Maladies chroniques')} : </span>
            <span className="text-slate-600 dark:text-slate-400">
              {patient.chronicDiseases && patient.chronicDiseases.length > 0
                ? patient.chronicDiseases.join(', ')
                : t('history.none', 'Aucune')}
            </span>
          </div>
          {patient.medicalHistory && (
            <div className="md:col-span-2">
              <span className="font-bold text-slate-700 dark:text-slate-300">{t('history.cat.ANTECEDENT', 'Antécédents médicaux')} : </span>
              <span className="text-slate-600 dark:text-slate-400">{patient.medicalHistory}</span>
            </div>
          )}
          {patient.surgicalHistory && (
            <div>
              <span className="font-bold text-slate-700 dark:text-slate-300">{t('history.cat.CHIRURGICAL', 'Antécédents chirurgicaux')} : </span>
              <span className="text-slate-600 dark:text-slate-400">{patient.surgicalHistory}</span>
            </div>
          )}
          {patient.currentTreatments && (
            <div>
              <span className="font-bold text-slate-700 dark:text-slate-300">{t('referral.treatmentGiven', 'Traitements habituels')} : </span>
              <span className="text-slate-600 dark:text-slate-400">{patient.currentTreatments}</span>
            </div>
          )}
        </div>
      </div>

      {/* Filter Tabs by Category */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
        <button
          type="button"
          onClick={() => setSelectedCategoryFilter('ALL')}
          className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
            selectedCategoryFilter === 'ALL'
              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
          }`}
        >
          {t('history.filterAll', 'Tous')} ({entries.length})
        </button>

        {(['ANTECEDENT', 'ALLERGIE', 'PATHOLOGIE', 'AUTRE'] as PatientMedicalHistoryCategory[]).map((cat) => {
          const count = entries.filter((e) => e.category === cat).length;
          const config = categoryLabels[cat];
          const isSelected = selectedCategoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition cursor-pointer ${
                isSelected
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              <config.icon className="w-3.5 h-3.5" />
              <span>
                {config.label} ({count})
              </span>
            </button>
          );
        })}
      </div>

      {/* Chronological Entries Timeline */}
      {filteredEntries.length === 0 ? (
        <div className="p-8 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-slate-400 text-xs">
          {t('history.emptyTitle', 'Aucun antécédent renseigné dans cette catégorie')}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredEntries.map((entry) => {
            const config = categoryLabels[entry.category];
            const hasModifications = entry.modifications && entry.modifications.length > 0;

            return (
              <div
                key={entry.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${config.color} flex items-center gap-1`}>
                        <config.icon className="w-3 h-3" />
                        {config.label}
                      </span>
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        {entry.type}
                      </h4>
                      {entry.eventDate && (
                        <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1" dir="ltr">
                          <Calendar className="w-3.5 h-3.5" />
                          <span>{entry.eventDate}</span>
                        </span>
                      )}
                    </div>

                    {entry.content && (
                      <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed">
                        {entry.content}
                      </p>
                    )}

                    {entry.category === 'ALLERGIE' && entry.reaction && (
                      <div className="text-xs text-rose-700 dark:text-rose-400 font-semibold flex items-center gap-1 bg-rose-50 dark:bg-rose-950/30 p-2 rounded-lg border border-rose-200 dark:border-rose-900/40">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('history.reaction', 'Réaction')} : {entry.reaction}</span>
                      </div>
                    )}

                    <div className="flex items-center gap-3 text-[11px] text-slate-400 dark:text-slate-500 pt-1">
                      <span dir="ltr">{formatDate(entry.createdAt.slice(0, 10))}</span>
                      <span>• {entry.createdBy || 'Dr.'}</span>
                      {hasModifications && (
                        <button
                          type="button"
                          onClick={() => setViewHistoryModalEntry(entry)}
                          className="text-blue-600 dark:text-blue-400 hover:underline flex items-center gap-1 font-semibold cursor-pointer"
                        >
                          <History className="w-3 h-3" />
                          <span>{t('history.modificationHistory', 'Modifications')} ({entry.modifications!.length})</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-start">
                    {hasModifications && (
                      <button
                        type="button"
                        onClick={() => setViewHistoryModalEntry(entry)}
                        title={t('history.modificationHistory', 'Historique des modifications')}
                        className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                      >
                        <History className="w-4 h-4" />
                      </button>
                    )}
                    {canUpdate && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(entry)}
                          title={t('common.edit', 'Modifier')}
                          className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition cursor-pointer"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(entry.id)}
                          title={t('common.delete', 'Supprimer')}
                          className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <div
          dir={dir}
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <HeartPulse className="w-4 h-4 text-blue-600 shrink-0" />
                <span>{entryToEdit ? t('common.edit', 'Modifier l’antécédent') : t('history.addEntry', 'Ajouter un antécédent')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 text-xs">
              {error && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold">
                  {error}
                </div>
              )}

              {/* Category selection */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('history.typeLabel', 'Catégorie médicale')} *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['ANTECEDENT', 'ALLERGIE', 'PATHOLOGIE', 'AUTRE'] as PatientMedicalHistoryCategory[]).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setFormCategory(cat);
                        setFormType(PREDEFINED_HISTORY_TYPES[cat][0] || '');
                        setCustomType('');
                      }}
                      className={`p-2 rounded-xl text-xs font-bold border transition text-start cursor-pointer ${
                        formCategory === cat
                          ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {categoryLabels[cat].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Type selection */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('history.typeLabel', 'Type / Dénomination')} *
                </label>
                <select
                  value={formType}
                  onChange={(e) => setFormType(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold cursor-pointer"
                >
                  <option value="">{t('history.predefinedSelect', '-- Sélectionner un type prédéfini --')}</option>
                  {(PREDEFINED_HISTORY_TYPES[formCategory] || []).map((tVal) => (
                    <option key={tVal} value={tVal}>
                      {tVal}
                    </option>
                  ))}
                  <option value="__CUSTOM__">{t('history.customType', 'Autre (Saisie libre personnalisée)...')}</option>
                </select>
              </div>

              {formType === '__CUSTOM__' && (
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('history.customType', 'Précisez le nom personnalisé')} *
                  </label>
                  <input
                    type="text"
                    required
                    value={customType}
                    onChange={(e) => setCustomType(e.target.value)}
                    placeholder={t('history.customTypePlaceholder', 'ex: Maladie cœliaque...')}
                    className="w-full px-3 py-2 border border-blue-400 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {/* If allergy: reaction */}
              {formCategory === 'ALLERGIE' && (
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('history.reaction', 'Réaction observée')} ({t('common.optional', 'Optionnel')})
                  </label>
                  <input
                    type="text"
                    value={formReaction}
                    onChange={(e) => setFormReaction(e.target.value)}
                    placeholder={t('history.reactionPlaceholder', 'ex: Urticaire, œdème...')}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {/* Event Date */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('history.eventDate', 'Date de l’événement')} ({t('common.optional', 'Optionnel')})
                </label>
                <input
                  type="text"
                  value={formEventDate}
                  onChange={(e) => setFormEventDate(e.target.value)}
                  placeholder={t('history.eventDatePlaceholder', 'ex: 2018, Mai 2022...')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              {/* Description / Content */}
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('history.description', 'Description / Précisions cliniques')}
                </label>
                <textarea
                  rows={3}
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  placeholder={t('history.description', 'Circonstances, gravité, traitement reçu...')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              {/* Edit Reason for Audit */}
              {entryToEdit && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/30 rounded-xl border border-amber-200 dark:border-amber-900/50">
                  <label className="block font-bold text-amber-900 dark:text-amber-200 mb-1">
                    {t('history.editReason', 'Motif de la modification')}
                  </label>
                  <input
                    type="text"
                    value={editReason}
                    onChange={(e) => setEditReason(e.target.value)}
                    placeholder={t('history.editReasonPlaceholder', 'Précisez la raison de la mise à jour (requis)...')}
                    className="w-full px-3 py-2 border border-amber-300 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
                >
                  {t('common.cancel', 'Annuler')}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  {entryToEdit ? t('common.save', 'Enregistrer les modifications') : t('common.save', 'Ajouter à l’historique')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audit Trail Modal */}
      {viewHistoryModalEntry && (
        <div
          dir={dir}
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-blue-600 shrink-0" />
                <span>{t('history.modificationHistory', 'Historique des modifications')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setViewHistoryModalEntry(null)}
                className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs max-h-[70vh] overflow-y-auto">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                  {t('history.newValue', 'Valeur actuelle')}
                </span>
                <div className="font-extrabold text-slate-900 dark:text-white text-sm mt-1">
                  {viewHistoryModalEntry.type}
                </div>
                <div className="text-slate-700 dark:text-slate-300 mt-1 whitespace-pre-wrap">
                  {viewHistoryModalEntry.content || t('history.noDescription', '(Aucune description)')}
                </div>
              </div>

              <div className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                {t('history.modificationHistory', 'Historique des versions précédentes')}
              </div>

              {(!viewHistoryModalEntry.modifications || viewHistoryModalEntry.modifications.length === 0) ? (
                <div className="text-slate-400 italic">{t('history.emptyTitle', 'Aucune modification archivée.')}</div>
              ) : (
                <div className="space-y-3 relative before:absolute before:inset-0 before:start-3.5 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                  {viewHistoryModalEntry.modifications.map((mod, idx) => (
                    <div key={mod.id || idx} className="relative ps-8 space-y-1">
                      <div className="absolute start-2 top-1.5 w-3 h-3 rounded-full bg-blue-600 border-2 border-white dark:border-slate-900" />
                      <div className="text-slate-500 text-[11px] flex items-center gap-2" dir="ltr">
                        <span>{formatDate(mod.modifiedAt.slice(0, 10))} {mod.modifiedAt.slice(11, 16)}</span>
                        <span>• {mod.modifiedBy}</span>
                      </div>
                      {mod.note && (
                        <div className="text-amber-700 dark:text-amber-400 font-semibold italic text-[11px]">
                          {t('history.editReason', 'Motif')} : {mod.note}
                        </div>
                      )}
                      <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                        <div className="font-bold">{mod.previousType || viewHistoryModalEntry.type}</div>
                        <div className="mt-1">{mod.previousContent || ''}</div>
                        {mod.previousReaction && (
                          <div className="text-rose-600 mt-1">{t('history.reaction', 'Réaction')} : {mod.previousReaction}</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setViewHistoryModalEntry(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 rounded-xl font-bold cursor-pointer text-slate-700 dark:text-slate-300"
              >
                {t('common.close', 'Fermer')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
