/**
 * TechDesk DZ — Centralized Authoritative Keyboard Shortcut Registry & Engine
 * High-performance, context-aware keyboard shortcut manager with scope priority,
 * modal isolation safety, input element protection, and reactive subscription.
 */

export type ShortcutCategory = 'navigation' | 'purchases' | 'pos' | 'products' | 'sales' | 'general';

export type ActiveContext =
  | 'global'
  | 'dashboard'
  | 'pos'
  | 'products'
  | 'sales'
  | 'purchases'
  | 'customers'
  | 'suppliers'
  | 'receivables'
  | 'sav'
  | 'expenses_cash'
  | 'reports'
  | 'settings'
  | 'modal';

export interface ShortcutDefinition {
  id: string;
  key: string; // e.g. 'F1', 'F2', 'F3', 'Ctrl+F1', 'Ctrl+K', 'Ctrl+Suppr', 'Space', 'Backspace', 'Enter', 'Escape', 'Alt+C', 'Alt+P', '?'
  label: string; // French label
  labelAr?: string; // Arabic label
  category: ShortcutCategory;
  action: (e?: KeyboardEvent) => void;
  context?: ActiveContext;
  description?: string; // French description
  descriptionAr?: string; // Arabic description
  allowInInput?: boolean;
  disabled?: boolean;
  requiresSelection?: boolean;
}

export interface AuthoritativeShortcut {
  id: string;
  key: string;
  category: ShortcutCategory;
  context: ActiveContext;
  labelKey: string;
  defaultLabel: string;
  descKey: string;
  defaultDesc: string;
  labelAr: string;
  descAr: string;
  allowInInput?: boolean;
}

/**
 * Single authoritative source of truth for all supported keyboard shortcuts in TechDesk DZ.
 * Guaranteed to match actual handlers, button tooltips, and help modal documentation.
 */
