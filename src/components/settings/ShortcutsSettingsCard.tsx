/**
 * MediFlow DZ — Shortcuts Customization Settings Card
 * Allows doctors and clinic staff to view, customize, test, disable, and restore default keyboard shortcuts.
 * Includes live combination recording, duplicate detection, and browser reservation safety checks.
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Keyboard,
  Search,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  Layers,
  Stethoscope,
  Command,
  Info,
  Edit2,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AUTHORITATIVE_SHORTCUTS,
  shortcutRegistry,
  ShortcutCategory,
  isActionAllowedForActor,
} from '../../services/shortcutRegistry';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';

export const ShortcutsSettingsCard: React.FC = () => {
  const { t, language, dir } = useTranslation();
  const { role, permissions, hasPermission } = useAuth();
  const canEditSettings = hasPermission('settings.edit');
  const isAr = language === 'ar';

  const [searchFilter, setSearchFilter] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | ShortcutCategory>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [recordedKey, setRecordedKey] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [, setRefreshKey] = useState(0);

  const recorderRef = useRef<HTMLDivElement>(null);

  // Subscribe to changes from the registry
  useEffect(() => {
    const unsub = shortcutRegistry.subscribe(() => {
      setRefreshKey((k) => k + 1);
    });
    return unsub;
  }, []);

  const categories = useMemo(() => {
    return [
      {
        id: 'navigation' as const,
        title: isAr ? 'التنقل بين الشاشات' : 'Navigation Globale',
        icon: Layers,
      },
      {
        id: 'actions' as const,
        title: isAr ? 'إجراءات وإنشاء سريع' : 'Actions Médicales Rapides',
        icon: Stethoscope,
      },
      {
        id: 'general' as const,
        title: isAr ? 'عام ونظام' : 'Commandes Générales & Système',
        icon: Command,
      },
    ];
  }, [isAr]);

  const shortcutsList = useMemo(() => {
    const actor = { role, permissions };
    return AUTHORITATIVE_SHORTCUTS.filter((auth) => isActionAllowedForActor(auth.id, actor)).map((auth) => {
      const effectiveKey = shortcutRegistry.getEffectiveKey(auth.id);
      const isCustomized = effectiveKey !== auth.defaultKey;
      const isDisabled = shortcutRegistry.isShortcutDisabled(auth.id);

      return {
        ...auth,
        effectiveKey,
        isCustomized,
        isDisabled,
        label: isAr && auth.labelAr ? auth.labelAr : t(auth.labelKey, auth.defaultLabel),
        desc: isAr && auth.descAr ? auth.descAr : t(auth.descKey, auth.defaultDesc),
      };
    });
  }, [t, isAr, role, permissions]);

  const filteredShortcuts = useMemo(() => {
    let list = shortcutsList;

    if (activeCategory !== 'all') {
      list = list.filter((s) => s.category === activeCategory);
    }

    if (searchFilter.trim()) {
      const q = searchFilter.toLowerCase().trim();
      list = list.filter(
        (s) =>
          s.label.toLowerCase().includes(q) ||
          s.desc.toLowerCase().includes(q) ||
          s.effectiveKey.toLowerCase().includes(q) ||
          s.defaultKey.toLowerCase().includes(q)
      );
    }

    return list;
  }, [shortcutsList, activeCategory, searchFilter]);

  // Handle Key Recording when editing
  const handleRecordKeyDown = (e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (e.key === 'Escape') {
      setEditingId(null);
      setRecordedKey('');
      setValidationError(null);
      return;
    }

    // Ignore standalone modifier presses
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
      return;
    }

    const parts: string[] = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    if (e.shiftKey) parts.push('Shift');

    let keyName = e.key;
    if (keyName === ' ') keyName = 'Space';
    else if (keyName.length === 1) keyName = keyName.toUpperCase();

    parts.push(keyName);
    const candidate = parts.join('+');

    setRecordedKey(candidate);

    if (editingId) {
      const validation = shortcutRegistry.validateCustomKey(editingId, candidate, isAr ? 'ar' : 'fr');
      if (!validation.valid) {
        setValidationError(validation.reason || (isAr ? 'توليفة غير صالحة' : 'Combinaison non valide'));
      } else {
        setValidationError(null);
      }
    }
  };

  const handleApplyCustomKey = (id: string) => {
    if (!recordedKey) return;
    const res = shortcutRegistry.setCustomShortcut(id, recordedKey, isAr ? 'ar' : 'fr');
    if (!res.success) {
      setValidationError(res.error || (isAr ? 'حدث خطأ أثناء الحفظ' : "Erreur lors de l'enregistrement"));
    } else {
      setEditingId(null);
      setRecordedKey('');
      setValidationError(null);
      setSaveFeedback(
        isAr ? `تم تحديث الاختصار: ${recordedKey}` : `Raccourci mis à jour : ${recordedKey}`
      );
      setTimeout(() => setSaveFeedback(null), 3000);
    }
  };

  const handleRestoreDefault = (id: string) => {
    const auth = AUTHORITATIVE_SHORTCUTS.find((s) => s.id === id);
    if (auth) {
      shortcutRegistry.setCustomShortcut(id, auth.defaultKey, isAr ? 'ar' : 'fr');
      setSaveFeedback(
        isAr ? `تمت استعادة الاختصار الافتراضي (${auth.defaultKey})` : `Raccourci par défaut rétabli (${auth.defaultKey})`
      );
      setTimeout(() => setSaveFeedback(null), 3000);
    }
  };

  const handleToggleDisabled = (id: string) => {
    const enabled = shortcutRegistry.toggleShortcutDisabled(id);
    setSaveFeedback(
      enabled
        ? isAr
          ? 'تم تفعيل الاختصار'
          : 'Raccourci activé'
        : isAr
        ? 'تم تعطيل الاختصار'
        : 'Raccourci désactivé'
    );
    setTimeout(() => setSaveFeedback(null), 2500);
  };

  const handleRestoreAllDefaults = () => {
    if (
      window.confirm(
        isAr
          ? 'هل أنت متأكد من استعادة كافة الاختصارات إلى القيم الافتراضية للمصنع؟'
          : 'Voulez-vous vraiment rétablir toutes les combinaisons de raccourcis par défaut de MediFlow DZ ?'
      )
    ) {
      shortcutRegistry.resetToDefaults();
      setEditingId(null);
      setRecordedKey('');
      setValidationError(null);
      setSaveFeedback(
        isAr ? 'تمت استعادة كافة الاختصارات الافتراضية' : 'Tous les raccourcis ont été réinitialisés aux valeurs d\'origine.'
      );
      setTimeout(() => setSaveFeedback(null), 3000);
    }
  };

  return (
    <div dir={dir} className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs space-y-6">
      {/* Header and Global Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80 pb-5">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Keyboard className="w-5 h-5 text-blue-600 dark:text-cyan-400" />
            <span>{isAr ? 'تخصيص اختصارات لوحة المفاتيح' : 'Configuration des Raccourcis Clavier'}</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isAr
              ? 'تعديل أو تعطيل أو استعادة اختصارات التنقل والإجراءات السريعة في العيادة'
              : 'Consultez, modifiez ou désactivez les combinaisons de touches selon vos habitudes de travail'}
          </p>
        </div>

        {canEditSettings && (
          <button
            type="button"
            onClick={handleRestoreAllDefaults}
            className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-200 dark:border-slate-700 shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isAr ? 'استعادة الإعدادات الافتراضية' : 'Rétablir les valeurs par défaut'}</span>
          </button>
        )}
      </div>

      {/* Notifications */}
      {saveFeedback && (
        <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2 text-emerald-700 dark:text-emerald-300 text-xs font-semibold animate-fade-in">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{saveFeedback}</span>
        </div>
      )}

      {/* Controls: Search and Categories */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        {/* Category Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveCategory('all')}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer ${
              activeCategory === 'all'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs border border-slate-200 dark:border-slate-700'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {isAr ? 'الكل' : 'Tous'} ({shortcutsList.length})
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setActiveCategory(c.id)}
              className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer ${
                activeCategory === c.id
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs border border-slate-200 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <c.icon className="w-3.5 h-3.5" />
              <span>{c.title}</span>
            </button>
          ))}
        </div>

        {/* Live Filter */}
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 absolute start-3 top-2.5 text-slate-400 dark:text-slate-500 pointer-events-none" />
          <input
            type="text"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder={isAr ? 'بحث عن اختصار...' : 'Rechercher un raccourci...'}
            className="w-full ps-9 pe-3 py-1.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Shortcuts Table / Card List */}
      <div className="space-y-3">
        {filteredShortcuts.map((sc) => {
          const isEditing = editingId === sc.id;

          return (
            <div
              key={sc.id}
              className={`p-4 rounded-xl border transition-all ${
                sc.isDisabled
                  ? 'bg-slate-50/60 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 opacity-60'
                  : isEditing
                  ? 'bg-blue-50/60 dark:bg-blue-950/30 border-blue-400 dark:border-blue-600 shadow-sm'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {/* Left: Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-xs text-slate-900 dark:text-slate-100">
                      {sc.label}
                    </span>
                    <span className="text-[10px] uppercase font-mono px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded">
                      {sc.context}
                    </span>
                    {sc.isCustomized && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 rounded font-semibold">
                        {isAr ? 'مخصص' : 'Personnalisé'}
                      </span>
                    )}
                    {sc.isDisabled && (
                      <span className="text-[10px] px-1.5 py-0.5 bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 rounded font-semibold">
                        {isAr ? 'معطل' : 'Désactivé'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    {sc.desc}
                  </p>
                </div>

                {/* Right: Key Badge & Actions */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {!isEditing && (
                    <div className="flex items-center gap-1">
                      {sc.effectiveKey.split('+').map((part, pIdx) => (
                        <React.Fragment key={pIdx}>
                          {pIdx > 0 && <span className="text-slate-400 font-bold text-xs">+</span>}
                          <kbd className="inline-flex items-center justify-center min-w-[28px] px-2 py-1 bg-slate-900 dark:bg-slate-800 text-cyan-300 font-mono font-bold text-xs rounded-md border border-slate-700 shadow-xs">
                            {part}
                          </kbd>
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  {/* Edit Button */}
                  {!isEditing && canEditSettings ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(sc.id);
                          setRecordedKey('');
                          setValidationError(null);
                        }}
                        className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-400 rounded-lg transition-colors cursor-pointer"
                        title={isAr ? 'تعديل الاختصار' : 'Modifier la combinaison'}
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>

                      {/* Restore single default button if customized */}
                      {sc.isCustomized && (
                        <button
                          type="button"
                          onClick={() => handleRestoreDefault(sc.id)}
                          className="p-1.5 hover:bg-amber-100 dark:hover:bg-amber-950/50 text-amber-600 rounded-lg transition-colors cursor-pointer"
                          title={isAr ? 'استعادة الافتراضي' : `Rétablir ${sc.defaultKey}`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Enable / Disable toggle */}
                      <button
                        type="button"
                        onClick={() => handleToggleDisabled(sc.id)}
                        className={`text-[11px] px-2 py-1 rounded-lg font-semibold transition-colors cursor-pointer ${
                          sc.isDisabled
                            ? 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-emerald-100 hover:text-emerald-700'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-rose-100 hover:text-rose-700'
                        }`}
                      >
                        {sc.isDisabled
                          ? isAr
                            ? 'تفعيل'
                            : 'Activer'
                          : isAr
                          ? 'تعطيل'
                          : 'Désactiver'}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>

              {/* In-Place Interactive Key Recorder */}
              {isEditing && (
                <div
                  ref={recorderRef}
                  tabIndex={0}
                  onKeyDown={handleRecordKeyDown}
                  className="mt-3 p-3 bg-white dark:bg-slate-900 border border-blue-400 dark:border-blue-600 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                        {isAr ? 'اضغط على التوليفة الجديدة :' : 'Appuyez sur la nouvelle combinaison :'}
                      </span>
                      <div className="min-w-[120px] px-3 py-1 bg-slate-950 text-cyan-300 font-mono font-bold text-xs rounded-lg text-center border border-slate-700 shadow-inner">
                        {recordedKey || (isAr ? 'انتظار الضغط...' : 'En attente...')}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!recordedKey || Boolean(validationError)}
                        onClick={() => handleApplyCustomKey(sc.id)}
                        className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 disabled:text-slate-500 text-white font-bold text-xs rounded-lg transition-all shadow-xs cursor-pointer"
                      >
                        {isAr ? 'تطبيق وحفظ' : 'Valider'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setRecordedKey('');
                          setValidationError(null);
                        }}
                        className="px-2.5 py-1.5 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs rounded-lg transition-colors cursor-pointer"
                      >
                        {isAr ? 'إلغاء' : 'Annuler (Échap)'}
                      </button>
                    </div>
                  </div>

                  {/* Conflict / Validation Error Alert */}
                  {validationError && (
                    <div className="mt-2 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1.5 font-medium">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{validationError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Safety Notice Card */}
      <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-2 text-xs text-slate-600 dark:text-slate-400">
        <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-slate-200">
          <Info className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
          <span>{isAr ? 'معايير حماية النظام والمستعرض :' : 'Protection et conformité du système :'}</span>
        </div>
        <ul className="list-disc list-inside space-y-1 text-[11px]">
          <li>
            {isAr
              ? 'يتم رفض الاختصارات المحجوزة للمستعرض (مثل Ctrl+W لإغلاق التبويب، أو Ctrl+R لإعادة التحميل، أو Ctrl+N لفتح نافذة جديدة) تلقائياً لتفادي فقدان البيانات الطبية.'
              : 'Les raccourcis réservés au navigateur (ex: Ctrl+W pour fermer l\'onglet, Ctrl+R pour recharger, Ctrl+N pour nouvelle fenêtre) sont automatiquement rejetés pour prévenir toute perte de données.'}
          </li>
          <li>
            {isAr
              ? 'لا يمكن تعيين نفس التوليفة لإجراءين متعارضين في نفس السياق.'
              : 'Une même combinaison de touches ne peut pas être assignée à deux actions simultanées dans le même contexte.'}
          </li>
        </ul>
      </div>
    </div>
  );
};
