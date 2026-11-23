/**
 * MediFlow DZ — Centralized Authoritative Keyboard Shortcut Registry & Engine
 * High-performance, context-aware keyboard shortcut manager with scope priority,
 * modal isolation safety, input element protection, customization, conflict detection,
 * and reactive subscription.
 *
 * Designed with the ergonomics of TechDesk DZ adapted cleanly for MediFlow DZ medical workflows.
 */

import { canAccessModule, hasPermission, type PermissionActorLike, type Permission } from './permissions';

export type ShortcutCategory = 'navigation' | 'actions' | 'general';

export type ActiveContext =
  | 'global'
  | 'dashboard'
  | 'patients'
  | 'consultations'
  | 'prescriptions'
  | 'medications'
  | 'appointments'
  | 'waiting_room'
  | 'documents'
  | 'billing'
  | 'statistics'
  | 'messages'
  | 'archives'
  | 'settings'
  | 'users'
  | 'modal';

export interface ShortcutDefinition {
  id: string;
  key: string; // e.g. 'F1', 'F2', 'Ctrl+K', 'Ctrl+Alt+P', 'Alt+N', 'Escape', 'Ctrl+Enter'
  label: string; // French label
  labelAr?: string; // Arabic label
  labelEn?: string; // English label
  category: ShortcutCategory;
  action: (e?: KeyboardEvent) => void;
  context?: ActiveContext;
  description?: string;
  descriptionAr?: string;
  allowInInput?: boolean;
  disabled?: boolean;
  requiresSelection?: boolean;
}

export interface AuthoritativeShortcut {
  id: string;
  defaultKey: string;
  category: ShortcutCategory;
  context: ActiveContext;
  labelKey: string;
  defaultLabel: string;
  descKey: string;
  defaultDesc: string;
  labelAr: string;
  descAr: string;
  labelEn?: string;
  allowInInput?: boolean;
  requiredRole?: 'ADMIN' | 'DOCTOR' | 'SECRETARY';
}

/**
 * Single authoritative source of truth for all supported keyboard shortcuts in MediFlow DZ.
 * Built with the requested Ctrl + Alt / Function Key combinations and safe contextual creation.
 */
