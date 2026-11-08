import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Send,
  Bot,
  Sparkles,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  HelpCircle,
  MessageSquare,
  ImagePlus,
  Users,
  Stethoscope,
  Calendar,
  FileText,
  FileCheck,
  CreditCard,
  Pill,
  Activity,
  Plus,
  Trash2,
  Check,
  ExternalLink,
  ChevronRight,
  Info,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { ASSISTANT_CONFIG } from '../../config/assistant';
import { AssistantDataService } from '../../services/assistantDataService';
import {
  VisionExtractionService,
  CATEGORY_DEFINITIONS,
  ListCategory,
  ExtractedRecordRow,
  ExtractionResult,
} from '../../services/visionExtractionService';

export type MessageType = 'text' | 'image_analysis_request' | 'image_analysis_result' | 'import_result';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  type?: MessageType;
  text: string;
  timestamp: string;
  category?: ListCategory;
  imageAttachments?: { name: string; preview: string; size: number }[];
  resultData?: ExtractionResult;
  importData?: {
    importedCount: number;
    skippedCount: number;
    errorCount: number;
    category: ListCategory;
  };
}

interface AIAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateModule?: (module: string) => void;
}

export const AIAssistantModal: React.FC<AIAssistantModalProps> = ({ isOpen, onClose, onNavigateModule }) => {
  const { t, language, dir } = useTranslation();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isAnalyzingImage, setIsAnalyzingImage] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<'available' | 'connecting' | 'offline' | 'error'>('available');

  const [privacyAccepted, setPrivacyAccepted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mediflow.ai_privacy_accepted') === 'true';
    } catch {
      return false;
    }
  });

  // Image attachment state
  const [selectedImages, setSelectedImages] = useState<{ file: File; preview: string; name: string; size: number }[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<ListCategory | null>(null);
  const [showCategorySelector, setShowCategorySelector] = useState(false);

  // Advanced Thinking Mode state
  const [thinkingMode, setThinkingMode] = useState<'rapide' | 'approfondi' | 'maximum'>(() => {
    try {
      return (localStorage.getItem('mediflow.ai_thinking_mode') as any) || 'approfondi';
    } catch {
      return 'approfondi';
    }
  });

  const handleThinkingModeChange = (mode: 'rapide' | 'approfondi' | 'maximum') => {
    setThinkingMode(mode);
    try {
      localStorage.setItem('mediflow.ai_thinking_mode', mode);
    } catch {}
  };

  // Confirmation modal state
  const [confirmModalData, setConfirmModalData] = useState<{
    messageId: string;
    category: ListCategory;
    rows: ExtractedRecordRow[];
  } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Category choices with icons
  const categoryChoices: { id: ListCategory; labelFr: string; labelAr: string; icon: React.FC<{ className?: string }> }[] = [
    { id: 'patients', labelFr: 'Liste de patients', labelAr: 'قائمة المرضى', icon: Users },
    { id: 'consultations', labelFr: 'Liste de consultations', labelAr: 'قائمة الاستشارات', icon: Stethoscope },
    { id: 'appointments', labelFr: 'Liste de rendez-vous', labelAr: 'قائمة المواعيد', icon: Calendar },
    { id: 'prescriptions', labelFr: "Liste d'ordonnances", labelAr: 'قائمة الوصفات الطبية', icon: FileText },
    { id: 'documents', labelFr: 'Liste de documents médicaux', labelAr: 'قائمة الوثائق الطبية', icon: FileCheck },
    { id: 'payments', labelFr: 'Liste de paiements', labelAr: 'قائمة المدفوعات', icon: CreditCard },
    { id: 'medicines', labelFr: 'Liste de médicaments', labelAr: 'قائمة الأدوية', icon: Pill },
    { id: 'acts', labelFr: "Liste d'actes médicaux et tarifs", labelAr: 'قائمة الفحوصات والتعريفات', icon: Activity },
  ];

  // Map categories to navigation modules
  const categoryToModuleMap: Record<ListCategory, string> = {
    patients: 'patients',
    consultations: 'consultations',
    appointments: 'appointments',
    prescriptions: 'prescriptions',
    documents: 'documents',
    payments: 'billing',
    medicines: 'medications',
    acts: 'settings',
  };

  // Initial greeting and welcome message
  useEffect(() => {
    if (isOpen && messages.length === 0) {
      const welcomeText =
        language === 'ar'
          ? 'مرحباً بك في مساعد الذكاء الاصطناعي ميدي فلو (MediFlow DZ). كيف يمكنني مساعدتك في إدارة العيادة أو استيراد القوائم الطبية اليوم؟'
          : "Bonjour ! Je suis votre assistant virtuel MediFlow DZ. Comment puis-je vous aider dans l'administration du cabinet ou l'importation de vos listes médicales aujourd'hui ?";
      setMessages([
        {
          id: 'welcome-1',
          sender: 'assistant',
          type: 'text',
          text: welcomeText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    }
  }, [isOpen, language, messages.length]);

  // Auto scroll to bottom
  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isLoading, isAnalyzingImage, isOpen]);

  // Focus input on open
  useEffect(() => {
    if (isOpen && privacyAccepted && !showCategorySelector) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen, privacyAccepted, showCategorySelector]);

  // Cleanup preview object URLs
  useEffect(() => {
    return () => {
      selectedImages.forEach((img) => URL.revokeObjectURL(img.preview));
    };
  }, [selectedImages]);

  if (!isOpen) return null;

  const handlePrivacyAccept = () => {
    setPrivacyAccepted(true);
    try {
      localStorage.setItem('mediflow.ai_privacy_accepted', 'true');
    } catch {}
  };

  // Trigger file picker after user chooses a category
  const handleSelectCategory = (cat: ListCategory) => {
    setSelectedCategory(cat);
    setShowCategorySelector(false);
    setTimeout(() => {
      imageInputRef.current?.click();
    }, 150);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newImgs: { file: File; preview: string; name: string; size: number }[] = [];
    Array.from(files).forEach((file) => {
      if (file.size <= 10 * 1024 * 1024) {
        newImgs.push({
          file,
          preview: URL.createObjectURL(file),
          name: file.name,
          size: file.size,
        });
      }
    });

    setSelectedImages((prev) => [...prev, ...newImgs]);
    if (imageInputRef.current) imageInputRef.current.value = '';
  };

  const removeImage = (index: number) => {
    setSelectedImages((prev) => {
      const copy = [...prev];
      URL.revokeObjectURL(copy[index].preview);
      copy.splice(index, 1);
      return copy;
    });
  };

  // SEND BUTTON HANDLER — Automatically branches between text and vision analysis
  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend !== undefined ? textToSend : inputText).trim();

    // If no text and no images, do nothing
    if (!text && selectedImages.length === 0) return;
    if (isLoading || isAnalyzingImage) return;

    // WORKFLOW A: VISION ANALYSIS IF IMAGES ARE ATTACHED
    if (selectedImages.length > 0) {
      if (!selectedCategory) {
        setShowCategorySelector(true);
        return;
      }

      const activeCategory = selectedCategory;
      const attachedImages = [...selectedImages];
      const categoryDef = CATEGORY_DEFINITIONS[activeCategory];

      // Add user message with image attachments and request type
      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        sender: 'user',
        type: 'image_analysis_request',
        text: text || `${language === 'ar' ? 'تحليل الصورة :' : 'Analyser cette image :'} ${language === 'ar' ? categoryDef.labelAr : categoryDef.labelFr}`,
        category: activeCategory,
        imageAttachments: attachedImages.map((img) => ({
          name: img.name,
          preview: img.preview,
          size: img.size,
        })),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, userMsg]);
      setInputText('');
      setSelectedImages([]);
      setSelectedCategory(null);
      setIsLoading(true);
      setIsAnalyzingImage(true);
      setConnectionStatus('connecting');

      try {
        // Execute real vision extraction (multimodal vision request + OCR parser)
        const extractionResult = await VisionExtractionService.analyzeImage(
          activeCategory,
          attachedImages.map((i) => i.file),
          text
        );

        setConnectionStatus('available');
        const assistantReply: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          sender: 'assistant',
          type: 'image_analysis_result',
          text: extractionResult.summaryMessage,
          category: activeCategory,
          resultData: extractionResult,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        setMessages((prev) => [...prev, assistantReply]);
      } catch (err: any) {
        setConnectionStatus('offline');
        const errorText =
          err?.message && !err.message.includes('fetch')
            ? err.message
            : t('ai.analysisFailed', "Impossible d'analyser l'image. Veuillez réessayer.");

        const errorReply: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          sender: 'assistant',
          type: 'text',
          text: errorText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        setMessages((prev) => [...prev, errorReply]);
      } finally {
        setIsLoading(false);
        setIsAnalyzingImage(false);
      }
      return;
    }

    // WORKFLOW B: NORMAL TEXT CHAT (NO IMAGES ATTACHED)
    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      type: 'text',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    if (textToSend === undefined) {
      setInputText('');
    }
    setIsLoading(true);
    setConnectionStatus('connecting');

    try {
      const safeContext = await AssistantDataService.buildSafeAssistantContext();
      const recentHistory = updatedMessages.slice(-6).map((m) => ({
        role: m.sender === 'user' ? 'user' : 'assistant',
        content: m.text,
      }));

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), ASSISTANT_CONFIG.TIMEOUT_MS || 30000);

      const res = await fetch(ASSISTANT_CONFIG.ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `${safeContext}\n\nQuestion de l'utilisateur: ${text}`,
          history: recentHistory,
          thinkingMode,
        }),
        signal: controller.signal,
      }).finally(() => clearTimeout(timeoutId));

      if (res.ok) {
        const json = await res.json().catch(() => null);
        const reply = json?.reply || json?.message || json?.response;
        if (reply) {
          setConnectionStatus('available');
          setMessages((prev) => [
            ...prev,
            {
              id: (Date.now() + 1).toString(),
              sender: 'assistant',
              type: 'text',
              text: reply,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            },
          ]);
          setIsLoading(false);
          return;
        }
      }
      throw new Error('Réponse serveur invalide');
    } catch {
      // Fallback to local intelligent assistant logic for clinical stats questions
      setConnectionStatus('offline');
      const fallbackReply = await AssistantDataService.getLocalFallbackAnswer(text, language);
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          sender: 'assistant',
          type: 'text',
          text: fallbackReply,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleNewConversation = () => {
    const welcomeText =
      language === 'ar'
        ? 'مرحباً بك مجدداً. كيف يمكنني مساعدتك اليوم؟'
        : 'Nouvelle conversation démarrée. Que souhaitez-vous savoir ou importer ?';
    setMessages([
      {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        type: 'text',
        text: welcomeText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  // UPDATE INLINE CELL VALUE IN EXTRACTED RESULTS
  const handleUpdateCell = (messageId: string, rowId: string, fieldKey: string, newValue: any) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const updatedRows = msg.resultData.rows.map((row) => {
          if (row._rowId !== rowId) return row;
          const updatedRow = { ...row, [fieldKey]: newValue };
          // Remove from uncertain fields if filled
          if (newValue && updatedRow._uncertainFields.includes(fieldKey)) {
            updatedRow._uncertainFields = updatedRow._uncertainFields.filter((f) => f !== fieldKey);
          }
          return updatedRow;
        });

        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            rows: updatedRows,
            uncertainCount: updatedRows.filter((r) => r._uncertainFields.length > 0).length,
          },
        };
      })
    );
  };

  // TOGGLE ROW SELECTION
  const handleToggleSelectRow = (messageId: string, rowId: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const updatedRows = msg.resultData.rows.map((row) => {
          if (row._rowId !== rowId) return row;
          return { ...row, _selected: !row._selected };
        });
        return {
          ...msg,
          resultData: { ...msg.resultData, rows: updatedRows },
        };
      })
    );
  };

  // DELETE ROW FROM TABLE
  const handleDeleteRow = (messageId: string, rowId: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const updatedRows = msg.resultData.rows.filter((row) => row._rowId !== rowId);
        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            totalDetected: updatedRows.length,
            rows: updatedRows,
            uncertainCount: updatedRows.filter((r) => r._uncertainFields.length > 0).length,
          },
        };
      })
    );
  };

  // ADD MANUAL ROW
  const handleAddRow = (messageId: string, category: ListCategory) => {
    const schema = CATEGORY_DEFINITIONS[category];
    const newRow: ExtractedRecordRow = {
      _rowId: `manual-row-${Date.now()}`,
      _selected: true,
      _uncertainFields: [],
    };
    schema.fields.forEach((f) => {
      newRow[f.key] = f.type === 'select' && f.options?.[0] ? f.options[0].value : '';
    });

    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const updatedRows = [...msg.resultData.rows, newRow];
        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            totalDetected: updatedRows.length,
            rows: updatedRows,
          },
        };
      })
    );
  };

  // INITIATE IMPORT CONFIRMATION
  const handleInitiateImport = (messageId: string, category: ListCategory, rows: ExtractedRecordRow[]) => {
    const selected = rows.filter((r) => r._selected);
    if (selected.length === 0) return;
    setConfirmModalData({
      messageId,
      category,
      rows: selected,
    });
  };

  // CONFIRM AND EXECUTE TRANSACTIONAL IMPORT INTO SQLITE
  const handleConfirmImport = async () => {
    if (!confirmModalData) return;
    const { category, rows } = confirmModalData;
    setIsLoading(true);

    try {
      const outcome = await VisionExtractionService.importApprovedRecords(category, rows);
      setConfirmModalData(null);

      const categoryDef = CATEGORY_DEFINITIONS[category];
      const importSuccessMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        type: 'import_result',
        text: `${language === 'ar' ? 'تمت عملية الاستيراد بنجاح' : 'Importation terminée avec succès'} : ${outcome.importedCount} ${outcome.importedCount === 1 ? 'enregistrement ajouté' : 'enregistrements ajoutés'} dans ${language === 'ar' ? categoryDef.moduleNameAr : categoryDef.moduleNameFr}.`,
        category,
        importData: {
          importedCount: outcome.importedCount,
          skippedCount: outcome.skippedCount,
          errorCount: outcome.errorCount,
          category,
        },
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, importSuccessMsg]);
    } catch (err: any) {
      alert(`Erreur d'importation: ${err?.message || 'Erreur inconnue'}`);
    } finally {
      setIsLoading(false);
    }
  };

  const suggestedQuestions = [
    t('ai.suggest1', "Combien de rendez-vous avons-nous aujourd'hui ?"),
    t('ai.suggest2', 'Combien de patients attendent actuellement ?'),
    t('ai.suggest3', 'Combien de consultations ont été enregistrées ce mois-ci ?'),
    t('ai.suggest4', "Quel est le montant total des paiements aujourd'hui ?"),
    t('ai.suggest5', 'Comment créer une nouvelle ordonnance ?'),
  ];

  return createPortal(
    <div
      dir={dir}
      className="fixed inset-0 z-50 bg-white dark:bg-slate-900 flex flex-col w-screen h-screen overflow-hidden animate-in fade-in duration-150 relative"
    >
        {/* CATEGORY SELECTOR MODAL / PANEL */}
        {showCategorySelector && (
          <div className="absolute inset-0 z-50 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-6 flex flex-col items-center justify-center animate-in fade-in zoom-in-95 duration-200">
            <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400">
                    <ImagePlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-black text-slate-900 dark:text-white">
                      {t('ai.listTypePrompt', 'Que contient votre image ?')}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {language === 'ar'
                        ? 'اختر نوع القائمة لتطبيق قواعد الاستخراج والتحقق المناسبة'
                        : "Sélectionnez le type de liste pour appliquer le bon schéma d'extraction"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCategorySelector(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {categoryChoices.map((choice) => {
                  const Icon = choice.icon;
                  return (
                    <button
                      key={choice.id}
                      type="button"
                      onClick={() => handleSelectCategory(choice.id)}
                      className="p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:bg-blue-50 dark:hover:bg-blue-950/40 hover:border-blue-500 transition-all cursor-pointer flex flex-col items-center text-center gap-2 group shadow-2xs"
                    >
                      <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 flex items-center justify-center shadow-xs group-hover:scale-110 transition-transform">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 line-clamp-2">
                        {language === 'ar' ? choice.labelAr : choice.labelFr}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                <span>Formats supportés: PNG, JPG, JPEG, WEBP (Max 10 Mo)</span>
                <button
                  type="button"
                  onClick={() => setShowCategorySelector(false)}
                  className="px-4 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold hover:bg-slate-200 cursor-pointer"
                >
                  Annuler
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CONFIRMATION IMPORT MODAL */}
        {confirmModalData && (
          <div className="absolute inset-0 z-50 bg-slate-900/60 backdrop-blur-xs p-4 flex items-center justify-center animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="text-center space-y-1.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('ai.confirmImport', "Confirmer l'importation")}
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {language === 'ar'
                    ? `أنت على وشك استيراد ${confirmModalData.rows.length} سجل(ات) إلى وحدة ${CATEGORY_DEFINITIONS[confirmModalData.category].moduleNameAr}.`
                    : `Vous êtes sur le point d'importer ${confirmModalData.rows.length} enregistrement(s) dans le module ${CATEGORY_DEFINITIONS[confirmModalData.category].moduleNameFr}.`}
                </p>
                <p className="text-[11px] text-slate-400">
                  {language === 'ar'
                    ? 'سيتم حفظ البيانات مباشرة وبشكل آمن في قاعدة بيانات SQLite المحلية.'
                    : 'Les données seront enregistrées de manière permanente dans votre base de données SQLite locale.'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmModalData(null)}
                  className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>{t('ai.confirmImport', "Confirmer l'importation")}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* HEADER */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#1265F4] via-[#08B89B] to-[#10B981] text-white flex items-center justify-between shrink-0 shadow-md">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-white shadow-inner">
              <Bot className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-black tracking-tight">{t('ai.title', 'Assistant IA MediFlow')}</h2>
                <span className="px-2 py-0.5 rounded-full bg-white/25 text-[10px] font-bold uppercase tracking-wider backdrop-blur-xs">
                  {connectionStatus === 'available' && t('ai.statusAvailable', 'Disponible')}
                  {connectionStatus === 'connecting' && t('ai.statusConnecting', 'Connexion...')}
                  {connectionStatus === 'offline' && t('ai.statusOffline', 'Mode Local')}
                  {connectionStatus === 'error' && t('ai.statusError', 'Erreur')}
                </span>
              </div>
              <p className="text-xs text-white/95 font-medium">
                {t('ai.subtitle', 'Votre assistant intelligent pour la gestion du cabinet')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 bg-white/10 backdrop-blur-md px-2.5 py-1.5 rounded-xl text-xs font-bold text-white shadow-2xs">
              <span className="hidden sm:inline">Réflexion:</span>
              <select
                value={thinkingMode}
                onChange={(e) => handleThinkingModeChange(e.target.value as any)}
                className="bg-transparent text-white font-bold outline-none cursor-pointer"
                title="Mode de réflexion"
              >
                <option value="rapide" className="text-slate-900 bg-white">Rapide</option>
                <option value="approfondi" className="text-slate-900 bg-white">Approfondi</option>
                <option value="maximum" className="text-slate-900 bg-white">Maximum</option>
              </select>
            </div>
            <button
              type="button"
              onClick={handleNewConversation}
              title={t('ai.newChat', 'Nouvelle conversation')}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer shadow-xs"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title={t('common.close', 'Fermer')}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer shadow-xs"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* PRIVACY CONSENT NOTICE */}
        {!privacyAccepted ? (
          <div className="p-6 my-auto max-w-lg mx-auto text-center space-y-4 bg-slate-50 dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm m-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-slate-900 dark:text-white text-sm">
              Protection du secret médical & Traitement d'images
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {t(
                'ai.privacyNotice',
                "Pour protéger le secret médical, aucune donnée personnelle n'est enregistrée sans votre accord explicite. Vous aurez l'opportunité de réviser, corriger et valider chaque élément extrait avant toute insertion."
              )}
            </p>
            <button
              type="button"
              onClick={handlePrivacyAccept}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md transition-all cursor-pointer"
            >
              {t('ai.privacyAcknowledge', "J'ai compris et j'accepte")}
            </button>
          </div>
        ) : (
          <>
            {/* CHAT MESSAGES CONTAINER */}
            <div className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4 bg-slate-50/50 dark:bg-slate-950/50">
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex items-start gap-3 ${m.sender === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 shadow-xs ${
                      m.sender === 'user'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gradient-to-tr from-[#1265F4] to-[#08B89B] text-white'
                    }`}
                  >
                    {m.sender === 'user' ? <MessageSquare className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
                  </div>

                  <div
                    className={`${
                      m.type === 'image_analysis_result' ? 'w-full max-w-full' : 'max-w-[95%] sm:max-w-[85%]'
                    } p-4 sm:p-5 rounded-2xl text-xs sm:text-sm leading-relaxed shadow-xs ${
                      m.sender === 'user'
                        ? 'bg-blue-600 text-white rounded-tr-none'
                        : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 rounded-tl-none'
                    }`}
                  >
                    {/* User request with image thumbnails */}
                    {m.type === 'image_analysis_request' && m.imageAttachments && (
                      <div className="space-y-2 mb-2">
                        {m.category && (
                          <span className="inline-block px-2.5 py-1 rounded-md bg-white/20 text-white text-[11px] font-bold">
                            Destination : {CATEGORY_DEFINITIONS[m.category]?.labelFr || m.category}
                          </span>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1">
                          {m.imageAttachments.map((img, i) => (
                            <div
                              key={i}
                              className="relative w-20 h-20 rounded-xl overflow-hidden border border-white/30 shadow-xs"
                            >
                              <img src={img.preview} alt={img.name} className="w-full h-full object-cover" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Standard text content */}
                    <p className="whitespace-pre-wrap font-medium">{m.text}</p>

                    {/* STRUCTURED EXTRACTION RESULT: EDITABLE TABLE */}
                    {m.type === 'image_analysis_result' && m.resultData && (() => {
                      const result = m.resultData;
                      return (
                      <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                        {/* Summary Badges & Two-Stage Isolation Status */}
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 text-xs font-bold border border-teal-200/60 flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
                            <span>Tableau isolé (Stage A & B)</span>
                          </span>
                          <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold border border-blue-200/60">
                            {result.totalDetected} {result.totalDetected === 1 ? 'ligne détectée' : 'lignes détectées'}
                          </span>
                          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200/60">
                            {result.rows.length} {result.rows.length === 1 ? 'enregistrement extrait' : 'enregistrements extraits'}
                          </span>
                          {result.uncertainCount > 0 && (
                            <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 text-xs font-bold border border-amber-200/60 flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>{result.uncertainCount} à réviser</span>
                            </span>
                          )}
                          {result.duplicateCount > 0 && (
                            <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold border border-slate-200">
                              {result.duplicateCount} doublon(s) potentiel(s)
                            </span>
                          )}
                        </div>

                        {/* Discrepancy warning banner */}
                        {result.uncertainCount > 0 && (
                          <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                            <span>{result.uncertainCount} enregistrements contiennent des champs incertains nécessitant une vérification.</span>
                          </div>
                        )}

                        {/* Editable Table */}
                        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs max-h-[55vh] overflow-y-auto">
                          <table className="w-full text-start text-xs border-collapse">
                            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 sticky top-0 z-10 font-bold border-b border-slate-200 dark:border-slate-800">
                              <tr>
                                <th className="p-2 w-8 text-center">
                                  <input
                                    type="checkbox"
                                    checked={result.rows.every((r) => r._selected)}
                                    onChange={(e) => {
                                      const check = e.target.checked;
                                      setMessages((prev) =>
                                        prev.map((msgItem) => {
                                          if (msgItem.id !== m.id || !msgItem.resultData) return msgItem;
                                          return {
                                            ...msgItem,
                                            resultData: {
                                              ...msgItem.resultData,
                                              rows: msgItem.resultData.rows.map((r) => ({ ...r, _selected: check })),
                                            },
                                          };
                                        })
                                      );
                                    }}
                                  />
                                </th>
                                {CATEGORY_DEFINITIONS[result.category].fields.map((f) => (
                                  <th key={f.key} className="p-2.5 whitespace-nowrap text-start">
                                    {language === 'ar' ? f.labelAr : f.labelFr}
                                    {f.required && <span className="text-rose-500 ms-0.5">*</span>}
                                  </th>
                                ))}
                                <th className="p-2 w-10 text-center">Action</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-normal">
                              {result.rows.map((row) => (
                                <tr
                                  key={row._rowId}
                                  className={`hover:bg-blue-50/40 dark:hover:bg-slate-800/40 transition-colors ${
                                    !row._selected ? 'opacity-40 bg-slate-50 dark:bg-slate-950/30' : ''
                                  }`}
                                >
                                  <td className="p-2 text-center">
                                    <input
                                      type="checkbox"
                                      checked={row._selected}
                                      onChange={() => handleToggleSelectRow(m.id, row._rowId)}
                                    />
                                  </td>
                                  {CATEGORY_DEFINITIONS[result.category].fields.map((f) => {
                                    const isUncertain = row._uncertainFields?.includes(f.key);
                                    return (
                                      <td key={f.key} className="p-1.5 whitespace-nowrap">
                                        <input
                                          type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                                          value={row[f.key] ?? ''}
                                          onChange={(e) =>
                                            handleUpdateCell(m.id, row._rowId, f.key, e.target.value)
                                          }
                                          className={`w-full px-2 py-1 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 transition-all ${
                                            isUncertain
                                              ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 focus:ring-amber-500'
                                              : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:ring-blue-500'
                                          }`}
                                        />
                                      </td>
                                    );
                                  })}
                                  <td className="p-1.5 text-center">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteRow(m.id, row._rowId)}
                                      title={t('ai.deleteRow', 'Supprimer')}
                                      className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {/* Actions below table */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => handleAddRow(m.id, result.category)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{t('ai.addMissingRow', 'Ajouter une ligne')}</span>
                          </button>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleInitiateImport(m.id, result.category, result.rows)
                              }
                              className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>{t('ai.acceptAndImport', 'Accepter et importer')}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                      );
                    })()}

                    {/* IMPORT CONFIRMATION SUCCESS RESULT */}
                    {m.type === 'import_result' && m.importData && (
                      <div className="mt-3 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 space-y-2">
                        <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-bold text-xs">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                          <span>
                            {m.importData.importedCount} {m.importData.importedCount === 1 ? 'enregistrement enregistré' : 'enregistrements enregistrés'} dans la base SQLite locale.
                          </span>
                        </div>
                        {onNavigateModule && (
                          <button
                            type="button"
                            onClick={() => onNavigateModule(categoryToModuleMap[m.importData!.category])}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-transform active:scale-95 cursor-pointer mt-1"
                          >
                            <span>
                              {t('ai.openModule', 'Ouvrir le module')} {CATEGORY_DEFINITIONS[m.importData.category].moduleNameFr}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    )}

                    <span
                      className={`block text-[10px] mt-2 font-mono ${
                        m.sender === 'user' ? 'text-blue-100 text-end' : 'text-slate-400 text-start'
                      }`}
                    >
                      {m.timestamp}
                    </span>
                  </div>
                </div>
              ))}

              {/* LOADING INDICATOR */}
              {(isLoading || isAnalyzingImage) && (
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#1265F4] to-[#08B89B] text-white flex items-center justify-center shrink-0 animate-pulse">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 text-xs flex items-center gap-2.5 shadow-xs">
                    <div className="w-2 h-2 rounded-full bg-blue-600 animate-bounce"></div>
                    <div className="w-2 h-2 rounded-full bg-teal-500 animate-bounce [animation-delay:0.2s]"></div>
                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-bounce [animation-delay:0.4s]"></div>
                    <span className="ms-1 font-semibold">
                      {isAnalyzingImage
                        ? t('ai.analysisInProgress', 'Analyse de l\'image et extraction structurée en cours...')
                        : "L'assistant traite votre demande..."}
                    </span>
                  </div>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* SUGGESTED QUESTIONS PILLS */}
            <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 overflow-x-auto flex items-center gap-2 shrink-0">
              <span className="text-[10px] font-bold uppercase text-slate-400 shrink-0">Suggestions :</span>
              {suggestedQuestions.map((s, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSendMessage(s)}
                  disabled={isLoading || isAnalyzingImage}
                  className="px-3 py-1 rounded-full bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-[11px] font-semibold whitespace-nowrap transition-all border border-blue-200/60 dark:border-blue-900/60 cursor-pointer shadow-2xs"
                >
                  {s}
                </button>
              ))}
            </div>

            {/* INPUT FOOTER & ATTACHMENT COMPOSER */}
            <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
              {/* Destination badge & Change Destination button */}
              {selectedCategory && (
                <div className="flex items-center justify-between gap-2 mb-2 px-1">
                  <div className="flex items-center gap-2 text-xs font-bold text-blue-600 dark:text-blue-400">
                    <span className="w-2 h-2 rounded-full bg-blue-600 animate-ping"></span>
                    <span>
                      {t('ai.destination', 'Destination')} :{' '}
                      {language === 'ar'
                        ? CATEGORY_DEFINITIONS[selectedCategory].labelAr
                        : CATEGORY_DEFINITIONS[selectedCategory].labelFr}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowCategorySelector(true)}
                    className="text-[11px] font-bold text-slate-400 hover:text-blue-600 underline cursor-pointer"
                  >
                    {t('ai.changeDestination', 'Modifier la destination')}
                  </button>
                </div>
              )}

              {/* Image Previews */}
              {selectedImages.length > 0 && (
                <div className="flex gap-2.5 mb-3 overflow-x-auto pb-1">
                  {selectedImages.map((img, idx) => (
                    <div
                      key={idx}
                      className="relative w-20 h-20 shrink-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-xs group"
                    >
                      <img src={img.preview} alt="preview" className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <button
                          type="button"
                          onClick={() => removeImage(idx)}
                          className="p-1 bg-red-600 text-white rounded-full hover:scale-110 transition-transform cursor-pointer shadow-xs"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="absolute bottom-0 inset-x-0 bg-slate-900/80 text-[9px] font-mono text-white text-center truncate px-1 py-0.5">
                        {Math.round(img.size / 1024)} KB
                      </span>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    title="Ajouter une autre image"
                    className="w-20 h-20 shrink-0 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 flex flex-col items-center justify-center text-slate-400 hover:text-blue-600 transition-colors cursor-pointer"
                  >
                    <Plus className="w-5 h-5" />
                    <span className="text-[10px] font-bold mt-1">+ Image</span>
                  </button>
                </div>
              )}

              {/* Input bar */}
              <div className="flex items-center gap-2">
                {/* Hidden native file input */}
                <input
                  type="file"
                  ref={imageInputRef}
                  onChange={handleFileChange}
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="hidden"
                />

                {/* Attachment button — opens category selector */}
                <button
                  type="button"
                  title={t('ai.attachImage', 'Attacher une image')}
                  onClick={() => setShowCategorySelector(true)}
                  disabled={isLoading || isAnalyzingImage}
                  className={`p-2.5 rounded-xl transition-all cursor-pointer ${
                    selectedImages.length > 0 || selectedCategory
                      ? 'bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400'
                      : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 hover:text-blue-600'
                  }`}
                >
                  <ImagePlus className="w-5 h-5" />
                </button>

                <input
                  ref={inputRef}
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    selectedImages.length > 0
                      ? language === 'ar'
                        ? 'انقر على إرسال لبدء تحليل الصورة واستخراج البيانات...'
                        : 'Cliquez sur Envoyer pour analyser et extraire les données de l\'image...'
                      : t('ai.placeholder', "Posez une question sur le cabinet ou l'application...")
                  }
                  disabled={isLoading || isAnalyzingImage}
                  className="flex-1 px-4 py-2.5 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-[#1265F4] transition-all font-medium"
                />

                <button
                  type="button"
                  disabled={isLoading || isAnalyzingImage || (!inputText.trim() && selectedImages.length === 0)}
                  onClick={() => handleSendMessage()}
                  className="px-5 py-2.5 bg-gradient-to-r from-[#1265F4] to-[#08B89B] hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 shadow-md transition-all cursor-pointer active:scale-95 shrink-0"
                >
                  <span>{t('ai.send', 'Envoyer')}</span>
                  <Send className="w-4 h-4" />
                </button>
              </div>

              <div className="flex items-center justify-between mt-2 text-[10px] text-slate-400 px-1 font-mono">
                <span>Appuyez sur Entrée pour envoyer • Shift + Entrée pour saut de ligne</span>
                <span>MediFlow DZ AI Intelligence</span>
              </div>
            </div>
          </>
        )}
      </div>,
    document.body
  );
};
