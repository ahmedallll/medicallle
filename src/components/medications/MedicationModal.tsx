import React, { useState, useEffect } from 'react';
import { X, Pill, Star, AlertCircle } from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { Medication } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface MedicationModalProps {
  isOpen: boolean;
  onClose: () => void;
  medicationToEdit?: Medication | null;
  onSaved: (med: Medication) => void;
}

export const MedicationModal: React.FC<MedicationModalProps> = ({
  isOpen,
  onClose,
  medicationToEdit,
  onSaved,
}) => {
  const { t, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const canSave = hasPermission(medicationToEdit ? 'medications.update' : 'medications.create');

  const [commercialName, setCommercialName] = useState('');
  const [dci, setDci] = useState('');
  const [form, setForm] = useState('Comprimé');
  const [dosage, setDosage] = useState('');
  const [defaultPosology, setDefaultPosology] = useState('');
  const [indications, setIndications] = useState('');
  const [contraindications, setContraindications] = useState('');
  const [isFavorite, setIsFavorite] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (medicationToEdit) {
      setCommercialName(medicationToEdit.commercialName || medicationToEdit.brandName || '');
      setDci(medicationToEdit.dci || medicationToEdit.genericName || '');
      setForm(medicationToEdit.form || 'Comprimé');
      setDosage(medicationToEdit.dosage || medicationToEdit.strength || '');
      setDefaultPosology(medicationToEdit.defaultPosology || '');
      setIndications(medicationToEdit.indications || '');
      setContraindications(medicationToEdit.contraindications || '');
      setIsFavorite(!!medicationToEdit.isFavorite);
    } else {
      setCommercialName('');
      setDci('');
      setForm('Comprimé');
      setDosage('');
      setDefaultPosology('1 cp x 3 / jour');
      setIndications('');
      setContraindications('');
      setIsFavorite(false);
    }
    setError(null);
  }, [medicationToEdit, isOpen]);

  if (!isOpen) return null;

  const handleSave = () => {
    if (!canSave) {
      setError(t('common.accessDenied', 'Permission insuffisante pour enregistrer ce médicament.'));
      return;
    }
    if (!commercialName.trim()) {
      setError(t('medications.nameRequired', 'Le nom commercial est obligatoire'));
      return;
    }
    if (!dci.trim()) {
      setError(t('medications.dciRequired', 'La DCI (Dénomination Commune Internationale) est obligatoire'));
      return;
    }

    const saved = StorageRepository.saveMedication({
      id: medicationToEdit ? medicationToEdit.id : undefined,
      commercialName: commercialName.trim(),
      dci: dci.trim(),
      form: form.trim() || 'Comprimé',
      dosage: dosage.trim() || '',
      defaultPosology: defaultPosology.trim() || undefined,
      indications: indications.trim() || undefined,
      contraindications: contraindications.trim() || undefined,
      isFavorite,
    });

    onSaved(saved);
    onClose();
  };

  return (
    <div dir={dir} className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg overflow-hidden animate-in fade-in duration-150">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 dark:bg-purple-950/50 border border-purple-200 dark:border-purple-800 text-purple-600 dark:text-purple-400 flex items-center justify-center font-bold">
              <Pill className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {medicationToEdit ? t('medications.editTitle', 'Modifier le médicament') : t('medications.newTitle', 'Nouveau médicament au catalogue')}
              </h2>
              <p className="text-xs text-slate-500">
                {t('medications.catalogSubtitle', 'Répertoire pharmaceutique du cabinet')}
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('medications.commercialNameLabel', 'Nom Commercial')} *
              </label>
              <input
                type="text"
                placeholder={t('medications.commercialPlaceholder', 'ex: Doliprane')}
                value={commercialName}
                onChange={(e) => setCommercialName(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('medications.dciLabel', 'DCI (Molécule)')} *
              </label>
              <input
                type="text"
                placeholder={t('medications.dciPlaceholder', 'ex: Paracétamol')}
                value={dci}
                onChange={(e) => setDci(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('medications.formLabel', 'Forme pharmaceutique')}
              </label>
              <select
                value={form}
                onChange={(e) => setForm(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 text-slate-900 dark:text-white"
              >
                <option value="Comprimé">{t('medications.formTablet', 'Comprimé')}</option>
                <option value="Gélule">{t('medications.formCapsule', 'Gélule')}</option>
                <option value="Sirop">{t('medications.formSyrup', 'Sirop')}</option>
                <option value="Suspension buvable">{t('medications.formSuspension', 'Suspension buvable')}</option>
                <option value="Injectable">{t('medications.formInjectable', 'Injectable (IM / IV)')}</option>
                <option value="Pommade / Gel">{t('medications.formOintment', 'Pommade / Gel')}</option>
                <option value="Gouttes / Collyre">{t('medications.formDrops', 'Gouttes / Collyre')}</option>
                <option value="Suppositoire">{t('medications.formSuppository', 'Suppositoire')}</option>
                <option value="Spray">{t('medications.formSpray', 'Spray')}</option>
                <option value="Sachet">{t('medications.formSachet', 'Sachet')}</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('medications.dosageLabel', 'Dosage')}
              </label>
              <input
                type="text"
                placeholder={t('medications.dosagePlaceholder', 'ex: 1000 mg, 500 mg, 5 mg/ml')}
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              {t('medications.defaultPosologyLabel', 'Posologie standard suggérée')}
            </label>
            <input
              type="text"
              placeholder={t('medications.posologyPlaceholder', 'ex: 1 comprimé 3 fois par jour si besoin (max 3g/j)')}
              value={defaultPosology}
              onChange={(e) => setDefaultPosology(e.target.value)}
              className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('medications.indicationsLabel', 'Indications courantes')}
              </label>
              <textarea
                rows={2}
                placeholder={t('medications.indicationsPlaceholder', 'ex: Douleurs légères à modérées, fièvre')}
                value={indications}
                onChange={(e) => setIndications(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 text-slate-900 dark:text-white resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {t('medications.contraindicationsLabel', 'Contre-indications majeures')}
              </label>
              <textarea
                rows={2}
                placeholder={t('medications.contraindicationsPlaceholder', 'ex: Insuffisance hépatique sévère')}
                value={contraindications}
                onChange={(e) => setContraindications(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-purple-500 text-slate-900 dark:text-white resize-none"
              />
            </div>
          </div>

          <div className="pt-2 flex items-center">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={isFavorite}
                onChange={(e) => setIsFavorite(e.target.checked)}
                className="rounded border-slate-300 text-purple-600 focus:ring-purple-500"
              />
              <Star className={`w-4 h-4 ${isFavorite ? 'fill-amber-400 text-amber-500' : 'text-slate-400'}`} />
              <span>{t('medications.favoriteToggle', 'Marquer comme médicament favori (accès rapide en ordonnance)')}</span>
            </label>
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
          {canSave && (
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-purple-500/20"
            >
              <Pill className="w-4 h-4" />
              {t('common.save', 'Enregistrer')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