export const AUTHORITATIVE_SHORTCUTS: AuthoritativeShortcut[] = [
  // --- 1. General & Global Utility ---
  {
    id: 'general.command_palette',
    defaultKey: 'Ctrl+K',
    category: 'general',
    context: 'global',
    labelKey: 'shortcuts.commandPalette',
    defaultLabel: 'Palette de commandes',
    descKey: 'shortcuts.desc.commandPalette',
    defaultDesc: 'Ouvrir la palette de commandes et recherche rapide',
    labelAr: 'لوحة الأوامر السريعة',
    descAr: 'فتح لوحة الأوامر والبحث السريع عن الإجراءات',
    labelEn: 'Command Palette',
    allowInInput: false,
  },
  {
    id: 'general.help',
    defaultKey: 'F1',
    category: 'general',
    context: 'global',
    labelKey: 'shortcuts.help',
    defaultLabel: 'Aide Raccourcis clavier',
    descKey: 'shortcuts.desc.help',
    defaultDesc: 'Afficher le guide interactif de tous les raccourcis',
    labelAr: 'دليل اختصارات لوحة المفاتيح',
    descAr: 'عرض الدليل الشامل لكافة اختصارات لوحة المفاتيح',
    labelEn: 'Keyboard Shortcuts Help',
    allowInInput: false,
  },
  {
    id: 'general.search_patients',
    defaultKey: 'F2',
    category: 'general',
    context: 'global',
    labelKey: 'shortcuts.searchPatients',
    defaultLabel: 'Recherche globale de patient',
    descKey: 'shortcuts.desc.searchPatients',
    defaultDesc: 'Activer la barre de recherche patient dans l\'en-tête',
    labelAr: 'البحث السريع عن مريض',
    descAr: 'تنشيط حقل البحث عن المرضى مباشرة من أي شاشة',
    labelEn: 'Focus Patient Search',
    allowInInput: false,
  },
  {
    id: 'general.close_modal',
    defaultKey: 'Escape',
    category: 'general',
    context: 'modal',
    labelKey: 'shortcuts.closeModal',
    defaultLabel: 'Fermer le dialogue actif',
    descKey: 'shortcuts.desc.closeModal',
    defaultDesc: 'Fermer la boîte de dialogue ou fenêtre modale ouverte',
    labelAr: 'إغلاق النافذة المنبثقة',
    descAr: 'إغلاق نافذة الحوار أو النموذج النشط حالياً',
    labelEn: 'Close Modal',
    allowInInput: true,
  },
  {
    id: 'general.confirm_form',
    defaultKey: 'Ctrl+Enter',
    category: 'general',
    context: 'modal',
    labelKey: 'shortcuts.confirmForm',
    defaultLabel: 'Valider le formulaire',
    descKey: 'shortcuts.desc.confirmForm',
    defaultDesc: 'Enregistrer le formulaire actif lorsque la validation est réussie',
    labelAr: 'تأكيد النموذج',
    descAr: 'حفظ أو إرسال النموذج النشط عند استيفاء الحقول المطلوبة',
    labelEn: 'Submit Form',
    allowInInput: true,
  },

  // --- 2. Medical Navigation Shortcuts ---
  {
    id: 'nav.dashboard',
    defaultKey: 'Ctrl+Alt+D',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.dashboard',
    defaultLabel: 'Tableau de bord',
    descKey: 'shortcuts.desc.dashboard',
    defaultDesc: 'Accéder au tableau de bord médical et indicateurs du jour',
    labelAr: 'لوحة التحكم',
    descAr: 'الوصول إلى لوحة التحكم الطبية ومؤشرات اليوم',
    labelEn: 'Dashboard',
    allowInInput: false,
  },
  {
    id: 'nav.patients',
    defaultKey: 'Ctrl+Alt+P',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.patients',
    defaultLabel: 'Dossiers Patients',
    descKey: 'shortcuts.desc.patients',
    defaultDesc: 'Consulter la liste et les dossiers médicaux des patients',
    labelAr: 'ملفات المرضى',
    descAr: 'استعراض قائمة وسجلات المرضى والملفات الطبية',
    labelEn: 'Patients',
    allowInInput: false,
  },
  {
    id: 'nav.consultations',
    defaultKey: 'Ctrl+Alt+C',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.consultations',
    defaultLabel: 'Consultations',
    descKey: 'shortcuts.desc.consultations',
    defaultDesc: 'Accéder au journal des consultations et examens médicaux',
    labelAr: 'الفحوصات الطبية',
    descAr: 'الوصول إلى سجل الاستشارات والفحوصات الطبية',
    labelEn: 'Consultations',
    allowInInput: false,
  },
  {
    id: 'nav.appointments',
    defaultKey: 'Ctrl+Alt+R',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.appointments',
    defaultLabel: 'Planning / Rendez-vous',
    descKey: 'shortcuts.desc.appointments',
    defaultDesc: 'Gérer le calendrier des rendez-vous et disponibilités',
    labelAr: 'المواعيد وجدول الحجوزات',
    descAr: 'إدارة جدول مواعيد المرضى والمواعيد القادمة',
    labelEn: 'Appointments',
    allowInInput: false,
  },
  {
    id: 'nav.waiting_room',
    defaultKey: 'Ctrl+Alt+W',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.waitingRoom',
    defaultLabel: 'File d\'attente',
    descKey: 'shortcuts.desc.waitingRoom',
    defaultDesc: 'Gérer la file d\'attente de la salle d\'attente et l\'appel patient',
    labelAr: 'قاعة الانتظار',
    descAr: 'إدارة طابور الانتظار ومناداة المرضى',
    labelEn: 'Waiting Room',
    allowInInput: false,
  },
  {
    id: 'nav.prescriptions',
    defaultKey: 'Ctrl+Alt+O',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.prescriptions',
    defaultLabel: 'Ordonnances',
    descKey: 'shortcuts.desc.prescriptions',
    defaultDesc: 'Consulter et générer des ordonnances médicales',
    labelAr: 'الوصفات الطبية',
    descAr: 'استعراض وتحرير الوصفات الطبية والجرعات',
    labelEn: 'Prescriptions',
    allowInInput: false,
  },
  {
    id: 'nav.medications',
    defaultKey: 'Ctrl+Alt+E',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.medications',
    defaultLabel: 'Médicaments',
    descKey: 'shortcuts.desc.medications',
    defaultDesc: 'Consulter la nomenclature pharmaceutique algérienne',
    labelAr: 'دليل الأدوية',
    descAr: 'البحث في القاموس الدوائي الوطني والتفاعلات',
    labelEn: 'Medications',
    allowInInput: false,
  },
  {
    id: 'nav.documents',
    defaultKey: 'Ctrl+Alt+M',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.medicalDocuments',
    defaultLabel: 'Documents médicaux',
    descKey: 'shortcuts.desc.documents',
    defaultDesc: 'Gérer les certificats médicaux, arrêts de travail et bilans',
    labelAr: 'الوثائق الطبية',
    descAr: 'إدارة الشهادات الطبية والعطل المرضية والتقارير',
    labelEn: 'Medical Documents',
    allowInInput: false,
  },
  {
    id: 'nav.billing',
    defaultKey: 'Ctrl+Alt+F',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.billing',
    defaultLabel: 'Caisse & Facturation',
    descKey: 'shortcuts.desc.billing',
    defaultDesc: 'Suivi des honoraires, paiements d\'actes et caisse',
    labelAr: 'الصندوق والفوترة',
    descAr: 'متابعة أتعاب الفحوصات ومداخيل العيادة والمدفوعات',
    labelEn: 'Billing',
    allowInInput: false,
  },
  {
    id: 'nav.statistics',
    defaultKey: 'Ctrl+Alt+S',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.statistics',
    defaultLabel: 'Statistiques & Bilan',
    descKey: 'shortcuts.desc.statistics',
    defaultDesc: 'Analyser l\'activité médicale, fréquentation et bilans',
    labelAr: 'الإحصائيات والتقارير',
    descAr: 'تحليل النشاط الطبي وتطور المداخيل والفحوصات',
    labelEn: 'Statistics',
    allowInInput: false,
  },
  {
    id: 'nav.messages',
    defaultKey: 'Ctrl+Alt+I',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.internalMessages',
    defaultLabel: 'Messages internes',
    descKey: 'shortcuts.desc.messages',
    defaultDesc: 'Messagerie interne entre praticien et secrétariat',
    labelAr: 'الرسائل الداخلية',
    descAr: 'التواصل الفوري والداخلي بين الطبيب والأمانة',
    labelEn: 'Internal Messages',
    allowInInput: false,
  },
  {
    id: 'nav.archives',
    defaultKey: 'Ctrl+Alt+A',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.archives',
    defaultLabel: 'Archives médicales',
    descKey: 'shortcuts.desc.archives',
    defaultDesc: 'Consulter et restaurer les éléments archivés du cabinet',
    labelAr: 'الأرشيف الطبي',
    descAr: 'الوصول إلى السجلات والأرشيف الطبي واسترجاعها',
    labelEn: 'Archives',
    allowInInput: false,
  },
  {
    id: 'nav.settings',
    defaultKey: 'Ctrl+Alt+G',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.settings',
    defaultLabel: 'Paramètres du cabinet',
    descKey: 'shortcuts.desc.settings',
    defaultDesc: 'Configuration du cabinet, en-têtes et raccourcis clavier',
    labelAr: 'إعدادات العيادة',
    descAr: 'ضبط معلومات العيادة وترويسة الوصفات والاختصارات',
    labelEn: 'Settings',
    allowInInput: false,
  },
  {
    id: 'nav.users',
    defaultKey: 'Ctrl+Alt+U',
    category: 'navigation',
    context: 'global',
    labelKey: 'nav.users',
    defaultLabel: 'Gestion des utilisateurs',
    descKey: 'shortcuts.desc.users',
    defaultDesc: 'Gérer les comptes utilisateurs et permissions du cabinet',
    labelAr: 'إدارة المستخدمين',
    descAr: 'إدارة حسابات وصلاحيات الأطباء والمساعدين',
    labelEn: 'Users Management',
    allowInInput: false,
    requiredRole: 'ADMIN',
  },

  // --- 3. Contextual Creation & Medical Actions ---
  {
    id: 'action.new_patient',
    defaultKey: 'Alt+N',
    category: 'actions',
    context: 'patients',
    labelKey: 'shortcuts.newPatient',
    defaultLabel: 'Nouveau patient',
    descKey: 'shortcuts.desc.newPatient',
    defaultDesc: 'Ouvrir la fiche de création d\'un nouveau patient',
    labelAr: 'مريض جديد',
    descAr: 'فتح استمارة تسجيل مريض جديد في العيادة',
    labelEn: 'New Patient',
    allowInInput: false,
  },
  {
    id: 'action.new_consultation',
    defaultKey: 'Alt+C',
    category: 'actions',
    context: 'consultations',
    labelKey: 'shortcuts.newConsultation',
    defaultLabel: 'Nouvelle consultation',
    descKey: 'shortcuts.desc.newConsultation',
    defaultDesc: 'Démarrer une nouvelle consultation médicale',
    labelAr: 'فحص جديد',
    descAr: 'بدء فحص طبي جديد وتسجيل الفحوصات والتشخيص',
    labelEn: 'New Consultation',
    allowInInput: false,
  },
  {
    id: 'action.new_appointment',
    defaultKey: 'Alt+R',
    category: 'actions',
    context: 'appointments',
    labelKey: 'shortcuts.newAppointment',
    defaultLabel: 'Nouveau rendez-vous',
    descKey: 'shortcuts.desc.newAppointment',
    defaultDesc: 'Fixer un nouveau rendez-vous patient',
    labelAr: 'موعد جديد',
    descAr: 'إضافة موعد جديد في جدول مواعيد العيادة',
    labelEn: 'New Appointment',
    allowInInput: false,
  },
  {
    id: 'action.new_prescription',
    defaultKey: 'Alt+O',
    category: 'actions',
    context: 'prescriptions',
    labelKey: 'shortcuts.newPrescription',
    defaultLabel: 'Nouvelle ordonnance',
    descKey: 'shortcuts.desc.newPrescription',
    defaultDesc: 'Créer une ordonnance médicale pour un patient',
    labelAr: 'وصفة جديدة',
    descAr: 'تحرير وصفة طبية جديدة للمريض المحدد',
    labelEn: 'New Prescription',
    allowInInput: false,
    requiredRole: 'DOCTOR',
  },
  {
    id: 'action.new_document',
    defaultKey: 'Alt+M',
    category: 'actions',
    context: 'documents',
    labelKey: 'shortcuts.newDocument',
    defaultLabel: 'Nouveau document médical',
    descKey: 'shortcuts.desc.newDocument',
    defaultDesc: 'Rédiger un certificat ou document médical',
    labelAr: 'وثيقة طبية جديدة',
    descAr: 'إنشاء شهادة طبية أو عطل مرضي أو وثيقة رسمية',
    labelEn: 'New Document',
    allowInInput: false,
  },
  {
    id: 'action.new_invoice',
    defaultKey: 'Alt+F',
    category: 'actions',
    context: 'billing',
    labelKey: 'shortcuts.newInvoice',
    defaultLabel: 'Nouvel encaissement / facture',
    descKey: 'shortcuts.desc.newInvoice',
    defaultDesc: 'Encaisser des honoraires ou actes médicaux',
    labelAr: 'وصل دفع / فاتورة جديدة',
    descAr: 'تسجيل عملية دفع أتعاب طبية أو فحص في الصندوق',
    labelEn: 'New Invoice / Payment',
    allowInInput: false,
  },
  {
    id: 'action.new_message',
    defaultKey: 'Alt+I',
    category: 'actions',
    context: 'messages',
    labelKey: 'shortcuts.newMessage',
    defaultLabel: 'Nouveau message interne',
    descKey: 'shortcuts.desc.newMessage',
    defaultDesc: 'Rédiger un message interne au cabinet',
    labelAr: 'رسالة جديدة',
    descAr: 'إرسال رسالة تواصل داخلية لأعضاء العيادة',
    labelEn: 'New Message',
    allowInInput: false,
  },
  {
    id: 'action.call_next',
    defaultKey: 'Ctrl+Alt+Space',
    category: 'actions',
    context: 'waiting_room',
    labelKey: 'shortcuts.callNext',
    defaultLabel: 'Appeler patient suivant',
    descKey: 'shortcuts.desc.callNext',
    defaultDesc: 'Appeler automatiquement le prochain patient en salle d\'attente',
    labelAr: 'مناداة المريض التالي',
    descAr: 'استدعاء المريض صاحب الدور التالي في قاعة الانتظار',
    labelEn: 'Call Next Patient',
    allowInInput: false,
  },
];

