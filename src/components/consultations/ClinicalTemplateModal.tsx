import React, { useState } from 'react';
import {
  FileText,
  Search,
  Plus,
  Check,
  X,
  Stethoscope,
  Activity,
  Layers,
  Sparkles,
} from 'lucide-react';
import { ClinicalTemplate, ClinicalTemplateCategory } from '../../types';
import { StorageRepository } from '../../services/storage';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

interface ClinicalTemplateModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultCategory?: ClinicalTemplateCategory;
  onSelectTemplate: (content: string, mode: 'replace' | 'append') => void;
  currentText?: string;
}

export const ClinicalTemplateModal: React.FC<ClinicalTemplateModalProps> = ({
  isOpen,
  onClose,
  defaultCategory = 'EXAMEN_CLINIQUE',
  onSelectTemplate,
  currentText = '',
}) => {
  const { t, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const [selectedCategory, setSelectedCategory] = useState<ClinicalTemplateCategory | 'ALL'>(defaultCategory);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState<ClinicalTemplate | null>(null);
  const [insertionMode, setInsertionMode] = useState<'replace' | 'append'>('append');
  const [confirmingReplace, setConfirmingReplace] = useState(false);

  const canViewTemplates = hasPermission('clinical_templates.view');
  if (!isOpen || !canViewTemplates) return null;

  const allTemplates = StorageRepository.getClinicalTemplates();

  const filteredTemplates = allTemplates.filter((t) => {
    if (selectedCategory !== 'ALL' && t.category !== selectedCategory) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      t.title.toLowerCase().includes(q) ||
      t.content.toLowerCase().includes(q) ||
      (t.tags && t.tags.some((tag) => tag.toLowerCase().includes(q)))
    );
  });

  const categoryOptions: Array<{ key: ClinicalTemplateCategory | 'ALL'; label: string }> = [
    { key: 'ALL', label: t('templates.all') },
    { key: 'EXAMEN_CLINIQUE', label: t('templates.exam') },
    { key: 'DIAGNOSTIC', label: t('templates.diagnosis') },
    { key: 'CONSULTATION', label: t('templates.consultation') },
    { key: 'COMPTE_RENDU', label: t('templates.report') },
  ];

  const handleApply = () => {
    if (!selectedTemplate) return;

    if (insertionMode === 'replace' && currentText.trim().length > 0 && !confirmingReplace) {
      setConfirmingReplace(true);
      return;
    }

    setConfirmingReplace(false);
    onSelectTemplate(selectedTemplate.content, insertionMode);
    onClose();
  };

  return (
    <div dir={dir} className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-6 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-3xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-400">
              <Stethoscope className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
                {t('templates.title')}
              </h3>
              <p className="text-[11px] text-slate-500">
                {t('templates.subtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Search & Category Filter */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('templates.search')}
              className="w-full ps-9 pe-3 py-2 bg-slate-100 dark:bg-slate-800 border-0 rounded-xl text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 text-xs">
            {categoryOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setSelectedCategory(opt.key)}
                className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer shrink-0 ${
                  selectedCategory === opt.key
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Content Body: Left List, Right Preview */}
        <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800 min-h-0">
          {/* Template List */}
          <div className="overflow-y-auto p-3 space-y-2 max-h-[42vh] md:max-h-[50vh]">
            {filteredTemplates.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs italic">
                {t('common.noData')}
              </div>
            ) : (
              filteredTemplates.map((tpl) => {
                const isSelected = selectedTemplate?.id === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    onClick={() => setSelectedTemplate(tpl)}
                    className={`p-3 rounded-xl border text-start cursor-pointer transition ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="font-extrabold text-xs text-slate-900 dark:text-white flex items-center justify-between">
                      <span>{tpl.title}</span>
                      {tpl.isDefault && (
                        <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold">{t('common.standard', 'Standard')}</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                      {tpl.content}
                    </p>
                  </div>
                );
              })
            )}
          </div>

          {/* Template Preview */}
          <div className="p-4 flex flex-col justify-between overflow-y-auto max-h-[42vh] md:max-h-[50vh] bg-slate-50/50 dark:bg-slate-950/30">
            {selectedTemplate ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2">
                  <h4 className="font-extrabold text-xs text-slate-900 dark:text-white">
                    {selectedTemplate.title}
                  </h4>
                  <span className="text-[10px] uppercase font-bold text-slate-400">
                    {t('common.preview', 'Aperçu')}
                  </span>
                </div>

                <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed font-mono">
                  {selectedTemplate.content}
                </div>
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-8 text-slate-400 text-xs">
                <FileText className="w-8 h-8 mb-2 opacity-30" />
                {t('templates.search')}
              </div>
            )}
          </div>
        </div>

        {/* Footer with Insertion Mode (Replace vs Append) */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5 text-xs">
          {confirmingReplace && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <span className="font-semibold">{t('templates.confirmReplace')}</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmingReplace(false)}
                  className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 font-semibold cursor-pointer"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleApply}
                  className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer"
                >
                  {t('common.confirm', 'Confirmer')}
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="font-bold text-slate-700 dark:text-slate-300 text-xs">{t('templates.insertMode')} :</span>
              <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="radio"
                  name="insertionMode"
                  value="append"
                  checked={insertionMode === 'append'}
                  onChange={() => {
                    setInsertionMode('append');
                    setConfirmingReplace(false);
                  }}
                  className="text-blue-600"
                />
                <span>{t('templates.modeAppend')}</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="radio"
                  name="insertionMode"
                  value="replace"
                  checked={insertionMode === 'replace'}
                  onChange={() => {
                    setInsertionMode('replace');
                    setConfirmingReplace(false);
                  }}
                  className="text-blue-600"
                />
                <span>{t('templates.modeReplace')}</span>
              </label>
            </div>

            <div className="flex items-center gap-2 justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={!selectedTemplate}
                onClick={handleApply}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-bold cursor-pointer flex items-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{t('templates.apply')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
