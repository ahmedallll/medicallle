/**
 * MediFlow DZ — Global Command Palette (Ctrl + K)
 * Fast, keyboard-driven action and navigation search overlay inspired by modern IDE command palettes.
 * Features fuzzy matching, arrow navigation, Enter to execute, Escape to dismiss,
 * role authorization filtering, and bilingual (FR / AR / EN) search indexing.
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  LayoutDashboard,
  Users,
  Stethoscope,
  CalendarDays,
  FileSignature,
  Pill,
  FileText,
  CreditCard,
  BarChart3,
  MessageSquare,
  Archive,
  Settings,
  ShieldCheck,
  UserCheck,
  Tv,
  HelpCircle,
  PlusCircle,
  Sparkles,
  ArrowRight,
  CornerDownLeft,
} from 'lucide-react';
import { shortcutRegistry, isShortcutAllowedForActor } from '../../services/shortcutRegistry';
import { useAuth } from '../../context/AuthContext';
import { useLicense } from '../../context/LicenseContext';
import { useTranslation } from '../../i18n/LanguageContext';
import { StorageRepository } from '../../services/storage';

export interface CommandItem {
  id: string;
  title: string;
  subtitle?: string;
  category: 'navigation' | 'actions' | 'general';
  icon: React.ElementType;
  shortcut?: string;
  keywords: string[];
  action: () => void;
  requiredRole?: 'ADMIN' | 'DOCTOR' | 'SECRETARY';
}

interface CommandPaletteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate: (module: string) => void;
  onOpenNewPatient: () => void;
  onOpenNewConsultation: () => void;
  onOpenNewAppointment: () => void;
  onOpenNewPrescription?: () => void;
  onOpenNewDocument?: () => void;
  onOpenNewPayment?: () => void;
  onOpenTvMode: () => void;
  onOpenAIAssistant: () => void;
  onOpenHelp: () => void;
  onSelectPatient?: (patientId: string) => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  onClose,
  onNavigate,
  onOpenNewPatient,
  onOpenNewConsultation,
  onOpenNewAppointment,
  onOpenNewPrescription,
  onOpenNewDocument,
  onOpenNewPayment,
  onOpenTvMode,
  onOpenAIAssistant,
  onOpenHelp,
  onSelectPatient,
}) => {
  const { t, language, dir } = useTranslation();
  const { actor, isSoloEdition: authSolo } = useAuth();
  const { isSoloEdition: licenseSolo } = useLicense();
  const isSoloEdition = authSolo || licenseSolo;
  const isAr = language === 'ar';

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Isolate keyboard context when command palette is open
  useEffect(() => {
    if (!isOpen) return;
    const unregisterModal = shortcutRegistry.pushModalContext();
    return () => {
      unregisterModal();
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [isOpen]);

  // Construct all available commands
  const allCommands = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      // Navigation
      {
        id: 'nav.dashboard',
        title: isAr ? 'لوحة التحكم' : 'Ouvrir le Tableau de bord',
        subtitle: isAr ? 'مؤشرات اليوم والنشاط العام' : 'Vue d\'ensemble des consultations et chiffres clés',
        category: 'navigation',
        icon: LayoutDashboard,
        shortcut: shortcutRegistry.getEffectiveKey('nav.dashboard'),
        keywords: ['tableau', 'bord', 'dashboard', 'accueil', 'home', 'stats', 'لوحة', 'تحكم'],
        action: () => {
          onNavigate('dashboard');
          onClose();
        },
      },
      {
        id: 'nav.patients',
        title: isAr ? 'ملفات المرضى' : 'Ouvrir la liste des Patients',
        subtitle: isAr ? 'البحث في قاعدة بيانات المرضى' : 'Répertoire et dossiers médicaux',
        category: 'navigation',
        icon: Users,
        shortcut: shortcutRegistry.getEffectiveKey('nav.patients'),
        keywords: ['patients', 'dossier', 'malade', 'fiche', 'مرضى', 'ملفات', 'مريض'],
        action: () => {
          onNavigate('patients');
          onClose();
        },
      },
      {
        id: 'nav.consultations',
        title: isAr ? 'سجل الفحوصات الطبية' : 'Ouvrir les Consultations',
        subtitle: isAr ? 'سجل الفحوصات والتشخيص' : 'Historique clinique et actes médicaux',
        category: 'navigation',
        icon: Stethoscope,
        shortcut: shortcutRegistry.getEffectiveKey('nav.consultations'),
        keywords: ['consultation', 'examen', 'diagnostic', 'visite', 'فحص', 'فحوصات', 'استشارة'],
        action: () => {
          onNavigate('consultations');
          onClose();
        },
      },
      {
        id: 'nav.appointments',
        title: isAr ? 'جدول المواعيد' : 'Ouvrir les Rendez-vous',
        subtitle: isAr ? 'إدارة المواعيد والرزنامة' : 'Calendrier et planning des visites',
        category: 'navigation',
        icon: CalendarDays,
        shortcut: shortcutRegistry.getEffectiveKey('nav.appointments'),
        keywords: ['rdv', 'rendez-vous', 'planning', 'agenda', 'calendrier', 'مواعيد', 'موعد'],
        action: () => {
          onNavigate('appointments');
          onClose();
        },
      },
      {
        id: 'nav.waiting_room',
        title: isAr ? 'قاعة الانتظار' : 'Ouvrir la File d\'attente',
        subtitle: isAr ? 'مناداة المرضى وطابور الانتظار' : 'Gestion des arrivées et appel patient',
        category: 'navigation',
        icon: UserCheck,
        shortcut: shortcutRegistry.getEffectiveKey('nav.waiting_room'),
        keywords: ['attente', 'file', 'salle', 'ticket', 'appel', 'انتظار', 'طابور', 'مناداة'],
        action: () => {
          onNavigate('waiting_room');
          onClose();
        },
      },
      {
        id: 'nav.prescriptions',
        title: isAr ? 'الوصفات الطبية' : 'Ouvrir les Ordonnances',
        subtitle: isAr ? 'إدارة الوصفات والجرعات' : 'Historique et impression des ordonnances',
        category: 'navigation',
        icon: FileSignature,
        shortcut: shortcutRegistry.getEffectiveKey('nav.prescriptions'),
        keywords: ['ordonnance', 'prescription', 'médicament', 'posologie', 'وصفة', 'وصفات'],
        action: () => {
          onNavigate('prescriptions');
          onClose();
        },
      },
      {
        id: 'nav.medications',
        title: isAr ? 'دليل الأدوية' : 'Ouvrir le Catalogue Médicaments',
        subtitle: isAr ? 'القاموس الصيدلاني الجزائري' : 'Nomenclature pharmaceutique nationale',
        category: 'navigation',
        icon: Pill,
        shortcut: shortcutRegistry.getEffectiveKey('nav.medications'),
        keywords: ['médicament', 'catalogue', 'dci', 'pharmacie', 'dosage', 'أدوية', 'دواء'],
        action: () => {
          onNavigate('medications');
          onClose();
        },
      },
      {
        id: 'nav.documents',
        title: isAr ? 'الوثائق والشهادات الطبية' : 'Ouvrir les Documents Médicaux',
        subtitle: isAr ? 'شهادات طبية وعطل مرضية' : 'Certificats de bonne santé, arrêts de travail',
        category: 'navigation',
        icon: FileText,
        shortcut: shortcutRegistry.getEffectiveKey('nav.documents'),
        keywords: ['document', 'certificat', 'arrêt', 'lettre', 'bilan', 'وثائق', 'شهادة', 'عطلة'],
        action: () => {
          onNavigate('documents');
          onClose();
        },
      },
      {
        id: 'nav.billing',
        title: isAr ? 'الصندوق والفوترة' : 'Ouvrir la Caisse & Facturation',
        subtitle: isAr ? 'متابعة المداخيل ومستحقات الأتعاب' : 'Gestion des règlements et créances',
        category: 'navigation',
        icon: CreditCard,
        shortcut: shortcutRegistry.getEffectiveKey('nav.billing'),
        keywords: ['caisse', 'facturation', 'paiement', 'argent', 'recette', 'صندوق', 'فوترة', 'دفع'],
        action: () => {
          onNavigate('billing');
          onClose();
        },
      },
      {
        id: 'nav.statistics',
        title: isAr ? 'الإحصائيات والتقارير' : 'Ouvrir les Statistiques',
        subtitle: isAr ? 'الرسوم البيانية وحصيلة النشاط' : 'Rapports d\'activité et graphiques de progression',
        category: 'navigation',
        icon: BarChart3,
        shortcut: shortcutRegistry.getEffectiveKey('nav.statistics'),
        keywords: ['statistiques', 'rapports', 'bilan', 'graphiques', 'chiffres', 'إحصائيات', 'تقارير'],
        action: () => {
          onNavigate('statistics');
          onClose();
        },
      },
      {
        id: 'nav.messages',
        title: isAr ? 'الرسائل الداخلية' : 'Ouvrir les Messages internes',
        subtitle: isAr ? 'المحادثة والتنسيق الداخلي' : 'Communication entre médecin et secrétariat',
        category: 'navigation',
        icon: MessageSquare,
        shortcut: shortcutRegistry.getEffectiveKey('nav.messages'),
        keywords: ['message', 'messagerie', 'communication', 'interne', 'chat', 'رسائل', 'محادثة'],
        action: () => {
          onNavigate('messages');
          onClose();
        },
      },
      {
        id: 'nav.archives',
        title: isAr ? 'الأرشيف الطبي' : 'Ouvrir les Archives',
        subtitle: isAr ? 'السجلات المحفوظة والمسترجعة' : 'Dossiers et éléments archivés',
        category: 'navigation',
        icon: Archive,
        shortcut: shortcutRegistry.getEffectiveKey('nav.archives'),
        keywords: ['archive', 'sauvegarde', 'historique', 'restaurer', 'أرشيف', 'استرجاع'],
        action: () => {
          onNavigate('archives');
          onClose();
        },
      },
      {
        id: 'nav.settings',
        title: isAr ? 'إعدادات العيادة' : 'Ouvrir les Paramètres',
        subtitle: isAr ? 'الترويسة والطابعات والنسخ الاحتياطي' : 'Configuration générale, logo et options',
        category: 'navigation',
        icon: Settings,
        shortcut: shortcutRegistry.getEffectiveKey('nav.settings'),
        keywords: ['paramètres', 'settings', 'configuration', 'options', 'logo', 'إعدادات', 'خيارات'],
        action: () => {
          onNavigate('settings');
          onClose();
        },
      },
      {
        id: 'nav.users',
        title: isAr ? 'إدارة المستخدمين' : 'Gestion des Utilisateurs',
        subtitle: isAr ? 'الصلاحيات وحسابات الأمانة' : 'Comptes d\'accès, mots de passe et rôles',
        category: 'navigation',
        icon: ShieldCheck,
        shortcut: shortcutRegistry.getEffectiveKey('nav.users'),
        keywords: ['utilisateurs', 'users', 'comptes', 'sécurité', 'rôles', 'مستخدمين', 'حسابات'],
        requiredRole: 'ADMIN',
        action: () => {
          onNavigate('users');
          onClose();
        },
      },

      // Quick Creation Actions
      {
        id: 'action.new_patient',
        title: isAr ? 'تسجيل مريض جديد' : 'Créer un Nouveau Patient',
        subtitle: isAr ? 'إدخال البيانات الشخصية والطبية' : 'Formulaire d\'admission et antécédents',
        category: 'actions',
        icon: PlusCircle,
        shortcut: shortcutRegistry.getEffectiveKey('action.new_patient'),
        keywords: ['nouveau', 'patient', 'créer', 'ajouter', 'مريض', 'جديد', 'إضافة'],
        action: () => {
          onClose();
          onOpenNewPatient();
        },
      },
      {
        id: 'action.new_consultation',
        title: isAr ? 'بدء فحص طبي جديد' : 'Nouvelle Consultation',
        subtitle: isAr ? 'فتح استمارة فحص وتشخيص' : 'Examen clinique, constantes et diagnostic',
        category: 'actions',
        icon: Stethoscope,
        shortcut: shortcutRegistry.getEffectiveKey('action.new_consultation'),
        keywords: ['nouvelle', 'consultation', 'examen', 'motif', 'فحص', 'جديد', 'استشارة'],
        action: () => {
          onClose();
          onOpenNewConsultation();
        },
      },
      {
        id: 'action.new_appointment',
        title: isAr ? 'حجز موعد جديد' : 'Nouveau Rendez-vous',
        subtitle: isAr ? 'إضافة موعد في المفكرة' : 'Sélectionner date, heure et patient',
        category: 'actions',
        icon: CalendarDays,
        shortcut: shortcutRegistry.getEffectiveKey('action.new_appointment'),
        keywords: ['nouveau', 'rendez-vous', 'rdv', 'date', 'موعد', 'جديد', 'حجز'],
        action: () => {
          onClose();
          onOpenNewAppointment();
        },
      },
      {
        id: 'action.new_prescription',
        title: isAr ? 'تحرير وصفة طبية جديدة' : 'Nouvelle Ordonnance',
        subtitle: isAr ? 'وصفة أدوية وجرعات علاجية' : 'Rédiger une prescription médicale',
        category: 'actions',
        icon: FileSignature,
        shortcut: shortcutRegistry.getEffectiveKey('action.new_prescription'),
        keywords: ['nouvelle', 'ordonnance', 'médicament', 'traitement', 'وصفة', 'جديدة', 'علاج'],
        requiredRole: 'DOCTOR',
        action: () => {
          onClose();
          if (onOpenNewPrescription) {
            onOpenNewPrescription();
          } else {
            onNavigate('prescriptions');
          }
        },
      },
      {
        id: 'action.new_document',
        title: isAr ? 'تحرير وثيقة طبية' : 'Nouveau Document Médical',
        subtitle: isAr ? 'شهادة طبية أو عطل مرضي' : 'Créer certificat ou lettre d\'orientation',
        category: 'actions',
        icon: FileText,
        shortcut: shortcutRegistry.getEffectiveKey('action.new_document'),
        keywords: ['nouveau', 'document', 'certificat', 'arrêt', 'شهادة', 'وثيقة'],
        action: () => {
          onClose();
          if (onOpenNewDocument) {
            onOpenNewDocument();
          } else {
            onNavigate('documents');
          }
        },
      },
      {
        id: 'action.new_invoice',
        title: isAr ? 'تسجيل وصل دفع / فاتورة' : 'Nouvel Encaissement / Facture',
        subtitle: isAr ? 'تسجيل أتعاب أو تحصيل مبلغ' : 'Règlement d\'honoraires ou acte médical',
        category: 'actions',
        icon: CreditCard,
        shortcut: shortcutRegistry.getEffectiveKey('action.new_invoice'),
        keywords: ['nouvelle', 'facture', 'paiement', 'encaissement', 'فاتورة', 'دفع', 'وصل'],
        action: () => {
          onClose();
          if (onOpenNewPayment) {
            onOpenNewPayment();
          } else {
            onNavigate('billing');
          }
        },
      },

      // General / Utility
      {
        id: 'general.search_patients',
        title: isAr ? 'بحث سريع عن مريض' : 'Rechercher un Patient (En-tête)',
        subtitle: isAr ? 'التركيز على شريط البحث الرئيسي' : 'Activer le champ de recherche globale',
        category: 'general',
        icon: Search,
        shortcut: shortcutRegistry.getEffectiveKey('general.search_patients'),
        keywords: ['recherche', 'trouver', 'chercher', 'patient', 'بحث', 'إيجاد'],
        action: () => {
          onClose();
          const searchInput = document.getElementById('global-patient-search-input') as HTMLInputElement | null;
          if (searchInput) {
            searchInput.focus();
            searchInput.select();
          }
        },
      },
      {
        id: 'general.tv_mode',
        title: isAr ? 'شاشة قاعة الانتظار TV' : 'Afficher l\'Écran TV Salle d\'attente',
        subtitle: isAr ? 'عرض الطابور على شاشة كبيرة' : 'Mode grand écran pour affichage en salle',
        category: 'general',
        icon: Tv,
        keywords: ['tv', 'écran', 'salle', 'attente', 'télé', 'شاشة', 'تلفاز'],
        action: () => {
          onClose();
          onOpenTvMode();
        },
      },
      {
        id: 'general.ai_assistant',
        title: isAr ? 'المساعد الذكي MediFlow AI' : 'Assistant IA Médical MediFlow',
        subtitle: isAr ? 'مساعد الذكاء الاصطناعي للعيادة' : 'Questions sur les dossiers, synthèse et statistiques',
        category: 'general',
        icon: Sparkles,
        keywords: ['ai', 'ia', 'assistant', 'intelligence', 'ذكاء', 'مساعد'],
        action: () => {
          onClose();
          onOpenAIAssistant();
        },
      },
      {
        id: 'general.help',
        title: isAr ? 'دليل اختصارات لوحة المفاتيح' : 'Guide des Raccourcis Clavier',
        subtitle: isAr ? 'عرض كافة الاختصارات والتخصيص' : 'Afficher l\'aide interactive et le tableau des touches',
        category: 'general',
        icon: HelpCircle,
        shortcut: shortcutRegistry.getEffectiveKey('general.help'),
        keywords: ['aide', 'raccourcis', 'clavier', 'help', 'shortcuts', 'مساعدة', 'اختصارات'],
        action: () => {
          onClose();
          onOpenHelp();
        },
      },
    ];

    // Filter according to user effective permissions and commercial edition
    return list.filter(
      (cmd) => !(isSoloEdition && cmd.id === 'nav.users') && isShortcutAllowedForActor(cmd.id, actor)
    );
  }, [
    isAr,
    actor,
    isSoloEdition,
    onNavigate,
    onClose,
    onOpenNewPatient,
    onOpenNewConsultation,
    onOpenNewAppointment,
    onOpenNewPrescription,
    onOpenNewDocument,
    onOpenNewPayment,
    onOpenTvMode,
    onOpenAIAssistant,
    onOpenHelp,
  ]);

  // Live filtered commands matching query
  const filteredCommands = useMemo(() => {
    if (!query.trim()) {
      return allCommands;
    }

    const q = query.toLowerCase().trim();
    return allCommands
      .map((cmd) => {
        let score = 0;
        const titleLower = cmd.title.toLowerCase();
        const subtitleLower = (cmd.subtitle || '').toLowerCase();

        if (titleLower.startsWith(q)) {
          score += 100;
        } else if (titleLower.includes(q)) {
          score += 50;
        }

        if (subtitleLower.includes(q)) {
          score += 20;
        }

        if (cmd.keywords.some((k) => k.toLowerCase().includes(q))) {
          score += 30;
        }

        if (cmd.shortcut?.toLowerCase().includes(q)) {
          score += 15;
        }

        return { cmd, score };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.cmd);
  }, [allCommands, query]);

  // Keep selected index within bounds
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Keyboard navigation inside command palette
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (filteredCommands.length > 0 ? (prev + 1) % filteredCommands.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (filteredCommands.length > 0 ? (prev - 1 + filteredCommands.length) % filteredCommands.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredCommands[selectedIndex]) {
        filteredCommands[selectedIndex].action();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div
      dir={dir}
      className="fixed inset-0 z-[120] flex items-start justify-center pt-20 px-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh] my-auto transition-all"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Search Input Bar */}
        <div className="relative px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3 bg-slate-50/80 dark:bg-slate-950/80">
          <Search className="w-5 h-5 text-blue-600 dark:text-cyan-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              isAr
                ? 'اكتب أمراً أو ابحث عن وحدة طبية... (مثال: مريض، فحص، وصفة، F1)'
                : 'Tapez une commande ou cherchez un module... (ex: Patient, Ordonnance, RDV, F1)'
            }
            className="flex-1 bg-transparent border-0 text-sm font-semibold text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-2 py-0.5 text-[10px] font-mono font-bold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700 rounded-md shadow-xs">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div
          ref={listRef}
          className="p-2 overflow-y-auto max-h-[60vh] divide-y divide-slate-100 dark:divide-slate-800/60"
        >
          {filteredCommands.length === 0 ? (
            <div className="p-8 text-center text-slate-400 dark:text-slate-500 text-xs">
              {isAr ? 'لم يتم العثور على أي أمر مطابق' : 'Aucune commande trouvée'}
            </div>
          ) : (
            filteredCommands.map((cmd, idx) => {
              const isSelected = idx === selectedIndex;
              const Icon = cmd.icon;

              return (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => cmd.action()}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-start flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-cyan-200'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        isSelected
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-xs truncate">{cmd.title}</div>
                      {cmd.subtitle && (
                        <div className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-0.5">
                          {cmd.subtitle}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {cmd.shortcut && (
                      <div className="flex items-center gap-1">
                        {cmd.shortcut.split('+').map((part, pIdx) => (
                          <kbd
                            key={pIdx}
                            className={`px-1.5 py-0.5 text-[10px] font-mono font-bold rounded border shadow-xs ${
                              isSelected
                                ? 'bg-blue-700 text-cyan-200 border-blue-600'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {part}
                          </kbd>
                        ))}
                      </div>
                    )}
                    {isSelected && (
                      <CornerDownLeft className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400 shrink-0" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Navigation Hints */}
        <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between shrink-0 select-none">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1 py-0.5 bg-slate-200 dark:bg-slate-800 rounded text-[10px]">↑</kbd>
              <kbd className="px-1 py-0.5 bg-slate-200 dark:bg-slate-800 rounded text-[10px]">↓</kbd>
              <span className="ms-1">{isAr ? 'للتنقل' : 'Naviguer'}</span>
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-slate-200 dark:bg-slate-800 rounded text-[10px]">↵</kbd>
              <span className="ms-1">{isAr ? 'للتنفيذ' : 'Exécuter'}</span>
            </span>
          </div>
          <div>
            <span className="font-mono text-xs font-bold text-blue-600 dark:text-cyan-400">
              {filteredCommands.length}
            </span>{' '}
            {isAr ? 'أمر متاح' : 'actions'}
          </div>
        </div>
      </div>
    </div>
  );
};