const STORAGE_CUSTOM_KEY = 'mediflow_custom_shortcuts_v1';
const STORAGE_DISABLED_KEY = 'mediflow_disabled_shortcuts_v1';

// Browser-reserved shortcut blacklist to prevent destructive collisions
const BROWSER_RESERVED_KEYS = new Set([
  'CTRL+W',
  'META+W',
  'CTRL+R',
  'META+R',
  'CTRL+T',
  'META+T',
  'CTRL+N', // Standard browser new window
  'META+N',
  'CTRL+Q',
  'META+Q',
  'CTRL+SHIFT+I',
  'CTRL+SHIFT+J',
  'CTRL+C', // Standard text copy
  'META+C',
  'CTRL+V', // Standard text paste
  'META+V',
  'CTRL+X', // Standard text cut
  'META+X',
  'CTRL+Z', // Standard text undo
  'META+Z',
]);

const SHORTCUT_PERMISSION_MAP: Record<string, { module?: string; permission?: Permission }> = {
  'general.search_patients': { permission: 'patients.view' },
  'general.tv_mode': { permission: 'waiting_queue.view' },
  'general.ai_assistant': { permission: 'ai_assistant.use' },

  'nav.dashboard': { module: 'dashboard' },
  'nav.patients': { module: 'patients' },
  'nav.consultations': { module: 'consultations' },
  'nav.appointments': { module: 'appointments' },
  'nav.waiting_room': { module: 'waiting_room' },
  'nav.prescriptions': { module: 'prescriptions' },
  'nav.medications': { module: 'medications' },
  'nav.documents': { module: 'documents' },
  'nav.billing': { module: 'billing' },
  'nav.statistics': { module: 'statistics' },
  'nav.messages': { module: 'messages' },
  'nav.archives': { module: 'archives' },
  'nav.settings': { module: 'settings' },
  'nav.users': { module: 'users' },

  'action.new_patient': { permission: 'patients.create' },
  'action.new_consultation': { permission: 'consultations.create' },
  'action.new_appointment': { permission: 'appointments.create' },
  'action.new_prescription': { permission: 'prescriptions.create' },
  'action.new_document': { permission: 'medical_documents.create' },
  'action.new_invoice': { permission: 'billing.create' },
  'action.new_message': { permission: 'messages.send' },
  'action.call_next': { permission: 'waiting_queue.call' },
};

