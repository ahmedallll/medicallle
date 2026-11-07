/**
 * TechDesk DZ — Interactive Keyboard Shortcuts Help Modal
 * Clean, categorized visual directory of all available shortcuts.
 */

import React, { useState, useMemo } from 'react';
import {
  Keyboard,
  Layers,
  Truck,
  ShoppingCart,
  Package,
  Command,
  Info,
  CheckCircle2,
  X,
} from 'lucide-react';
import { Modal } from './Modal';
import { useTranslation } from '../../i18n/LanguageContext';
import { AUTHORITATIVE_SHORTCUTS, ShortcutCategory } from '../../services/shortcutRegistry';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { t, language } = useTranslation();
  const isAr = language === 'ar';
  const [activeTab, setActiveTab] = useState<'all' | 'nav' | 'purchases' | 'pos' | 'products'>('all');

  const categories = useMemo(() => {
    const navItems = AUTHORITATIVE_SHORTCUTS.filter((s) => s.category === 'navigation').map((s) => ({
      key: s.key,
      label: isAr && s.labelAr ? s.labelAr : t(s.labelKey, s.defaultLabel),
      desc: isAr && s.descAr ? s.descAr : t(s.descKey, s.defaultDesc),
    }));

    const purchasesItems = AUTHORITATIVE_SHORTCUTS.filter((s) => s.category === 'purchases').map((s) => ({
      key: s.key,
      label: isAr && s.labelAr ? s.labelAr : t(s.labelKey, s.defaultLabel),
      desc: isAr && s.descAr ? s.descAr : t(s.descKey, s.defaultDesc),
    }));

    const posItems = AUTHORITATIVE_SHORTCUTS.filter((s) => s.category === 'pos').map((s) => ({
      key: s.key,
      label: isAr && s.labelAr ? s.labelAr : t(s.labelKey, s.defaultLabel),
      desc: isAr && s.descAr ? s.descAr : t(s.descKey, s.defaultDesc),
    }));

    const productsItems = AUTHORITATIVE_SHORTCUTS.filter((s) => s.category === 'products').map((s) => ({
      key: s.key,
      label: isAr && s.labelAr ? s.labelAr : t(s.labelKey, s.defaultLabel),
      desc: isAr && s.descAr ? s.descAr : t(s.descKey, s.defaultDesc),
    }));

    return [
      {
        id: 'nav' as const,
        title: t('shortcuts.navCategory', 'Navigation Globale'),
        icon: Layers,
        color: 'blue',
        items: navItems,
      },
      {
        id: 'purchases' as const,
        title: t('shortcuts.purchasesCategory', 'Achats & Bons de Réception'),
        icon: Truck,
        color: 'teal',
        items: purchasesItems,
      },
      {
        id: 'pos' as const,
        title: t('shortcuts.posCategory', 'Caisse & Point de Vente'),
        icon: ShoppingCart,
        color: 'indigo',
        items: posItems,
      },
      {
        id: 'products' as const,
        title: t('shortcuts.productsCategory', 'Produits & Étiquettes'),
        icon: Package,
        color: 'amber',
        items: productsItems,
      },
    ];
  }, [t, isAr]);

  const visibleCategories =
    activeTab === 'all' ? categories : categories.filter((c) => c.id === activeTab);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={t('shortcuts.modalTitle', 'Raccourcis Clavier du Système')}
      subtitle={t('shortcuts.modalSubtitle', 'Guide complet des raccourcis clavier de TechDesk DZ pour une utilisation rapide')}
      maxWidth="3xl"
    >
      <div className="space-y-4 text-xs text-slate-800">
        {/* Category Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200">
          <button
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all cursor-pointer ${
              activeTab === 'all'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('common.all', 'Tous les raccourcis')}
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              onClick={() => setActiveTab(c.id as any)}
              className={`px-3 py-1.5 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer ${
                activeTab === c.id
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <c.icon className="w-3.5 h-3.5" />
              <span>{c.title}</span>
            </button>
          ))}
        </div>

        {/* Shortcuts List by Category */}
        <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
          {visibleCategories.map((cat) => (
            <div
              key={cat.id}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs"
            >
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2 font-bold text-slate-900 text-xs">
                  <cat.icon className="w-4 h-4 text-blue-600" />
                  <span>{cat.title}</span>
                </div>
                <span className="text-[11px] text-slate-500 font-mono">
                  {cat.items.length} {t('shortcuts.bindings', 'commandes')}
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {cat.items.map((item, idx) => (
                  <div
                    key={idx}
                    className="p-2.5 px-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold text-slate-900 text-xs">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate mt-0.5">
                        {item.desc}
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1">
                      {item.key.split('+').map((part, pIdx) => (
                        <React.Fragment key={pIdx}>
                          {pIdx > 0 && <span className="text-slate-400 font-bold text-xs">+</span>}
                          <kbd className="inline-flex items-center justify-center min-w-[28px] px-2 py-1 bg-slate-900 text-cyan-300 font-mono font-bold text-[11px] rounded-md border border-slate-700 shadow-xs">
                            {part}
                          </kbd>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* Informative Conflict Resolution Card */}
        <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl flex items-start gap-2.5 text-[11px] text-blue-900">
          <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-bold">
              {t('shortcuts.noteTitle', 'Règle des Raccourcis TechDesk DZ :')}
            </p>
            <ul className="list-disc list-inside text-blue-800 space-y-0.5">
              <li>
                <strong>Navigation Globale</strong> : utilise les touches de fonction directes (<strong>F1</strong> à <strong>F12</strong>) pour changer de module.
              </li>
              <li>
                <strong>Actions Contextuelles</strong> : utilisent la combinaison <strong>Ctrl + Touche de fonction</strong> (ex. <strong>Ctrl+F3</strong> pour rechercher un produit dans la Caisse, tandis que <strong>F3</strong> ouvre le catalogue Produits).
              </li>
              <li>
                <strong>Ctrl+C</strong> : préserve la copie standard du texte lorsqu'une sélection est active (utilisez <strong>Alt+C</strong> pour la Caisse/Dépenses).
              </li>
              <li>
                Les actions de suppression (<strong>Ctrl+Suppr</strong>) demandent systématiquement une confirmation sécurisée.
              </li>
            </ul>
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs transition-all shadow-xs"
          >
            {t('common.close', 'Fermer')}
          </button>
        </div>
      </div>
    </Modal>
  );
};