export const AUTHORITATIVE_SHORTCUTS: AuthoritativeShortcut[] = [
  // --- 1. Global Navigation Shortcuts ---
  {
    id: 'global-f1',
    key: 'F1',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.purchases',
    defaultLabel: 'Achats et stocks',
    descKey: 'shortcuts.desc.f1',
    defaultDesc: 'Accéder au module Achats & Bons de réception',
    labelAr: 'المشتريات والمخزون',
    descAr: 'الوصول إلى وحدة المشتريات وسندات الاستلام',
  },
  {
    id: 'global-f2',
    key: 'F2',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.pos',
    defaultLabel: 'Caisse / Nouvelle vente',
    descKey: 'shortcuts.desc.f2',
    defaultDesc: 'Ouvrir le Point de Vente (POS)',
    labelAr: 'نقطة البيع / بيع جديد',
    descAr: 'فتح شاشة نقطة البيع للمبيعات المباشرة',
  },
  {
    id: 'global-f3',
    key: 'F3',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.products',
    defaultLabel: 'Produits et stock',
    descKey: 'shortcuts.desc.f3',
    defaultDesc: 'Consulter le catalogue des produits et stock',
    labelAr: 'المنتجات والمخزون',
    descAr: 'استعراض دليل المنتجات وحالة المخزون',
  },
  {
    id: 'global-f4',
    key: 'F4',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.suppliers',
    defaultLabel: 'Fournisseurs',
    descKey: 'shortcuts.desc.f4',
    defaultDesc: 'Liste des fournisseurs et leurs coordonnées',
    labelAr: 'الموردون',
    descAr: 'قائمة الموردين وبيانات الاتصال',
  },
  {
    id: 'global-f5',
    key: 'F5',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.customers',
    defaultLabel: 'Clients',
    descKey: 'shortcuts.desc.f5',
    defaultDesc: 'Répertoire des clients et comptes',
    labelAr: 'الزبائن',
    descAr: 'دليل الزبائن وتفاصيل الحسابات',
  },
  {
    id: 'global-f6',
    key: 'F6',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.deliveries',
    defaultLabel: 'Livraisons & Expéditions',
    descKey: 'shortcuts.desc.f6',
    defaultDesc: 'Accéder au suivi des livraisons, expéditions et encaissements COD',
    labelAr: 'التوصيل والشحن',
    descAr: 'الوصول إلى إدارة الشحنات وتتبع التوصيل والتحصيل عند الاستلام',
  },
  {
    id: 'global-f7',
    key: 'F7',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.receivables',
    defaultLabel: 'Dettes et crédits',
    descKey: 'shortcuts.desc.f7',
    defaultDesc: 'Créances et suivi des dettes clients',
    labelAr: 'الديون والمستحقات',
    descAr: 'متابعة الديون ومستحقات الزبائن',
  },
  {
    id: 'global-f9',
    key: 'F9',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.sales',
    defaultLabel: 'Ventes',
    descKey: 'shortcuts.desc.f9',
    defaultDesc: 'Journal des ventes et historique des factures',
    labelAr: 'سجل المبيعات',
    descAr: 'سجل المبيعات والفواتير الصادرة',
  },
  {
    id: 'global-altc',
    key: 'Alt+C',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.expenses_cash',
    defaultLabel: 'Dépenses et caisse',
    descKey: 'shortcuts.desc.altc',
    defaultDesc: 'Frais, charges et suivi de trésorerie (ou Ctrl+C hors sélection)',
    labelAr: 'المصاريف والصندوق',
    descAr: 'إدارة النفقات وتتبع حركة السيولة النقدية',
  },
  {
    id: 'global-altp',
    key: 'Alt+P',
    category: 'navigation',
    context: 'global',
    labelKey: 'shortcuts.losses',
    defaultLabel: 'Pertes & Ajustements de stock',
    descKey: 'shortcuts.desc.altp',
    defaultDesc: 'Ajustement de stock / Dépréciation (évite conflit Ctrl+P impression)',
    labelAr: 'الخسائر وتعديل المخزون',
    descAr: 'تسجيل تعديل المخزون أو التلف بدون تعارض مع الطباعة',
  },
  {
    id: 'global-f10',
    key: 'F10',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.reports',
    defaultLabel: 'Statistiques & Bilan',
    descKey: 'shortcuts.desc.f10',
    defaultDesc: 'Bilan d\'activité et analyse financière',
    labelAr: 'الإحصائيات والتقارير',
    descAr: 'التقارير المالية والتحليلات الإحصائية للمتجر',
  },
  {
    id: 'global-f12',
    key: 'F12',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.settings',
    defaultLabel: 'Paramètres',
    descKey: 'shortcuts.desc.f12',
    defaultDesc: 'Configuration du magasin, sauvegardes et imprimantes',
    labelAr: 'الإعدادات',
    descAr: 'إعدادات المتجر والنسخ الاحتياطي والطابعات',
  },
  {
    id: 'global-help',
    key: '?',
    category: 'general',
    context: 'global',
    labelKey: 'shortcuts.helpTooltip',
    defaultLabel: 'Aide Raccourcis',
    descKey: 'shortcuts.desc.help',
    defaultDesc: 'Afficher le guide complet des raccourcis clavier',
    labelAr: 'دليل الاختصارات',
    descAr: 'عرض دليل اختصارات لوحة المفاتيح التفاعلي',
    allowInInput: false,
  },

  // --- 2. Purchases Contextual Shortcuts ---
  {
    id: 'purchases-f1',
    key: 'Ctrl+F1',
    category: 'purchases',
    context: 'purchases',
    labelKey: 'purchases.newPurchase',
    defaultLabel: 'Nouveau bon',
    descKey: 'shortcuts.desc.p_f1',
    defaultDesc: 'Créer un nouveau bon d\'achat / réception',
    labelAr: 'سند شراء جديد',
    descAr: 'إنشاء سند شراء جديد واستلام بضاعة',
  },
  {
    id: 'purchases-f2',
    key: 'Ctrl+F2',
    category: 'purchases',
    context: 'purchases',
    labelKey: 'purchases.closeOrder',
    defaultLabel: 'Fermer le dialogue',
    descKey: 'shortcuts.desc.p_f2',
    defaultDesc: 'Fermer le dialogue ou la fenêtre en cours',
    labelAr: 'إغلاق النافذة',
    descAr: 'إغلاق نافذة السند المفتوحة حالياً',
  },
  {
    id: 'purchases-f3',
    key: 'Ctrl+F3',
    category: 'purchases',
    context: 'purchases',
    labelKey: 'common.print',
    defaultLabel: 'Imprimer le bon sélectionné',
    descKey: 'shortcuts.desc.p_f3',
    defaultDesc: 'Imprimer le bon de réception de la ligne sélectionnée',
    labelAr: 'طباعة السند المحدد',
    descAr: 'طباعة سند الشراء للسطر المحدد في الجدول',
  },
  {
    id: 'purchases-f5',
    key: 'Ctrl+F5',
    category: 'purchases',
    context: 'purchases',
    labelKey: 'shortcuts.refreshOrder',
    defaultLabel: 'Actualiser la liste',
    descKey: 'shortcuts.desc.p_f5',
    defaultDesc: 'Recharger les achats et stocks fournisseurs',
    labelAr: 'تحديث القائمة',
    descAr: 'إعادة تحميل قائمة المشتريات ومخزون الموردين',
  },

  // --- 3. POS Contextual Shortcuts ---
  {
    id: 'pos-f2',
    key: 'Ctrl+F2',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.checkout',
    defaultLabel: 'Encaisser / Valider vente',
    descKey: 'shortcuts.desc.pos_f2',
    defaultDesc: 'Ouvrir le règlement ou valider la vente courante',
    labelAr: 'الدفع / تأكيد البيع',
    descAr: 'فتح نافذة الدفع وتأكيد عملية البيع الحالية',
  },
  {
    id: 'pos-k',
    key: 'Ctrl+K',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.searchProduct',
    defaultLabel: 'Rechercher un produit',
    descKey: 'shortcuts.desc.pos_k',
    defaultDesc: 'Activer la barre de recherche articles',
    labelAr: 'البحث عن منتج',
    descAr: 'تنشيط شريط البحث عن المنتجات في نقطة البيع',
  },
  {
    id: 'pos-f4-price',
    key: 'Ctrl+F4',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.editPrice',
    defaultLabel: 'Modifier le prix de vente',
    descKey: 'shortcuts.desc.pos_f4',
    defaultDesc: 'Modifier et enregistrer le prix du produit sélectionné',
    labelAr: 'تعديل سعر البيع',
    descAr: 'تعديل وحفظ سعر البيع للمنتج المحدد في السلة',
  },
  {
    id: 'pos-f5',
    key: 'Ctrl+F5',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.selectCustomer',
    defaultLabel: 'Choisir ou créer un client',
    descKey: 'shortcuts.desc.pos_f5',
    defaultDesc: 'Choisir ou créer un client pour le ticket',
    labelAr: 'اختيار أو إضافة زبون',
    descAr: 'تحديد زبون أو تسجيل زبون جديد لتذكرة البيع',
  },
  {
    id: 'pos-f8',
    key: 'Ctrl+F8',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.scanner',
    defaultLabel: 'Scanner mobile / USB',
    descKey: 'shortcuts.desc.pos_f8',
    defaultDesc: 'Associer ou tester le scanner de codes-barres',
    labelAr: 'قارئ الباركود لاسلكي / USB',
    descAr: 'ربط أو اختبار ماسح الباركود المحمول أو اللاسلكي',
  },
  {
    id: 'pos-f3',
    key: 'Ctrl+F3',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.printReceiptDirect',
    defaultLabel: 'Imprimer ticket direct (88mm)',
    descKey: 'shortcuts.desc.pos_f3_direct',
    defaultDesc: 'Imprimer directement le ticket de la vente concernée sur imprimante de caisse',
    labelAr: 'طباعة تذكرة البيع المباشرة (88 مم)',
    descAr: 'إرسال التذكرة مباشرة إلى طابعة الإيصالات الحرارية',
  },
  {
    id: 'pos-space-qty',
    key: 'Space',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.increaseQty',
    defaultLabel: 'Augmenter la quantité (+1)',
    descKey: 'shortcuts.desc.pos_space',
    defaultDesc: 'Augmenter de 1 la quantité du produit sélectionné dans le panier',
    labelAr: 'زيادة الكمية (+1)',
    descAr: 'زيادة كمية السلعة المحددة في السلة بمقدار وحدة واحدة',
    allowInInput: false,
  },
  {
    id: 'pos-backspace-qty',
    key: 'Backspace',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.decreaseQty',
    defaultLabel: 'Diminuer la quantité (-1)',
    descKey: 'shortcuts.desc.pos_backspace',
    defaultDesc: 'Diminuer de 1 la quantité du produit sélectionné dans le panier',
    labelAr: 'تقليص الكمية (-1)',
    descAr: 'تقليص كمية السلعة المحددة في السلة بمقدار وحدة واحدة',
    allowInInput: false,
  },
  {
    id: 'pos-clear',
    key: 'Ctrl+Suppr',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.clearCart',
    defaultLabel: 'Vider le panier',
    descKey: 'shortcuts.desc.pos_clear',
    defaultDesc: 'Réinitialiser le panier après confirmation sécurisée',
    labelAr: 'إفراغ السلة',
    descAr: 'تفريغ السلة بعد تأكيد المستخدم لحماية المعاملة',
  },
  {
    id: 'pos-reprint',
    key: 'Ctrl+F10',
    category: 'pos',
    context: 'pos',
    labelKey: 'pos.reprintLast',
    defaultLabel: 'Réimprimer dernier ticket',
    descKey: 'shortcuts.desc.pos_f10',
    defaultDesc: 'Imprimer le ticket de la dernière vente enregistrée',
    labelAr: 'إعادة طباعة آخر تذكرة',
    descAr: 'إعادة طباعة تذكرة آخر عملية بيع مسجلة',
  },

  // --- 4. Products & Stock Contextual Shortcuts ---
  {
    id: 'prod-f1',
    key: 'Ctrl+F1',
    category: 'products',
    context: 'products',
    labelKey: 'products.newProduct',
    defaultLabel: 'Nouveau produit',
    descKey: 'shortcuts.desc.prod_f1',
    defaultDesc: 'Ouvrir la fiche de création d\'un article',
    labelAr: 'منتج جديد',
    descAr: 'فتح نموذج تسجيل منتج جديد في المخزون',
  },
  {
    id: 'prod-f3',
    key: 'Ctrl+F3',
    category: 'products',
    context: 'products',
    labelKey: 'products.printLabels',
    defaultLabel: 'Imprimer étiquettes',
    descKey: 'shortcuts.desc.prod_f3',
    defaultDesc: 'Imprimer les codes-barres pour les articles sélectionnés',
    labelAr: 'طباعة الملصقات',
    descAr: 'طباعة ملصقات الباركود للمنتجات المحددة',
  },
  {
    id: 'prod-f6',
    key: 'Ctrl+F6',
    category: 'products',
    context: 'products',
    labelKey: 'common.edit',
    defaultLabel: 'Modifier l\'article',
    descKey: 'shortcuts.desc.prod_f6',
    defaultDesc: 'Modifier les informations du produit sélectionné',
    labelAr: 'تعديل المنتج',
    descAr: 'تعديل بيانات المنتج المحدد في القائمة',
  },
  {
    id: 'prod-altp',
    key: 'Alt+P',
    category: 'products',
    context: 'products',
    labelKey: 'shortcuts.stockLoss',
    defaultLabel: 'Pertes / Ajustement',
    descKey: 'shortcuts.desc.prod_altp',
    defaultDesc: 'Déclarer un ajustement ou une perte de stock',
    labelAr: 'خسارة / تسوية مخزون',
    descAr: 'تسجيل تعديل كمية المخزون أو التصريح عن تلف',
  },
];