export function isActionAllowedForRole(
  shortcutId: string,
  roleOrActor?: string | PermissionActorLike | null
): boolean {
  if (!roleOrActor) return false;
  const actor: PermissionActorLike =
    typeof roleOrActor === 'string' ? { role: roleOrActor } : roleOrActor;

  const rule = SHORTCUT_PERMISSION_MAP[shortcutId];
  if (rule) {
    if (rule.module) return canAccessModule(actor, rule.module);
    if (rule.permission) return hasPermission(actor, rule.permission);
  }

  const def = AUTHORITATIVE_SHORTCUTS.find((s) => s.id === shortcutId);
  if (!def || !def.requiredRole) return true;
  if (def.requiredRole === 'ADMIN') return actor.role === 'ADMIN';
  if (def.requiredRole === 'DOCTOR') return actor.role === 'DOCTOR' || actor.role === 'ADMIN';
  return true;
}

export function isShortcutAllowedForActor(
  shortcutId: string,
  actor?: PermissionActorLike | null
): boolean {
  return isActionAllowedForRole(shortcutId, actor);
}

class ShortcutRegistry {
  private shortcuts: Map<string, ShortcutDefinition> = new Map();
  private contextStack: ActiveContext[] = ['global'];
  private modalCount = 0;
  private isListening = false;
  private listeners: Set<() => void> = new Set();

