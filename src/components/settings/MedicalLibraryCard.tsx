import React, { useState } from 'react';
import {
  BookOpen,
  Plus,
  Edit2,
  Trash2,
  Copy,
  RotateCcw,
  Check,
  Search,
  Stethoscope,
  FileText,
  Activity,
  ShieldAlert,
  History,
  Layers,
  Sparkles,
} from 'lucide-react';
import {
  ClinicalTemplate,
  ClinicalTemplateCategory,
  LabAnalysisItem,
  LabPanel,
  LabCategory,
} from '../../types';
import { StorageRepository } from '../../services/storage';
import { PREDEFINED_HISTORY_TYPES } from '../../services/mockData';

export const MedicalLibraryCard: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'TEMPLATES' | 'LABS' | 'HISTORY_TYPES'>('TEMPLATES');

  // Clinical Templates State
  const [templates, setTemplates] = useState<ClinicalTemplate[]>(() =>
    StorageRepository.getClinicalTemplates()
  );
  const [selectedCategory, setSelectedCategory] = useState<ClinicalTemplateCategory | 'ALL'>('ALL');
  const [searchTemplate, setSearchTemplate] = useState('');
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [templateToEdit, setTemplateToEdit] = useState<ClinicalTemplate | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<ClinicalTemplateCategory>('EXAMEN_CLINIQUE');
  const [formContent, setFormContent] = useState('');

  // Lab Catalogue State
  const [labItems, setLabItems] = useState<LabAnalysisItem[]>(() =>
    StorageRepository.getLabCatalogue()
  );
  const [labPanels, setLabPanels] = useState<LabPanel[]>(() =>
    StorageRepository.getLabPanels()
  );
  const [searchLab, setSearchLab] = useState('');

  const refreshTemplates = () => {
    setTemplates(StorageRepository.getClinicalTemplates());
  };

  const refreshLabs = () => {
    setLabItems(StorageRepository.getLabCatalogue());
    setLabPanels(StorageRepository.getLabPanels());
  };

  const handleOpenNewTemplate = () => {
    setTemplateToEdit(null);
    setFormTitle('');
    setFormCategory('EXAMEN_CLINIQUE');
    setFormContent('');
    setIsEditModalOpen(true);
  };

  const handleOpenEditTemplate = (t: ClinicalTemplate) => {
    setTemplateToEdit(t);
    setFormTitle(t.title);
    setFormCategory(t.category);
    setFormContent(t.content);
    setIsEditModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim() || !formContent.trim()) return;

    await StorageRepository.saveClinicalTemplate({
      id: templateToEdit?.id,
      title: formTitle.trim(),
      category: formCategory,
      content: formContent.trim(),
    });

    setIsEditModalOpen(false);
    refreshTemplates();
  };

  const handleArchiveTemplate = async (id: string) => {
    if (window.confirm('Voulez-vous archiver ce modèle ?')) {
      await StorageRepository.archiveClinicalTemplate(id);
      refreshTemplates();
    }
  };

  const handleRestoreDefaults = async () => {
    if (window.confirm('Réinitialiser les modèles cliniques aux valeurs par défaut fournies ?')) {
      await StorageRepository.restoreDefaultClinicalTemplates();
      refreshTemplates();
    }
  };

  const filteredTemplates = templates.filter((t) => {
    if (selectedCategory !== 'ALL' && t.category !== selectedCategory) return false;
    if (!searchTemplate.trim()) return true;
    const q = searchTemplate.toLowerCase();
    return t.title.toLowerCase().includes(q) || t.content.toLowerCase().includes(q);
  });

  return (
    <div className="p-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-indigo-600" />
            <span>Bibliothèque médicale & Modèles de pratique</span>
          </h2>
          <p className="text-xs text-slate-500">
            Personnalisez vos modèles d'examen, de diagnostic, bilans biologiques et types d'antécédents
          </p>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === 'TEMPLATES' && (
            <>
              <button
                type="button"
                onClick={handleRestoreDefaults}
                className="px-3 py-1.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Modèles par défaut</span>
              </button>
              <button
                type="button"
                onClick={handleOpenNewTemplate}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Nouveau modèle</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2 text-xs">
        {[
          { key: 'TEMPLATES', label: 'Modèles cliniques & Examens' },
          { key: 'LABS', label: 'Catalogue des analyses & Bilans' },
          { key: 'HISTORY_TYPES', label: 'Types d\'antécédents & Allergies' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key as any)}
            className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
              activeTab === tab.key
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: CLINICAL TEMPLATES */}
      {activeTab === 'TEMPLATES' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="text"
                value={searchTemplate}
                onChange={(e) => setSearchTemplate(e.target.value)}
                placeholder="Filtrer les modèles..."
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-1">
              {[
                { key: 'ALL', label: 'Tous' },
                { key: 'EXAMEN_CLINIQUE', label: 'Examen clinique' },
                { key: 'DIAGNOSTIC', label: 'Diagnostic' },
                { key: 'COMPTE_RENDU', label: 'Compte rendu' },
              ].map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setSelectedCategory(c.key as any)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-xs cursor-pointer ${
                    selectedCategory === c.key
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredTemplates.map((t) => (
              <div
                key={t.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col justify-between space-y-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="font-extrabold text-xs text-slate-900 dark:text-white">
                      {t.title}
                    </h4>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 shrink-0">
                      {t.category}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 line-clamp-4 whitespace-pre-wrap font-mono">
                    {t.content}
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                  <button
                    type="button"
                    onClick={() => handleOpenEditTemplate(t)}
                    className="p-1.5 rounded-lg text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/50 cursor-pointer"
                    title="Modifier"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleArchiveTemplate(t.id)}
                    className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                    title="Archiver"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 2: LAB CATALOGUE & PANELS */}
      {activeTab === 'LABS' && (
        <div className="space-y-6">
          {/* Panels */}
          <div className="space-y-2">
            <h3 className="font-extrabold text-xs text-slate-900 dark:text-white">
              Bilans biologiques prédéfinis ({labPanels.length})
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {labPanels.map((p) => (
                <div
                  key={p.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5 text-xs"
                >
                  <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between">
                    <span>{p.name}</span>
                    <span className="text-[10px] text-blue-600 font-mono">
                      {p.testIds.length} test(s)
                    </span>
                  </div>
                  {p.description && (
                    <p className="text-[11px] text-slate-500">{p.description}</p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Test Catalogue */}
          <div className="space-y-2">
            <h3 className="font-extrabold text-xs text-slate-900 dark:text-white">
              Catalogue complet des analyses ({labItems.length})
            </h3>
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500 font-bold sticky top-0">
                  <tr>
                    <th className="py-2 px-3">Code</th>
                    <th className="py-2 px-3">Nom de l'analyse</th>
                    <th className="py-2 px-3">Catégorie</th>
                    <th className="py-2 px-3">Valeurs usuelles</th>
                    <th className="py-2 px-3">À jeun</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {labItems.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2 px-3 font-mono font-bold text-slate-900 dark:text-white">
                        {item.code || '—'}
                      </td>
                      <td className="py-2 px-3 font-semibold">{item.name}</td>
                      <td className="py-2 px-3 text-slate-500">{item.category}</td>
                      <td className="py-2 px-3 text-[11px] text-slate-500">{item.normalRange || '—'}</td>
                      <td className="py-2 px-3">
                        {item.fastingRequired ? (
                          <span className="text-amber-600 font-bold text-[10px]">Oui</span>
                        ) : (
                          <span className="text-slate-400 text-[10px]">Non</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PREDEFINED HISTORY TYPES */}
      {activeTab === 'HISTORY_TYPES' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {Object.entries(PREDEFINED_HISTORY_TYPES).map(([cat, list]) => (
            <div
              key={cat}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
            >
              <h4 className="font-extrabold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                {cat === 'ANTECEDENT'
                  ? 'Antécédents médicaux / chirurgicaux'
                  : cat === 'ALLERGIE'
                  ? 'Allergies & intolérances'
                  : cat === 'PATHOLOGIE'
                  ? 'Pathologies actives'
                  : 'Autres informations'} ({list.length})
              </h4>
              <div className="space-y-1 max-h-48 overflow-y-auto">
                {list.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 text-slate-700 dark:text-slate-300 flex items-center justify-between"
                  >
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Template Edit / Create Modal */}
      {isEditModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg p-5 space-y-4 text-xs">
            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
              {templateToEdit ? 'Modifier le modèle clinique' : 'Nouveau modèle clinique'}
            </h3>

            <form onSubmit={handleSaveTemplate} className="space-y-3">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Titre du modèle *
                </label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="ex: Examen cardiologique standard"
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-semibold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Catégorie *
                </label>
                <select
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value as any)}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                >
                  <option value="EXAMEN_CLINIQUE">Examen clinique</option>
                  <option value="DIAGNOSTIC">Diagnostic</option>
                  <option value="CONSULTATION">Consultation complète</option>
                  <option value="COMPTE_RENDU">Compte rendu</option>
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Contenu texte du modèle *
                </label>
                <textarea
                  rows={6}
                  required
                  value={formContent}
                  onChange={(e) => setFormContent(e.target.value)}
                  placeholder="Rédigez le texte médical par défaut..."
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-mono text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl font-semibold cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold cursor-pointer"
                >
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
