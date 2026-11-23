/**
 * MediFlow DZ — Interactive Keyboard Shortcuts Help Modal (F1)
 * Clean, categorized visual directory of all medical shortcuts with live search and customization link.
 */

import React, { useState, useMemo } from 'react';
import {
  Keyboard,
  Layers,
  Sparkles,
  Search,
  Settings as SettingsIcon,
  Info,
  CheckCircle2,
  X,
  Stethoscope,
  Command,
  FileSignature,
} from 'lucide-react';
import { Modal } from './Modal';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { AUTHORITATIVE_SHORTCUTS, shortcutRegistry, isShortcutAllowedForActor } from '../../services/shortcutRegistry';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSettingsShortcuts?: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
  onOpenSettingsShortcuts,
}) => {
  const { t, language, dir } = useTranslation();
  const { actor, hasPermission } = useAuth();
  const isAr = language === 'ar';
  const canOpenSettings = hasPermission('settings.view');

  const [searchFilter, setSearchFilter] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'navigation' | 'actions' | 'general'>('all');

  const categories = useMemo(() => {
    return [
      {
        id: 'navigation' as const,
        title: isAr ? 'التنقل بين الوحدات' : 'Navigation Globale',
        icon: Layers,
        color: 'blue',
      },
      {
        id: 'actions' as const,
        title: isAr ? 'إجراءات وإنشاء سريع' : 'Actions Médicales Rapides',
        icon: Stethoscope,
        color: 'teal',
      },
      {
        id: 'general' as const,
        title: isAr ? 'عام والتحكم' : 'Commandes Générales & Système',
        icon: Command,
        color: 'indigo',
      },
    ];
  }, [isAr]);

  const allItems = useMemo(() => {
    return AUTHORITATIVE_SHORTCUTS.filter((s) => isShortcutAllowedForActor(s.id, actor)).map((s) => {
      const effectiveKey = shortcutRegistry.getEffectiveKey(s.id);
      const isDisabled = shortcutRegistry.isShortcutDisabled(s.id);

      return {
        id: s.id,
        key: effectiveKey,
        defaultKey: s.defaultKey,
        category: s.category,
        context: s.context,
        label: isAr && s.labelAr ? s.labelAr : t(s.labelKey, s.defaultLabel),
        desc: isAr && s.descAr ? s.descAr : t(s.descKey, s.defaultDesc),
        isDisabled,
      };
    });
  }, [t, isAr, actor]);

  const filteredItems = useMemo(() => {
    let result = allItems;

    if (activeTab !== 'all') {
      result = result.filter((item) => item.category === activeTab);
    }

    if (searchFilter.trim()) {
      const query = searchFilter.toLowerCase().trim();
      result = result.filter(
        (item) =>
          item.label.toLowerCase().includes(query) ||
          item.desc.toLowerCase().includes(query) ||
          item.key.toLowerCase().includes(query) ||
          item.context.toLowerCase().includes(query)
      );
    }

    return result;
  }, [allItems, activeTab, searchFilter]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isAr ? 'دليل اختصارات لوحة المفاتيح' : 'Raccourcis Clavier du Cabinet'}
      subtitle={
        isAr
          ? 'دليل سريع لجميع الاختصارات لتسريع إدارة العيادة والملفات الطبية'
          : 'Guide complet des raccourcis MediFlow DZ pour une navigation ultra-rapide sans souris'
      }
      maxWidth="3xl"
    >
      <div dir={dir} className="space-y-4 text-xs text-slate-800 dark:text-slate-200">
        {/* Search & Tabs Header */}
        <div className="flex flex-col sm:flex-row items-center gap-2 justify-between">
          {/* Category Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {isAr ? 'الكل' : 'Tous'} ({allItems.length})
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveTab(c.id)}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer ${
                  activeTab === c.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs border border-slate-200 dark:border-slate-700'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <c.icon className="w-3.5 h-3.5" />
                <span>{c.title}</span>
              </button>
            ))}
          </div>

          {/* Search Filter */}
          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 absolute start-2.5 top-2.5 text-slate-400 dark:text-slate-500 pointer-events-none" />
            <input
              type="text"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder={isAr ? 'تصفية الاختصارات...' : 'Filtrer les raccourcis...'}
              className="w-full ps-8 pe-3 py-1.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>

        {/* Shortcuts List */}
        <div className="space-y-2 max-h-[55vh] overflow-y-auto pe-1">
          {filteredItems.length === 0 ? (
            <div className="p-8 text-center text-slate-400 dark:text-slate-500">
              {isAr ? 'لا يوجد أي اختصار مطابق' : 'Aucun raccourci ne correspond à votre recherche.'}
            </div>
          ) : (
            filteredItems.map((item) => (
              <div
                key={item.id}
                className={`p-2.5 px-3.5 rounded-xl border flex items-center justify-between gap-3 transition-colors ${
                  item.isDisabled
                    ? 'bg-slate-50 dark:bg-slate-900/40 border-slate-200/60 dark:border-slate-800 opacity-60'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-blue-300 dark:hover:border-blue-700 shadow-xs'
                }`}
              >
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                      {item.label}
                    </span>
                    {item.context !== 'global' && item.context !== 'modal' && (
                      <span className="text-[10px] uppercase font-mono px-1.5 py-0.2 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded">
                        {item.context}
                      </span>
                    )}
                    {item.isDisabled && (
                      <span className="text-[10px] px-1.5 py-0.2 bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 rounded font-semibold">
                        {isAr ? 'معطل' : 'Désactivé'}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {item.desc}
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-1">
                  {item.key.split('+').map((part, pIdx) => (
                    <React.Fragment key={pIdx}>
                      {pIdx > 0 && <span className="text-slate-400 font-bold text-xs">+</span>}
                      <kbd className="inline-flex items-center justify-center min-w-[28px] px-2 py-1 bg-slate-900 dark:bg-slate-800 text-cyan-300 font-mono font-bold text-[11px] rounded-md border border-slate-700 shadow-xs">
                        {part}
                      </kbd>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Safety Note & Rules */}
        <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/80 rounded-xl flex items-start gap-2.5 text-[11px] text-blue-900 dark:text-blue-200">
          <Info className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              {isAr ? 'قواعد الأمان وحماية البيانات الطبية :' : 'Règles de sécurité et ergonomie médicale :'}
            </p>
            <ul className="list-disc list-inside text-blue-800 dark:text-blue-300 space-y-0.5">
              <li>
                <strong>{isAr ? 'حماية الكتابة' : 'Saisie protégée'}</strong> :{' '}
                {isAr
                  ? 'لا يتم تفعيل اختصارات التنقل أثناء الكتابة داخل حقول النصوص، الوصفات أو استمارات المرضى.'
                  : 'Les raccourcis de navigation ne se déclenchent pas pendant que vous écrivez dans un champ de texte ou une ordonnance.'}
              </li>
              <li>
                <strong>{isAr ? 'عزل النوافذ' : 'Isolation des fenêtres'}</strong> :{' '}
                {isAr
                  ? 'عند فتح نافذة منبثقة، يتم حظر اختصارات الشاشات الخلفية تلقائياً، ويعمل مفتاح Escape للإغلاق بأمان.'
                  : 'Lorsqu\'un dialogue est ouvert, les raccourcis d\'arrière-plan sont bloqués et Escape ferme la boîte.'}
              </li>
              <li>
                <strong>{isAr ? 'حفظ النسخ واللصق' : 'Copie préservée'}</strong> :{' '}
                {isAr
                  ? 'يتم الحفاظ على النسخ الافتراضي للنصوص عبر Ctrl+C بشكل طبيعي.'
                  : 'Ctrl+C préserve la copie standard du texte lorsqu\'une sélection est active.'}
              </li>
            </ul>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
          {onOpenSettingsShortcuts && canOpenSettings ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettingsShortcuts();
              }}
              className="text-xs font-semibold text-blue-600 dark:text-cyan-400 hover:underline flex items-center gap-1.5 cursor-pointer"
            >
              <SettingsIcon className="w-3.5 h-3.5" />
              <span>{isAr ? 'تخصيص المفاتيح في الإعدادات ←' : 'Personnaliser les raccourcis dans les Paramètres →'}</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl font-bold text-xs transition-all shadow-xs cursor-pointer"
          >
            {isAr ? 'إغلاق' : 'Fermer (Échap)'}
          </button>
        </div>
      </div>
    </Modal>
  );
};