  private customKeyMap: Map<string, string> = new Map();
  private disabledShortcuts: Set<string> = new Set();

  constructor() {
    this.loadCustomPreferences();
    this.init();
  }

  private loadCustomPreferences() {
    if (typeof localStorage === 'undefined') return;
    try {
      const customStr = localStorage.getItem(STORAGE_CUSTOM_KEY);
      if (customStr) {
        const parsed = JSON.parse(customStr);
        if (parsed && typeof parsed === 'object') {
          Object.entries(parsed).forEach(([id, key]) => {
            if (typeof key === 'string') {
              this.customKeyMap.set(id, key);
            }
          });
        }
      }

      const disabledStr = localStorage.getItem(STORAGE_DISABLED_KEY);
      if (disabledStr) {
        const parsed = JSON.parse(disabledStr);
        if (Array.isArray(parsed)) {
          this.disabledShortcuts = new Set(parsed);
        }
      }
    } catch (err) {
      console.warn('[ShortcutRegistry] Could not load customized shortcuts:', err);
    }
  }

  private persistCustomPreferences() {
    if (typeof localStorage === 'undefined') return;
    try {
      const customObj: Record<string, string> = {};
      this.customKeyMap.forEach((v, k) => {
        customObj[k] = v;
      });
      localStorage.setItem(STORAGE_CUSTOM_KEY, JSON.stringify(customObj));
      localStorage.setItem(STORAGE_DISABLED_KEY, JSON.stringify(Array.from(this.disabledShortcuts)));
    } catch (err) {
      console.warn('[ShortcutRegistry] Could not persist customized shortcuts:', err);
    }
  }