export function getAuthoritativeDefinitions(category?: ShortcutCategory): AuthoritativeShortcut[] {
  if (!category) return [...AUTHORITATIVE_SHORTCUTS];
  return AUTHORITATIVE_SHORTCUTS.filter((s) => s.category === category);
}

export function getAuthoritativeShortcut(id: string): AuthoritativeShortcut | undefined {
  return AUTHORITATIVE_SHORTCUTS.find((s) => s.id === id);
}

class ShortcutRegistry {
  private shortcuts: Map<string, ShortcutDefinition> = new Map();
  private contextStack: ActiveContext[] = ['global'];
  private modalCount = 0;
  private isListening = false;
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.init();
  }

  public init() {
    if (typeof window === 'undefined') return;
    if (this.isListening) return;

    window.addEventListener('keydown', this.handleKeyDown, true); // Capture phase ensures clean, un-duplicated interception
    this.isListening = true;
  }

  public destroy() {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.handleKeyDown, true);
    this.isListening = false;
    this.shortcuts.clear();
    this.listeners.clear();
    this.modalCount = 0;
    this.contextStack = ['global'];
  }

  public setContext(context: ActiveContext) {
    if (this.contextStack[this.contextStack.length - 1] === context) return;
    this.contextStack.push(context);
    this.notifyListeners();
  }

  public removeContext(context: ActiveContext) {
    this.contextStack = this.contextStack.filter((c) => c !== context);
    if (this.contextStack.length === 0) {
      this.contextStack = ['global'];
    }
    this.notifyListeners();
  }

  /**
   * Pushes a modal context onto the registry stack.
   * When any modal is active, background page and global shortcuts are strictly blocked.
   * Returns a cleanup function.
   */
  public pushModalContext(): () => void {
    this.modalCount++;
    if (!this.contextStack.includes('modal')) {
      this.contextStack.push('modal');
      this.notifyListeners();
    }
    let cleaned = false;
    return () => {
      if (cleaned) return;
      cleaned = true;
      this.modalCount = Math.max(0, this.modalCount - 1);
      if (this.modalCount === 0) {
        this.contextStack = this.contextStack.filter((c) => c !== 'modal');
        if (this.contextStack.length === 0) {
          this.contextStack = ['global'];
        }
        this.notifyListeners();
      }
    };
  }

  public isModalActive(): boolean {
    return this.modalCount > 0 || this.contextStack[this.contextStack.length - 1] === 'modal';
  }

  public getCurrentContext(): ActiveContext {
    return this.contextStack[this.contextStack.length - 1] || 'global';
  }

  public getContextStack(): ActiveContext[] {
    return [...this.contextStack];
  }

  public register(shortcut: ShortcutDefinition): () => void {
    const existing = this.shortcuts.get(shortcut.id);
    if (existing && existing.key === shortcut.key && existing.context === shortcut.context && existing.disabled === shortcut.disabled) {
      // If it's effectively the same, still update the action ref but don't notify
      this.shortcuts.set(shortcut.id, shortcut);
      return () => {
        this.shortcuts.delete(shortcut.id);
        this.notifyListeners();
      };
    }

    this.shortcuts.set(shortcut.id, shortcut);
    this.notifyListeners();

    return () => {
      this.shortcuts.delete(shortcut.id);
      this.notifyListeners();
    };
  }

  public registerMany(shortcuts: ShortcutDefinition[]): () => void {
    let changed = false;
    shortcuts.forEach((sc) => {
      const existing = this.shortcuts.get(sc.id);
      if (!existing || existing.key !== sc.key || existing.context !== sc.context || existing.disabled !== sc.disabled) {
        changed = true;
      }
      this.shortcuts.set(sc.id, sc);
    });

    if (changed) {
      this.notifyListeners();
    }

    return () => {
      shortcuts.forEach((sc) => this.shortcuts.delete(sc.id));
      this.notifyListeners();
    };
  }

  public getAllShortcuts(): ShortcutDefinition[] {
    return Array.from(this.shortcuts.values());
  }

  public getActiveShortcuts(): ShortcutDefinition[] {
    if (this.isModalActive()) {
      return Array.from(this.shortcuts.values()).filter(
        (sc) => !sc.disabled && sc.context === 'modal'
      );
    }

    const currentStack = [...new Set([...this.contextStack.slice().reverse(), 'global'])];
    const active: ShortcutDefinition[] = [];
    const seenKeys = new Set<string>();

    for (const ctx of currentStack) {
      for (const sc of this.shortcuts.values()) {
        if (sc.disabled) continue;
        const scCtx = sc.context || 'global';
        if (scCtx === ctx) {
          const keySig = `${scCtx}:${sc.key}`;
          if (!seenKeys.has(keySig)) {
            seenKeys.add(keySig);
            active.push(sc);
          }
        }
      }
    }
    return active;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private pendingNotification: number | null = null;

  private notifyListeners() {
    if (this.pendingNotification !== null) return;

    // Use requestAnimationFrame to batch notifications and decouple from React's synchronous render loop.
    // This effectively solves "Maximum update depth exceeded" during rapid state/shortcut transitions.
    const raf =
      typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame
        : (cb: () => void) => setTimeout(cb, 0) as unknown as number;

    this.pendingNotification = raf(() => {
      this.pendingNotification = null;
      this.listeners.forEach((listener) => {
        try {
          listener();
        } catch (err) {
          console.error('[ShortcutRegistry] Error in listener:', err);
        }
      });
    });
  }

  public isInputElement(element: EventTarget | null): boolean {
    if (!element) return false;
    const el = element as unknown as { tagName?: string; isContentEditable?: boolean };
    const tagName = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
      return true;
    }
    if (Boolean(el.isContentEditable)) {
      return true;
    }
    return false;
  }

  public matches(e: KeyboardEvent, keyPattern: string): boolean {
    const parts = keyPattern.split('+').map((p) => p.trim());
    const needsCtrl = parts.includes('Ctrl') || parts.includes('Control');
    const needsAlt = parts.includes('Alt');
    const needsShift = parts.includes('Shift');
    const targetKey = parts[parts.length - 1];

    const hasCtrl = e.ctrlKey || e.metaKey;
    const hasAlt = e.altKey;
    const hasShift = e.shiftKey;

    if (needsCtrl !== hasCtrl) return false;
    if (needsAlt !== hasAlt) return false;
    if (needsShift !== hasShift && targetKey !== '?') return false;

    const pressedKey = e.key;

    // Normalizations
    if (targetKey === 'Delete' || targetKey === 'Suppr') {
      return pressedKey === 'Delete';
    }
    if (targetKey === 'Backspace' || targetKey === 'Retour') {
      return pressedKey === 'Backspace';
    }
    if (targetKey === 'Enter' || targetKey === 'Entrée') {
      return pressedKey === 'Enter';
    }
    if (targetKey === 'Escape' || targetKey === 'Echap') {
      return pressedKey === 'Escape';
    }
    if (targetKey === 'Space' || targetKey === 'Espace') {
      return pressedKey === ' ' || pressedKey === 'Spacebar';
    }
    if (targetKey === '?') {
      return pressedKey === '?' || (pressedKey === '/' && hasShift);
    }

    return pressedKey.toUpperCase() === targetKey.toUpperCase();
  }

  public handleKeyDown = (e: KeyboardEvent) => {
    const isTyping = this.isInputElement(e.target);
    const isButton = (e.target as HTMLElement)?.tagName?.toUpperCase() === 'BUTTON';

    // Native copy protection rule:
    // If Ctrl+C is pressed and the user has selected text in the DOM, let native copy happen!
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      const selection = typeof window !== 'undefined' ? window.getSelection() : null;
      if (selection && selection.toString().trim().length > 0) {
        return; // Native copy
      }
    }

    // Modal Priority Rule:
    // If a modal is open, ONLY shortcuts registered specifically for 'modal' are allowed to execute.
    // Underlying page and global shortcuts are strictly blocked from executing behind a modal.
    if (this.isModalActive()) {
      for (const shortcut of this.shortcuts.values()) {
        if (shortcut.disabled) continue;
        if (shortcut.context !== 'modal') continue;

        if (this.matches(e, shortcut.key)) {
          if (isTyping && !shortcut.allowInInput) {
            continue;
          }

          e.preventDefault();
          e.stopPropagation();

          try {
            shortcut.action(e);
          } catch (err) {
            console.error(`[ShortcutRegistry] Error executing modal shortcut ${shortcut.id} (${shortcut.key}):`, err);
          }
          return; // Modal shortcut executed
        }
      }
      // Nothing in modal handled this key: stop here so background page/global shortcuts NEVER fire behind modal!
      return;
    }

    // Non-modal context: check active page context, then fall back to global navigation
    const currentContext = this.getCurrentContext();
    const contextsToCheck = currentContext !== 'global' ? [currentContext, 'global'] : ['global'];

    for (const ctx of contextsToCheck) {
      for (const shortcut of this.shortcuts.values()) {
        if (shortcut.disabled) continue;

        const shortcutCtx = shortcut.context || 'global';
        if (shortcutCtx !== ctx) continue;

        if (this.matches(e, shortcut.key)) {
          // Input element safety check
          if (isTyping && !shortcut.allowInInput) {
            continue;
          }

          // Focused button safety: do not steal Space key from an explicitly focused button
          if (isButton && (shortcut.key === 'Space' || shortcut.key === ' ') && !shortcut.allowInInput) {
            continue;
          }

          // Found active matching shortcut! Intercept cleanly
          e.preventDefault();
          e.stopPropagation();

          try {
            shortcut.action(e);
          } catch (err) {
            console.error(`[ShortcutRegistry] Error executing shortcut ${shortcut.id} (${shortcut.key}):`, err);
          }
          return; // Stop further dispatch to prevent duplicate execution
        }
      }
    }
  };
}

export const shortcutRegistry = new ShortcutRegistry();
