import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  BookmarkPlus,
} from 'lucide-react';
import { LabAnalysisItem, LabPanel, LabCategory } from '../../types';
import { StorageRepository } from '../../services/storage';
import { useTranslation } from '../../i18n/LanguageContext';

interface LabRequestSelectorProps {
  selectedTestIds: string[];
  onChangeSelectedTestIds: (ids: string[]) => void;
  onGeneratedTextChange: (text: string) => void;
  patientName?: string;
  patientAge?: number;
}

export const LabRequestSelector: React.FC<LabRequestSelectorProps> = ({
  selectedTestIds,
  onChangeSelectedTestIds,
  onGeneratedTextChange,
  patientName = '[NOM DU PATIENT]',
  patientAge = 35,
}) => {
  const { t, language, dir } = useTranslation();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<LabCategory | 'ALL'>('ALL');
  const [isNewPanelModalOpen, setIsNewPanelModalOpen] = useState(false);
  const [newPanelName, setNewPanelName] = useState('');
  const [newPanelDescription, setNewPanelDescription] = useState('');

  const catalogue = StorageRepository.getLabCatalogue();
  const [panels, setPanels] = useState<LabPanel[]>(() => StorageRepository.getLabPanels());

  const categories: Array<{ key: LabCategory | 'ALL'; label: string }> = [
    { key: 'ALL', label: t('laboratory.catAll', 'Toutes les analyses') },
    { key: 'HEMATOLOGIE', label: t('laboratory.catHematology', 'Hématologie') },
    { key: 'BIOCHIMIE', label: t('laboratory.catBiochemistry', 'Biochimie') },
    { key: 'IMMUNOLOGIE', label: t('laboratory.catImmunology', 'Immunologie / Sérologie') },
    { key: 'HORMONOLOGIE', label: t('laboratory.catHormonology', 'Hormonologie') },
    { key: 'MICROBIOLOGIE', label: t('laboratory.catMicrobiology', 'Microbiologie / Urines') },
  ];

  const filteredTests = useMemo(() => {
    return catalogue.filter((item) => {
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        (item.code && item.code.toLowerCase().includes(q))
      );
    });
  }, [catalogue, selectedCategory, searchQuery]);

  const generateFormattedText = (testIds: string[]) => {
    const selectedItems = catalogue.filter((item) => testIds.includes(item.id));
    const isAr = language === 'ar';

    if (selectedItems.length === 0) {
      if (isAr) {
        return `يرجى إجراء الفحوصات البيولوجية التالية للمريض(ة) ${patientName} (${patientAge} سنة) :\n\n(لم يتم تحديد أي تحليل اليوم)\n\nيُشترط الصيام عند الاقتضاء.`;
      }
      return `Prière d'effectuer pour le (la) patient(e) ${patientName} (${patientAge} ans) le bilan biologique suivant :\n\n(Aucune analyse sélectionnée ce jour)\n\nÀ jeun impératif le cas échéant.`;
    }

    const grouped: Record<string, LabAnalysisItem[]> = {};
    for (const item of selectedItems) {
      const cat = item.category;
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(item);
    }

    const catTitles: Record<string, string> = isAr
      ? {
          HEMATOLOGIE: 'أمراض الدم (HÉMATOLOGIE)',
          BIOCHIMIE: 'الكيمياء الحيوية (BIOCHIMIE)',
          IMMUNOLOGIE: 'المناعة والأمصال (IMMUNOLOGIE & SÉROLOGIE)',
          HORMONOLOGIE: 'الهرمونات (HORMONOLOGIE)',
          MICROBIOLOGIE: 'الأحياء الدقيقة والبول (MICROBIOLOGIE & URINES)',
          AUTRE: 'تحاليل أخرى (AUTRES ANALYSES)',
        }
      : {
          HEMATOLOGIE: 'HÉMATOLOGIE',
          BIOCHIMIE: 'BIOCHIMIE',
          IMMUNOLOGIE: 'IMMUNOLOGIE & SÉROLOGIE',
          HORMONOLOGIE: 'HORMONOLOGIE',
          MICROBIOLOGIE: 'MICROBIOLOGIE & URINES',
          AUTRE: 'AUTRES ANALYSES',
        };

    let text = isAr
      ? `يرجى إجراء الفحوصات البيولوجية التالية للمريض(ة) ${patientName} (${patientAge} سنة) :\n\n`
      : `Prière d'effectuer pour le (la) patient(e) ${patientName} (${patientAge} ans) le bilan biologique suivant :\n\n`;

    for (const [cat, items] of Object.entries(grouped)) {
      text += `--- ${catTitles[cat] || cat} ---\n`;
      for (const item of items) {
        const fasting = item.fastingRequired ? (isAr ? ' (صائم)' : ' (À jeun)') : '';
        text += `• ${item.name}${fasting}\n`;
      }
      text += '\n';
    }

    text += isAr
      ? `ملاحظة: الصيام إلزامي عند الاقتضاء.\nيرجى تسليم النتائج إلى العيادة الطبية للتفسير والمتابعة.`
      : `Remarque : Prélèvement à jeun le cas échéant.\nRésultats à transmettre au cabinet médical pour interprétation.`;

    return text;
  };

  const handleToggleTest = (testId: string) => {
    let next: string[];
    if (selectedTestIds.includes(testId)) {
      next = selectedTestIds.filter((id) => id !== testId);
    } else {
      next = [...selectedTestIds, testId];
    }
    onChangeSelectedTestIds(next);
    onGeneratedTextChange(generateFormattedText(next));
  };

  const handleApplyPanel = (panel: LabPanel) => {
    const set = new Set([...selectedTestIds, ...panel.testIds]);
    const next = Array.from(set);
    onChangeSelectedTestIds(next);
    onGeneratedTextChange(generateFormattedText(next));
  };

  const handleClearSelection = () => {
    onChangeSelectedTestIds([]);
    onGeneratedTextChange(generateFormattedText([]));
  };

  const handleSaveCustomPanel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPanelName.trim() || selectedTestIds.length === 0) return;

    const res = await StorageRepository.saveLabPanel({
      id: `panel-custom-${Date.now()}`,
      name: newPanelName.trim(),
      description: newPanelDescription.trim() || undefined,
      testIds: selectedTestIds,
      isDefault: false,
    });

    if (res.success) {
      setPanels(StorageRepository.getLabPanels());
      setIsNewPanelModalOpen(false);
      setNewPanelName('');
      setNewPanelDescription('');
    }
  };

  return (
    <div dir={dir} className="space-y-4 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/30 dark:bg-blue-950/20 p-4">
      {/* Top Banner & Quick Panels */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-blue-100 dark:border-blue-900/60 pb-3">
        <div>
          <span className="font-extrabold text-xs text-blue-950 dark:text-blue-100 block">
            {t('laboratory.title', "Catalogue d'analyses & Bilans prédéfinis")}
          </span>
          <span className="text-[11px] text-slate-500">
            {selectedTestIds.length} {t('laboratory.selectedCount', 'analyses sélectionnées')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {selectedTestIds.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setIsNewPanelModalOpen(true)}
                className="px-2.5 py-1.5 rounded-lg bg-blue-100 hover:bg-blue-200 dark:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>{t('laboratory.saveAsPanel', 'Mémoriser comme bilan')}</span>
              </button>
              <button
                type="button"
                onClick={handleClearSelection}
                className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold cursor-pointer"
              >
                {t('common.uncheckAll', 'Tout décocher')}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Reusable Predefined Panels */}
      <div>
        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 block mb-1.5">
          {t('laboratory.savedPanels', 'Appliquer un bilan standard en un clic')} :
        </span>
        <div className="flex items-center gap-1.5 flex-wrap">
          {panels.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handleApplyPanel(p)}
              className="px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 hover:bg-blue-50 text-xs font-bold flex items-center gap-1 shadow-2xs transition cursor-pointer"
            >
              <Plus className="w-3 h-3 text-blue-600" />
              <span>{p.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Filter and Search */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="sm:col-span-2 relative">
          <Search className="w-3.5 h-3.5 absolute start-3 top-2.5 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('laboratory.search', 'Rechercher une analyse ou un code...')}
            className="w-full ps-8 pe-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
          />
        </div>

        <select
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value as any)}
          className="px-3 py-1.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-xs font-semibold cursor-pointer"
        >
          {categories.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      {/* Multi-category Checklist */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-2 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
        {filteredTests.length === 0 ? (
          <div className="col-span-2 p-4 text-center text-slate-400 text-xs italic">
            {t('topbar.noResults', 'Aucune analyse trouvée pour votre recherche.')}
          </div>
        ) : (
          filteredTests.map((item) => {
            const isChecked = selectedTestIds.includes(item.id);
            return (
              <label
                key={item.id}
                className={`p-2 rounded-lg border text-xs flex items-center justify-between cursor-pointer transition select-none ${
                  isChecked
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100 font-bold'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2 truncate">
                  <input
                    type="checkbox"
                    checked={isChecked}
                    onChange={() => handleToggleTest(item.id)}
                    className="rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                  />
                  <span className="truncate">{item.name}</span>
                </div>
                {item.fastingRequired && (
                  <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold ms-1 shrink-0">
                    {t('laboratory.fastingNotice', 'À jeun')}
                  </span>
                )}
              </label>
            );
          })
        )}
      </div>

      {/* Modal to Save Custom Panel */}
      {isNewPanelModalOpen && (
        <div
          dir={dir}
          className="fixed inset-0 z-70 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-5 space-y-4 text-xs">
            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
              {t('laboratory.saveAsPanel', 'Enregistrer comme bilan type')}
            </h3>
            <p className="text-slate-500">
              {selectedTestIds.length} {t('laboratory.selectedCount', 'analyses sélectionnées')}
            </p>

            <form onSubmit={handleSaveCustomPanel} className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('laboratory.newPanelName', 'Nom du bilan type')} *
                </label>
                <input
                  type="text"
                  required
                  value={newPanelName}
                  onChange={(e) => setNewPanelName(e.target.value)}
                  placeholder={t('laboratory.newPanelName', 'Nom du bilan type...')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('laboratory.newPanelDesc', 'Description')} ({t('common.optional', 'Optionnel')})
                </label>
                <input
                  type="text"
                  value={newPanelDescription}
                  onChange={(e) => setNewPanelDescription(e.target.value)}
                  placeholder={t('laboratory.newPanelDesc', 'Description du bilan type...')}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsNewPanelModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  {t('common.cancel', 'Annuler')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  {t('common.save', 'Sauvegarder le bilan')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