  public init() {
    if (typeof window === 'undefined') return;
    if (this.isListening) return;

    window.addEventListener('keydown', this.handleKeyDown, true);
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

  public getEffectiveKey(id: string): string {
    const custom = this.customKeyMap.get(id);
    if (custom) return custom;
    const auth = AUTHORITATIVE_SHORTCUTS.find((s) => s.id === id);
    return auth ? auth.defaultKey : '';
  }

  public isShortcutDisabled(id: string): boolean {
    return this.disabledShortcuts.has(id);
  }

  /**
   * Validate a proposed key combination against browser restrictions and existing shortcut conflicts.
   */
  public validateCustomKey(
    shortcutId: string,
    candidateKey: string,
    language: 'fr' | 'ar' = 'fr'
  ): { valid: boolean; reason?: string } {
    const isAr = language === 'ar';
    const normalizedCandidate = this.normalizeKey(candidateKey).toUpperCase();

    // Check for empty or invalid
    if (!candidateKey || !candidateKey.trim()) {
      return {
        valid: false,
        reason: isAr
          ? 'لا يمكن أن تكون توليفة المفاتيح فارغة.'
          : 'La combinaison de touches ne peut pas être vide.',
      };
    }

    // Check for reserved browser keys
    if (BROWSER_RESERVED_KEYS.has(normalizedCandidate)) {
      return {
        valid: false,
        reason: isAr
          ? `التوليفة « ${candidateKey} » محجوزة من قبل المتصفح أو النظام (تبويب، إعادة تحميل، حافظة).`
          : `La combinaison « ${candidateKey} » est réservée par le navigateur ou le système (onglet, rechargement, presse-papiers).`,
      };
    }

    // Check conflict with other authoritative shortcuts
    const candidateContext = AUTHORITATIVE_SHORTCUTS.find((s) => s.id === shortcutId)?.context || 'global';

    for (const auth of AUTHORITATIVE_SHORTCUTS) {
      if (auth.id === shortcutId) continue;
      if (this.disabledShortcuts.has(auth.id)) continue; // Disabled shortcut doesn't conflict

      const effectiveKey = this.getEffectiveKey(auth.id);
      if (this.normalizeKey(effectiveKey).toUpperCase() === normalizedCandidate) {
        // Same key, check if contexts can overlap
        const authCtx = auth.context;
        const canConflict =
          authCtx === candidateContext ||
          authCtx === 'global' ||
          candidateContext === 'global';

        if (canConflict) {
          const conflictLabel = isAr && auth.labelAr ? auth.labelAr : auth.defaultLabel;
          return {
            valid: false,
            reason: isAr
              ? `هذه التوليفة مستخدمة بالفعل للإجراء « ${conflictLabel} » (${auth.context}).`
              : `Cette combinaison est déjà attribuée à « ${auth.defaultLabel} » (${auth.context}).`,
          };
        }
      }
    }

    return { valid: true };
  }

  public setCustomShortcut(
    id: string,
    newKey: string,
    language: 'fr' | 'ar' = 'fr'
  ): { success: boolean; error?: string } {
    const validation = this.validateCustomKey(id, newKey, language);
    if (!validation.valid) {
      return { success: false, error: validation.reason };
    }

    this.customKeyMap.set(id, newKey);
    this.disabledShortcuts.delete(id); // Re-enable if customized
    this.persistCustomPreferences();

    // Update active registered shortcuts if present
    const existing = this.shortcuts.get(id);
    if (existing) {
      existing.key = newKey;
      existing.disabled = false;
    }

    this.notifyListeners();
    return { success: true };
  }

  public toggleShortcutDisabled(id: string): boolean {
    if (this.disabledShortcuts.has(id)) {
      this.disabledShortcuts.delete(id);
    } else {
      this.disabledShortcuts.add(id);
    }
    this.persistCustomPreferences();

    const existing = this.shortcuts.get(id);
    if (existing) {
      existing.disabled = this.disabledShortcuts.has(id);
    }

    this.notifyListeners();
    return !this.disabledShortcuts.has(id);
  }

  public resetToDefaults() {
    this.customKeyMap.clear();
    this.disabledShortcuts.clear();
    this.persistCustomPreferences();

    // Reset all registered shortcuts to defaults
    AUTHORITATIVE_SHORTCUTS.forEach((auth) => {
      const existing = this.shortcuts.get(auth.id);
      if (existing) {
        existing.key = auth.defaultKey;
        existing.disabled = false;
      }
    });

    this.notifyListeners();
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

  public register(shortcut: ShortcutDefinition): () => void {
    const effectiveKey = this.customKeyMap.get(shortcut.id) || shortcut.key;
    const isDisabled = this.disabledShortcuts.has(shortcut.id) || Boolean(shortcut.disabled);

    const fullDef: ShortcutDefinition = {
      ...shortcut,
      key: effectiveKey,
      disabled: isDisabled,
    };

    this.shortcuts.set(shortcut.id, fullDef);
    this.notifyListeners();

    return () => {
      this.shortcuts.delete(shortcut.id);
      this.notifyListeners();
    };
  }

  public registerMany(shortcuts: ShortcutDefinition[]): () => void {
    shortcuts.forEach((sc) => {
      const effectiveKey = this.customKeyMap.get(sc.id) || sc.key;
      const isDisabled = this.disabledShortcuts.has(sc.id) || Boolean(sc.disabled);

      this.shortcuts.set(sc.id, {
        ...sc,
        key: effectiveKey,
        disabled: isDisabled,
      });
    });

    this.notifyListeners();

    return () => {
      shortcuts.forEach((sc) => this.shortcuts.delete(sc.id));
      this.notifyListeners();
    };
  }

  public getAllShortcuts(): ShortcutDefinition[] {
    return Array.from(this.shortcuts.values());
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private pendingNotification: number | null = null;

  private notifyListeners() {
    if (this.pendingNotification !== null) return;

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

  public normalizeKey(pattern: string): string {
    return pattern
      .split('+')
      .map((p) => p.trim())
      .filter(Boolean)
      .join('+');
  }

  public matches(e: KeyboardEvent, keyPattern: string): boolean {
    const parts = keyPattern.split('+').map((p) => p.trim());
    const needsCtrl = parts.includes('Ctrl') || parts.includes('Control') || parts.includes('Cmd');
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

    // Standardized key mappings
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

    // Native copy protection:
    // If Ctrl+C / Cmd+C is pressed and the user has selected text in the DOM, preserve native copy!
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !e.altKey) {
      const selection = typeof window !== 'undefined' ? window.getSelection() : null;
      if (selection && selection.toString().trim().length > 0) {
        return; // Let browser perform native clipboard copy
      }
    }

    // Modal Priority & Isolation Rule:
    // When a modal or dialogue is open, background page and global navigation shortcuts are strictly blocked!
    // Only shortcuts registered specifically for context 'modal' (e.g. Escape to close, Ctrl+Enter to submit) run.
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
          return;
        }
      }
      return; // Do not fall through to background shortcuts while modal is open
    }

    // Normal non-modal context: check current context (e.g. 'patients', 'billing'), then fall back to 'global'
    const currentContext = this.getCurrentContext();
    const contextsToCheck = currentContext !== 'global' ? [currentContext, 'global'] : ['global'];

    for (const ctx of contextsToCheck) {
      for (const shortcut of this.shortcuts.values()) {
        if (shortcut.disabled) continue;

        const shortcutCtx = shortcut.context || 'global';
        if (shortcutCtx !== ctx) continue;

        if (this.matches(e, shortcut.key)) {
          // Input element safety rule:
          // Global navigation shortcuts must NEVER fire while typing in textfields or textareas!
          if (isTyping && !shortcut.allowInInput) {
            continue;
          }

          // Focused button space protection
          if (isButton && (shortcut.key === 'Space' || shortcut.key === ' ') && !shortcut.allowInInput) {
            continue;
          }

          // Found matching shortcut
          e.preventDefault();
          e.stopPropagation();

          try {
            shortcut.action(e);
          } catch (err) {
            console.error(`[ShortcutRegistry] Error executing shortcut ${shortcut.id} (${shortcut.key}):`, err);
          }
          return;
        }
      }
    }
  };
}

export const shortcutRegistry = new ShortcutRegistry();
