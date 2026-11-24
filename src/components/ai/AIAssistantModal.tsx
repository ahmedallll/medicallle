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
  Eye,
  HelpCircle,
  ArrowLeft,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { getAllowedVisionCategoriesForActor } from '../../services/permissions';
import { ASSISTANT_CONFIG, ThinkingMode } from '../../config/assistant';
import { AssistantDataService } from '../../services/assistantDataService';
import { StorageRepository } from '../../services/storage';
import {
  VisionExtractionService,
  CATEGORY_DEFINITIONS,
  ListCategory,
  ExtractedRecordRow,
  ExtractionResult,
} from '../../services/visionExtractionService';
import {
  CATEGORY_VISUAL_EXAMPLES,
  EXAMPLE_UI_LABELS,
  OverheadDocumentExamplePreview,
  GeneralPhotographyGuidelinesSection,
  resolveLang,
} from './visionUploadExamples';

export type MessageType = 'text' | 'image_analysis_request' | 'image_analysis_result' | 'import_result';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  type?: MessageType;
  text: string;
  timestamp: string;
  category?: ListCategory | 'auto';
  imageAttachments?: { name: string; preview: string; size: number }[];
  sourceFiles?: File[];
  resultData?: ExtractionResult;
  importData?: {
    importedCount: number;
    skippedCount: number;
    errorCount: number;
    errors?: string[];
    category: ListCategory;
  };
}

/**
 * Builds a sanitized, non-duplicated conversation history from previous messages
 * BEFORE the current user message is appended.
 * Excludes welcome prompts, image/import cards, and empty messages.
 */
export function buildRecentConversationHistory(
  previousMessages: ChatMessage[],
  maxMessages: number = ASSISTANT_CONFIG.MAX_HISTORY_MESSAGES
): { role: 'user' | 'assistant'; content: string }[] {
  if (!Array.isArray(previousMessages) || previousMessages.length === 0) {
    return [];
  }

  return previousMessages
    .filter((m) => {
      if (!m || typeof m.text !== 'string') return false;
      if (m.id === 'welcome-1' || m.id.startsWith('welcome-')) return false;
      if (m.type && m.type !== 'text') return false;
      if (m.sender !== 'user' && m.sender !== 'assistant') return false;
      return m.text.trim().length > 0;
    })
    .slice(-maxMessages)
    .map((m) => ({
      role: m.sender === 'user' ? ('user' as const) : ('assistant' as const),
      content: m.text.trim().slice(0, ASSISTANT_CONFIG.MAX_MESSAGE_LENGTH),
    }));
}

interface AIAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateModule?: (module: string) => void;
}

export const AIAssistantModal: React.FC<AIAssistantModalProps> = ({ isOpen, onClose, onNavigateModule }) => {
  const { t, language, dir } = useTranslation();
  const { actor, hasPermission, canAccessModule } = useAuth();
  const canUseAi = hasPermission('ai_assistant.use');
  const canVisionImport = hasPermission('ai_assistant.vision_import');
  const allowedVisionCats = getAllowedVisionCategoriesForActor(actor);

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

  const [visionConsentAccepted, setVisionConsentAccepted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('mediflow.ai_vision_consent_accepted') === 'true';
    } catch {
      return false;
    }
  });

  const [showVisionConsentModal, setShowVisionConsentModal] = useState(false);
  const [pendingCategoryForVision, setPendingCategoryForVision] = useState<ListCategory | 'auto' | null>(null);

  // Image attachment state (category defaults to optional/'auto' so user is never forced to pre-select)
  const [selectedImages, setSelectedImages] = useState<{ file: File; preview: string; name: string; size: number }[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<ListCategory | 'auto' | null>(null);
  const [showCategorySelector, setShowCategorySelector] = useState(false);
  const [previewExampleCategory, setPreviewExampleCategory] = useState<ListCategory | null>(null);
  const [showGeneralPhotoGuide, setShowGeneralPhotoGuide] = useState(false);

  // Advanced Thinking Mode state
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>(() => {
    try {
      const saved = localStorage.getItem('mediflow.ai_thinking_mode');
      if (saved === 'rapide' || saved === 'approfondi' || saved === 'maximum') {
        return saved;
      }
      return 'approfondi';
    } catch {
      return 'approfondi';
    }
  });

  const handleThinkingModeChange = (mode: ThinkingMode) => {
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

  // Category choices with icons (FR, AR, EN) filtered by actor permissions
  const allCategoryChoices: {
    id: ListCategory;
    labelFr: string;
    labelAr: string;
    labelEn: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    { id: 'patients', labelFr: 'Liste de patients', labelAr: 'قائمة المرضى', labelEn: 'Patient List', icon: Users },
    { id: 'consultations', labelFr: 'Liste de consultations', labelAr: 'قائمة الاستشارات', labelEn: 'Consultation List', icon: Stethoscope },
    { id: 'appointments', labelFr: 'Liste de rendez-vous', labelAr: 'قائمة المواعيد', labelEn: 'Appointment List', icon: Calendar },
    { id: 'prescriptions', labelFr: "Liste d'ordonnances", labelAr: 'قائمة الوصفات الطبية', labelEn: 'Prescription List', icon: FileText },
    { id: 'documents', labelFr: 'Liste de documents médicaux', labelAr: 'قائمة الوثائق الطبية', labelEn: 'Medical Document List', icon: FileCheck },
    { id: 'payments', labelFr: 'Liste de paiements', labelAr: 'قائمة المدفوعات', labelEn: 'Payment List', icon: CreditCard },
    { id: 'medicines', labelFr: 'Liste de médicaments', labelAr: 'قائمة الأدوية', labelEn: 'Medicine List', icon: Pill },
    { id: 'acts', labelFr: "Liste d'actes médicaux et tarifs", labelAr: 'قائمة الفحوصات والتعريفات', labelEn: 'Medical Acts and Tariffs List', icon: Activity },
  ];
  const categoryChoices = allCategoryChoices.filter((c) => allowedVisionCats.has(c.id));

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
      window.scrollTo(0, 0);
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [messages, isLoading, isAnalyzingImage, isOpen]);

  // Focus input on open
  useEffect(() => {
    if (isOpen && privacyAccepted && !showCategorySelector && !showVisionConsentModal) {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen, privacyAccepted, showCategorySelector, showVisionConsentModal]);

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

  const handleWithdrawConsent = () => {
    setPrivacyAccepted(false);
    setVisionConsentAccepted(false);
    setShowVisionConsentModal(false);
    setShowCategorySelector(false);
    setSelectedImages([]);
    setSelectedCategory(null);
    try {
      localStorage.removeItem('mediflow.ai_privacy_accepted');
      localStorage.removeItem('mediflow.ai_vision_consent_accepted');
    } catch {}
  };

  // Open category example viewer WITHOUT triggering file upload or starting AI analysis
  const handleViewExample = (cat: ListCategory, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setShowGeneralPhotoGuide(false);
    setPreviewExampleCategory(cat);
  };

  // Open general photography instructions viewer
  const handleOpenGeneralPhotoGuide = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setPreviewExampleCategory(null);
    setShowGeneralPhotoGuide(true);
  };

  // Close category selector and reset example/help sub-views
  const handleCloseCategorySelector = () => {
    setShowCategorySelector(false);
    setPreviewExampleCategory(null);
    setShowGeneralPhotoGuide(false);
  };

  // Trigger file picker after user chooses a category or automatic detection (requires explicit image transmission consent on first use)
  const handleSelectCategory = (cat: ListCategory | 'auto') => {
    if (!canVisionImport) return;
    if (cat !== 'auto' && !allowedVisionCats.has(cat)) return;
    setShowCategorySelector(false);
    setPreviewExampleCategory(null);
    setShowGeneralPhotoGuide(false);
    if (!visionConsentAccepted) {
      setPendingCategoryForVision(cat);
      setShowVisionConsentModal(true);
      return;
    }
    setSelectedCategory(cat);
    setTimeout(() => {
      imageInputRef.current?.click();
    }, 150);
  };

  const handleAcceptVisionConsent = () => {
    setVisionConsentAccepted(true);
    setShowVisionConsentModal(false);
    try {
      localStorage.setItem('mediflow.ai_vision_consent_accepted', 'true');
    } catch {}
    if (pendingCategoryForVision) {
      setSelectedCategory(pendingCategoryForVision);
      setPendingCategoryForVision(null);
      setTimeout(() => {
        imageInputRef.current?.click();
      }, 150);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const newImgs: { file: File; preview: string; name: string; size: number }[] = [];
    Array.from(files).forEach((file) => {
      if (file.size <= ASSISTANT_CONFIG.MAX_IMAGE_SIZE_BYTES) {
        newImgs.push({
          file,
          preview: URL.createObjectURL(file),
          name: file.name,
          size: file.size,
        });
      }
    });

    setSelectedImages((prev) => [...prev, ...newImgs].slice(0, ASSISTANT_CONFIG.MAX_IMAGES_COUNT));
    if (!selectedCategory) {
      setSelectedCategory('auto');
    }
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

  // Re-run analysis on previously attached files when user clarifies an ambiguous category
  const handleClarifyAndReanalyze = async (files: File[], clarifiedCategory: ListCategory) => {
    if (!files || files.length === 0 || isLoading || isAnalyzingImage) return;
    if (!canVisionImport || !allowedVisionCats.has(clarifiedCategory)) return;
    const categoryDef = CATEGORY_DEFINITIONS[clarifiedCategory];
    setIsLoading(true);
    setIsAnalyzingImage(true);
    setConnectionStatus('connecting');

    try {
      const extractionResult = await VisionExtractionService.analyzeImage(clarifiedCategory, files, '', actor);
      setConnectionStatus('available');
      const assistantReply: ChatMessage = {
        id: `msg-${Date.now() + 1}`,
        sender: 'assistant',
        type: 'image_analysis_result',
        text: extractionResult.summaryMessage,
        category: extractionResult.category || clarifiedCategory,
        sourceFiles: files,
        resultData: extractionResult,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, assistantReply]);
    } catch (err: any) {
      setConnectionStatus('offline');
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now() + 1}`,
          sender: 'assistant',
          type: 'text',
          text:
            err?.message ||
            t('ai.clarifyAnalysisError', "Impossible d'analyser les images pour la catégorie {category}.").replace(
              '{category}',
              language === 'ar' ? categoryDef.labelAr : categoryDef.labelFr
            ),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setIsLoading(false);
      setIsAnalyzingImage(false);
    }
  };

  // SEND BUTTON HANDLER — Automatically branches between text and vision analysis
  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend !== undefined ? textToSend : inputText).trim();

    // If no text and no images, do nothing
    if (!text && selectedImages.length === 0) return;
    if (isLoading || isAnalyzingImage) return;

    // WORKFLOW A: VISION ANALYSIS IF IMAGES ARE ATTACHED (Category is optional -> 'auto')
    if (selectedImages.length > 0) {
      const activeCategory: ListCategory | 'auto' = selectedCategory || 'auto';

      if (!visionConsentAccepted) {
        setPendingCategoryForVision(activeCategory);
        setShowVisionConsentModal(true);
        return;
      }

      const attachedImages = [...selectedImages];
      const sourceFiles = attachedImages.map((i) => i.file);
      const categoryLabel =
        activeCategory === 'auto'
          ? language === 'ar'
            ? 'تحديد تلقائي (AI)'
            : 'Détection automatique (IA)'
          : language === 'ar'
          ? CATEGORY_DEFINITIONS[activeCategory].labelAr
          : CATEGORY_DEFINITIONS[activeCategory].labelFr;

      const userMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        sender: 'user',
        type: 'image_analysis_request',
        text:
          text ||
          `${language === 'ar' ? 'تحليل الصورة :' : 'Analyser cette image :'} ${categoryLabel}`,
        category: activeCategory,
        sourceFiles,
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
        const extractionResult = await VisionExtractionService.analyzeImage(
          activeCategory,
          sourceFiles,
          text,
          actor
        );

        setConnectionStatus('available');
        const resolvedCat = extractionResult.category;
        const assistantReply: ChatMessage = {
          id: `msg-${Date.now() + 1}`,
          sender: 'assistant',
          type: 'image_analysis_result',
          text: extractionResult.summaryMessage,
          category: resolvedCat,
          sourceFiles,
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
    // Build recent history from messages BEFORE adding userMsg so the current question is never duplicated
    const recentHistory = buildRecentConversationHistory(messages, ASSISTANT_CONFIG.MAX_HISTORY_MESSAGES);

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      type: 'text',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (textToSend === undefined) {
      setInputText('');
    }
    setIsLoading(true);
    setConnectionStatus('connecting');

    try {
      const safeContext = await AssistantDataService.buildSafeAssistantContext(text, undefined, actor);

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
        if (reply && !json?.error) {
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
      const fallbackReply = await AssistantDataService.getLocalFallbackAnswer(text, language, undefined, actor);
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
        id: `welcome-${Date.now()}`,
        sender: 'assistant',
        type: 'text',
        text: welcomeText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  // UPDATE INLINE CELL VALUE IN EXTRACTED RESULTS & RECALCULATE VALIDATION + DUPLICATES LIVE
  const handleUpdateCell = (messageId: string, rowId: string, fieldKey: string, newValue: any) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const editedRows = msg.resultData.rows.map((row) => {
          if (row._rowId !== rowId) return row;
          const nextEdited = Array.from(new Set([...(row._editedFields || []), fieldKey]));
          const nextRow: ExtractedRecordRow = {
            ...row,
            [fieldKey]: newValue,
            _editedFields: nextEdited,
          };
          // If user edits patientName without explicitly having edited patientReference, clear stale
          // OCR/AI patientReference so patient resolution does not fail against an old misread ref.
          if (fieldKey === 'patientName' && !(row._editedFields || []).includes('patientReference')) {
            nextRow.patientReference = '';
          }
          return nextRow;
        });

        const recalculated = VisionExtractionService.recalculateRowValidationAndDuplicates(
          msg.resultData.category,
          editedRows,
          undefined,
          false,
          { preserveInputText: true }
        );

        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            ...recalculated,
          },
        };
      })
    );
  };

  // CONFIRM A SINGLE AI/OCR-DOUBTED FIELD WHEN USER SEES EXTRACTED VALUE IS ALREADY CORRECT
  const handleConfirmField = (messageId: string, rowId: string, fieldKey: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const recalculated = VisionExtractionService.confirmFieldAsVerified(
          msg.resultData.category,
          msg.resultData.rows,
          rowId,
          fieldKey
        );
        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            ...recalculated,
          },
        };
      })
    );
  };

  // CONFIRM ALL AI/OCR-DOUBTED FIELDS ON A ROW WHEN USER SEES VALUES ARE CORRECT
  const handleConfirmRow = (messageId: string, rowId: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const recalculated = VisionExtractionService.confirmRowAsVerified(
          msg.resultData.category,
          msg.resultData.rows,
          rowId
        );
        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            ...recalculated,
          },
        };
      })
    );
  };

  // BATCH CONFIRM ALL DOUBTED ROWS WHOSE VALUES ALREADY PASS DETERMINISTIC CHECKS
  const handleConfirmAllValidDoubted = (messageId: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const recalculated = VisionExtractionService.confirmAllValidDoubtedRows(
          msg.resultData.category,
          msg.resultData.rows
        );
        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            ...recalculated,
          },
        };
      })
    );
  };

  // TOGGLE ROW SELECTION (allows confirming AI/OCR-doubted rows when all deterministic rules pass)
  const handleToggleSelectRow = (messageId: string, rowId: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const target = msg.resultData.rows.find((r) => r._rowId === rowId);
        if (!target) return msg;

        const blockingErrors = Array.isArray(target._deterministicUncertainFields)
          ? target._deterministicUncertainFields
          : target._uncertainFields || [];

        if (!target._selected) {
          if (blockingErrors.length > 0) {
            return msg; // Incomplete/invalid rows cannot be selected until fixed
          }
          if (target._uncertainFields && target._uncertainFields.length > 0) {
            const recalculated = VisionExtractionService.confirmRowAsVerified(
              msg.resultData.category,
              msg.resultData.rows,
              rowId
            );
            return {
              ...msg,
              resultData: {
                ...msg.resultData,
                ...recalculated,
              },
            };
          }
        }

        const updatedRows = msg.resultData.rows.map((row) =>
          row._rowId === rowId ? { ...row, _selected: !row._selected } : row
        );
        return {
          ...msg,
          resultData: { ...msg.resultData, rows: updatedRows },
        };
      })
    );
  };

  // DELETE ROW FROM TABLE & RECALCULATE VALIDATION + DUPLICATES LIVE
  const handleDeleteRow = (messageId: string, rowId: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const remainingRows = msg.resultData.rows.filter((row) => row._rowId !== rowId);
        const recalculated = VisionExtractionService.recalculateRowValidationAndDuplicates(
          msg.resultData.category,
          remainingRows
        );
        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            ...recalculated,
          },
        };
      })
    );
  };

  // ADD MANUAL ROW & RECALCULATE VALIDATION + DUPLICATES LIVE
  const handleAddRow = (messageId: string, category: ListCategory) => {
    const schema = CATEGORY_DEFINITIONS[category];
    const newRow: ExtractedRecordRow = {
      _rowId: `manual-row-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      _selected: false,
      _uncertainFields: [],
    };
    schema.fields.forEach((f) => {
      newRow[f.key] = '';
    });

    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const updatedRows = [...msg.resultData.rows, newRow];
        const recalculated = VisionExtractionService.recalculateRowValidationAndDuplicates(category, updatedRows);
        return {
          ...msg,
          resultData: {
            ...msg.resultData,
            ...recalculated,
          },
        };
      })
    );
  };

  // INITIATE IMPORT CONFIRMATION (only valid selected rows)
  const handleInitiateImport = (messageId: string, category: ListCategory, rows: ExtractedRecordRow[]) => {
    const validSelected = rows.filter((r) => r._selected && (!r._uncertainFields || r._uncertainFields.length === 0));
    if (validSelected.length === 0) return;
    setConfirmModalData({
      messageId,
      category,
      rows: validSelected,
    });
  };

  // CONFIRM AND EXECUTE TRANSACTIONAL IMPORT INTO SQLITE
  const handleConfirmImport = async () => {
    if (!confirmModalData) return;
    const { category, rows } = confirmModalData;
    setIsLoading(true);

    try {
      const outcome = await VisionExtractionService.importApprovedRecords(category, rows, actor);
      setConfirmModalData(null);

      const categoryDef = CATEGORY_DEFINITIONS[category];
      const modName = language === 'ar' ? categoryDef.moduleNameAr : categoryDef.moduleNameFr;
      const errSuffix =
        outcome.errorCount > 0
          ? language === 'ar'
            ? ` (${outcome.errorCount} مرفوض: ${outcome.errors.join(' ؛ ')})`
            : ` (${outcome.errorCount} rejeté(s) : ${outcome.errors.join(' ; ')})`
          : '.';
      const importSuccessMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        type: 'import_result',
        text:
          language === 'ar'
            ? `تمت عملية الاستيراد: تم إضافة ${outcome.importedCount} سجل(ات) في ${modName}${errSuffix}`
            : `Importation terminée : ${outcome.importedCount} ${
                outcome.importedCount === 1 ? 'enregistrement ajouté' : 'enregistrements ajoutés'
              } dans ${modName}${errSuffix}`,
        category,
        importData: {
          importedCount: outcome.importedCount,
          skippedCount: outcome.skippedCount,
          errorCount: outcome.errorCount,
          errors: outcome.errors,
          category,
        },
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, importSuccessMsg]);
    } catch (err: any) {
      const errorMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        sender: 'assistant',
        type: 'text',
        text: `${t('ai.importErrorPrefix', "Erreur d'importation")} : ${err?.message || t('common.error', 'Erreur inconnue')}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const suggestedQuestions = [
    ...(hasPermission('appointments.view')
      ? [t('ai.suggest1', "Combien de rendez-vous avons-nous aujourd'hui ?")]
      : []),
    ...(hasPermission('waiting_queue.view')
      ? [t('ai.suggest2', 'Combien de patients attendent actuellement ?')]
      : []),
    ...(hasPermission('consultations.view')
      ? [t('ai.suggest3', 'Combien de consultations ont été enregistrées ce mois-ci ?')]
      : []),
    ...(hasPermission('reports.view_financial')
      ? [t('ai.suggest4', "Quel est le montant total des paiements aujourd'hui ?")]
      : []),
    ...(hasPermission('prescriptions.view')
      ? [t('ai.suggest5', 'Comment créer une nouvelle ordonnance ?')]
      : []),
  ];

  if (!canUseAi) {
    return createPortal(
      <div dir={dir} className="fixed inset-0 z-[100] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {language === 'ar' ? 'الوصول مرفوض للمساعد الذكي' : "Accès refusé à l'Assistant IA"}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {language === 'ar'
              ? 'ليس لديك صلاحية لاستخدام المساعد الذكي.'
              : "Votre rôle actuel ne dispose pas de l'autorisation pour utiliser l'Assistant IA."}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold cursor-pointer"
          >
            {t('common.close', 'Fermer')}
          </button>
        </div>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div
      dir={dir}
      className="fixed inset-0 z-[100] bg-white dark:bg-slate-900 flex flex-col w-screen h-screen overflow-hidden animate-in fade-in duration-150"
    >
      {/* FIRST-USE VISION CONSENT MODAL */}
      {showVisionConsentModal && (
        <div className="absolute inset-0 z-50 bg-slate-900/60 backdrop-blur-xs p-4 flex items-center justify-center animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="w-12 h-12 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="text-center space-y-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {language === 'ar'
                  ? 'موافقة على معالجة الصور الطبية'
                  : "Consentement d'envoi et d'analyse d'images"}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-start">
                {language === 'ar'
                  ? 'عند إرفاق صورة، يتم إرسالها بشكل آمن إلى خدمة الذكاء الاصطناعي السحابية (Cloudflare Worker / Google Gemini) لاستخراج الجداول الطبية (أو معالجتها محلياً عبر OCR عند عدم الاتصال). تأكد من حصولك على التفويض اللازم قبل إرسال وثائق تحتوي على بيانات تعريفية للمرضى. لن يتم حفظ أي سجل في قاعدة البيانات دون مراجعتك وتأكيدك اليدوي.'
                  : "Lorsque vous joignez une image de liste médicale, celle-ci est transmise au service d'analyse IA externe (Cloudflare Worker / Google Gemini) pour l'extraction structurée (ou traitée par OCR local hors ligne). Assurez-vous de disposer de l'autorisation nécessaire avant de transmettre des documents comportant des identifiants patients. Aucune donnée n'est importée sans votre vérification et validation manuelle."}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowVisionConsentModal(false);
                  setPendingCategoryForVision(null);
                }}
                className="py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-50 cursor-pointer"
              >
                {language === 'ar' ? 'إلغاء' : 'Annuler'}
              </button>
              <button
                type="button"
                onClick={handleAcceptVisionConsent}
                className="py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-md cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4" />
                <span>{language === 'ar' ? 'أوافق وأتابع' : "J'accepte et je continue"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CATEGORY SELECTOR & VISUAL UPLOAD EXAMPLES MODAL */}
      {showCategorySelector && (() => {
        const uiLang = resolveLang(language);
        const activeExample = previewExampleCategory ? CATEGORY_VISUAL_EXAMPLES[previewExampleCategory] : null;
        const ActiveCategoryIcon = previewExampleCategory
          ? categoryChoices.find((c) => c.id === previewExampleCategory)?.icon || FileText
          : ImagePlus;

        return (
          <div className="absolute inset-0 z-50 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md p-3 sm:p-6 flex flex-col items-center justify-center animate-in fade-in zoom-in-95 duration-200 overflow-y-auto">
            <div className="w-full max-w-3xl max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 sm:p-6 shadow-2xl">
              {/* MODAL HEADER */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 shrink-0">
                    <ActiveCategoryIcon className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                        {activeExample
                          ? activeExample.title[uiLang]
                          : showGeneralPhotoGuide
                          ? t('ai.howToPrepareGoodImage', EXAMPLE_UI_LABELS.howToPrepareGoodImage[uiLang])
                          : t('ai.listTypePrompt', 'Que contient votre image ?')}
                      </h3>
                      {activeExample && (
                        <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[10px] font-black uppercase tracking-wide">
                          {EXAMPLE_UI_LABELS.fictionalDataBadge[uiLang]}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {activeExample
                        ? activeExample.documentSubtitle[uiLang]
                        : showGeneralPhotoGuide
                        ? t('ai.photoGuidelinesTitle', EXAMPLE_UI_LABELS.photoGuidelinesTitle[uiLang])
                        : language === 'ar'
                        ? 'اختر نوع القائمة لتطبيق قواعد الاستخراج والتحقق المناسبة أو اعرض مثالاً توضيحياً'
                        : "Sélectionnez le type de liste pour appliquer le bon schéma d'extraction ou consultez un exemple"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* Overall Help Link near the image upload title */}
                  {!activeExample && !showGeneralPhotoGuide && (
                    <button
                      type="button"
                      onClick={handleOpenGeneralPhotoGuide}
                      className="px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/70 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <HelpCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{t('ai.howToPrepareGoodImage', EXAMPLE_UI_LABELS.howToPrepareGoodImage[uiLang])}</span>
                    </button>
                  )}

                  {(activeExample || showGeneralPhotoGuide) && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewExampleCategory(null);
                        setShowGeneralPhotoGuide(false);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                      <span>{t('ai.backToCategories', EXAMPLE_UI_LABELS.backToCategories[uiLang])}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleCloseCategorySelector}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* VIEW 1: CATEGORY-SPECIFIC VISUAL EXAMPLE VIEWER */}
              {activeExample ? (
                <div className="flex-1 overflow-y-auto py-4 space-y-4 pe-1">
                  {/* Overhead Document SVG Preview */}
                  <OverheadDocumentExamplePreview example={activeExample} language={language} />

                  {/* Safety Warning Banner (e.g., Prescriptions, Payments, Acts) */}
                  {activeExample.safetyNotice && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/80 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                      <span className="font-semibold leading-relaxed">{activeExample.safetyNotice[uiLang]}</span>
                    </div>
                  )}

                  {/* Expected Structure & Common Mistakes Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {/* Expected Document Structure */}
                    <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span>{t('ai.expectedStructureTitle', EXAMPLE_UI_LABELS.expectedStructureTitle[uiLang])}</span>
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {activeExample.structureExplanation[uiLang]}
                      </p>
                    </div>

                    {/* Common Mistakes to Avoid */}
                    <div className="p-3.5 rounded-2xl border border-rose-200/70 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20 space-y-2">
                      <h4 className="text-xs font-bold text-rose-900 dark:text-rose-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span>{t('ai.commonMistakesTitle', EXAMPLE_UI_LABELS.commonMistakesTitle[uiLang])}</span>
                      </h4>
                      <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300">
                        {activeExample.commonMistakes[uiLang].map((mistake, idx) => (
                          <li key={idx} className="flex items-start gap-1.5 leading-snug">
                            <span className="text-rose-600 dark:text-rose-400 font-bold">•</span>
                            <span>{mistake}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {/* Important Information That Should Be Visible (Schema-Aligned Fields) */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      {t('ai.visibleInfoTitle', EXAMPLE_UI_LABELS.visibleInfoTitle[uiLang])}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {activeExample.visibleFields.map((vf) => (
                        <div
                          key={vf.key}
                          className="p-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 flex flex-col gap-0.5"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                              {vf.label[uiLang]}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase ${
                                vf.required
                                  ? 'bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300'
                                  : 'bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {vf.required
                                ? EXAMPLE_UI_LABELS.requiredBadge[uiLang]
                                : EXAMPLE_UI_LABELS.optionalBadge[uiLang]}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {language === 'ar' ? 'مثال:' : 'Ex:'} <span dir="ltr">{vf.exampleValue}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* General Photography Guidelines at Bottom of Example Viewer */}
                  <GeneralPhotographyGuidelinesSection language={language} compact />
                </div>
              ) : showGeneralPhotoGuide ? (
                /* VIEW 2: OVERALL PHOTOGRAPHY HELP VIEWER ("Comment préparer une bonne image ?") */
                <div className="flex-1 overflow-y-auto py-4 space-y-4 pe-1">
                  <GeneralPhotographyGuidelinesSection language={language} />

                  {/* Quick Links to All 8 Category Examples */}
                  <div className="p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-2.5">
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                      {EXAMPLE_UI_LABELS.quickPreviewExamplesTitle[uiLang]}
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                      {categoryChoices.map((choice) => {
                        const Icon = choice.icon;
                        const label =
                          uiLang === 'ar' ? choice.labelAr : uiLang === 'en' ? choice.labelEn : choice.labelFr;
                        return (
                          <button
                            key={choice.id}
                            type="button"
                            onClick={(e) => handleViewExample(choice.id, e)}
                            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 text-start flex items-center gap-2 transition-all cursor-pointer"
                          >
                            <Icon className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 leading-snug break-words">
                              {label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                /* VIEW 3: AUTO DETECTION (OPTIONAL) + 8-CATEGORY SELECTION GRID */
                <div className="flex-1 overflow-y-auto py-4 space-y-3">
                  {/* Optional Automatic Category Detection Banner */}
                  <button
                    type="button"
                    onClick={() => handleSelectCategory('auto')}
                    className="w-full p-3.5 rounded-2xl border-2 border-dashed border-blue-300 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 hover:border-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-all cursor-pointer flex items-center justify-between gap-3 text-start"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">
                          {language === 'ar'
                            ? 'تحديد تلقائي لنوع الجدول بواسطة الذكاء الاصطناعي (اختياري)'
                            : 'Détection automatique du tableau par IA (Optionnel)'}
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          {language === 'ar'
                            ? 'قم بتحميل الصورة مباشرة وسيتعرف النظام على الجدول وفئته تلقائياً.'
                            : "Téléversez directement vos images : l'IA détectera le tableau et sa catégorie médicale."}
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold shrink-0">
                      {language === 'ar' ? 'اختيار الصورة' : 'Importer'}
                    </span>
                  </button>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    {categoryChoices.map((choice) => {
                      const Icon = choice.icon;
                      const label =
                        uiLang === 'ar' ? choice.labelAr : uiLang === 'en' ? choice.labelEn : choice.labelFr;
                      return (
                        <div
                          key={choice.id}
                          className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 hover:border-blue-500 transition-all flex flex-col justify-between group shadow-2xs overflow-hidden"
                        >
                          {/* Primary Category Selection Action */}
                          <button
                            type="button"
                            onClick={() => handleSelectCategory(choice.id)}
                            className="p-3.5 pb-2.5 w-full flex-1 hover:bg-blue-50/60 dark:hover:bg-blue-950/40 transition-colors cursor-pointer flex flex-col items-center text-center gap-2"
                          >
                            <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-800 text-blue-600 dark:text-blue-400 flex items-center justify-center shadow-xs group-hover:scale-110 transition-transform shrink-0">
                              <Icon className="w-5 h-5" />
                            </div>
                            <span className="text-xs font-bold text-slate-800 dark:text-slate-200 group-hover:text-blue-600 dark:group-hover:text-blue-400 leading-snug break-words">
                              {label}
                            </span>
                          </button>

                          {/* Separate "Voir un exemple" Action (Does NOT trigger file upload) */}
                          <div className="px-2.5 pb-2.5 pt-1 border-t border-slate-200/60 dark:border-slate-800/80 bg-white/70 dark:bg-slate-900/70">
                            <button
                              type="button"
                              data-testid={`view-example-${choice.id}`}
                              onClick={(e) => handleViewExample(choice.id, e)}
                              className="w-full py-1 px-2 rounded-lg text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/60 inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" />
                              <span>{t('ai.viewExample', EXAMPLE_UI_LABELS.viewExample[uiLang])}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* MODAL FOOTER */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 shrink-0">
                <span>{t('ai.supportedFormatsLabel', EXAMPLE_UI_LABELS.supportedFormats[uiLang])}</span>

                <div className="flex items-center gap-2">
                  {(activeExample || showGeneralPhotoGuide) ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewExampleCategory(null);
                          setShowGeneralPhotoGuide(false);
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer inline-flex items-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                        <span>{t('ai.backToCategories', EXAMPLE_UI_LABELS.backToCategories[uiLang])}</span>
                      </button>

                      {activeExample && (
                        <button
                          type="button"
                          onClick={() => handleSelectCategory(activeExample.category)}
                          className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <ImagePlus className="w-3.5 h-3.5" />
                          <span>{t('ai.selectAndUploadCategory', EXAMPLE_UI_LABELS.selectThisCategory[uiLang])}</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleCloseCategorySelector}
                      className="px-4 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold hover:bg-slate-200 cursor-pointer"
                    >
                      {language === 'ar' ? 'إلغاء' : 'Annuler'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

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
                {t('common.cancel', 'Annuler')}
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
            <span className="hidden sm:inline">{t('ai.thinkingLabel', 'Réflexion :')}</span>
            <select
              value={thinkingMode}
              onChange={(e) => handleThinkingModeChange(e.target.value as ThinkingMode)}
              className="bg-transparent text-white font-bold outline-none cursor-pointer"
              title={t('ai.thinkingTitle', 'Mode de réflexion')}
            >
              <option value="rapide" className="text-slate-900 bg-white">
                {t('ai.thinkingFast', 'Rapide')}
              </option>
              <option value="approfondi" className="text-slate-900 bg-white">
                {t('ai.thinkingDeep', 'Approfondi')}
              </option>
              <option value="maximum" className="text-slate-900 bg-white">
                {t('ai.thinkingMax', 'Maximum')}
              </option>
            </select>
          </div>
          {privacyAccepted && (
            <button
              type="button"
              onClick={handleWithdrawConsent}
              title={
                language === 'ar'
                  ? 'مراجعة أو سحب الموافقة على الخصوصية'
                  : 'Réviser ou retirer le consentement de confidentialité'
              }
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer shadow-xs"
            >
              <ShieldAlert className="w-4 h-4" />
            </button>
          )}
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
            {t('ai.privacyModalTitle', 'Protection du secret médical & Traitement IA externe')}
          </h3>
          <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-start space-y-2">
            <p>
              • <strong>{t('ai.privacyBullet1Title', 'Traitement externe sécurisé :')}</strong>{' '}
              {t(
                'ai.privacyBullet1Desc',
                'Vos questions et les images que vous envoyez sont traitées par le service IA distant (Cloudflare Worker / Google Gemini) ou par le moteur local hors ligne.'
              )}
            </p>
            <p>
              • <strong>{t('ai.privacyBullet2Title', 'Statistiques strictement anonymisées :')}</strong>{' '}
              {t(
                'ai.privacyBullet2Desc',
                'Le contexte transmis par défaut contient uniquement des indicateurs statistiques agrégés et anonymes (aucun nom de patient, aucun numéro de téléphone, aucun nom de cabinet ou de médecin).'
              )}
            </p>
            <p>
              • <strong>{t('ai.privacyBullet3Title', 'Secret médical & autorisation :')}</strong>{' '}
              {t(
                'ai.privacyBullet3Desc',
                "La saisie d'identifiants patients ou l'envoi d'images de listes médicales requiert l'autorisation appropriée."
              )}
            </p>
            <p>
              • <strong>{t('ai.privacyBullet4Title', 'Validation obligatoire avant import :')}</strong>{' '}
              {t(
                'ai.privacyBullet4Desc',
                'Les données extraites doivent toujours être vérifiées et validées manuellement avant d\'être enregistrées dans votre base SQLite locale. Vous pouvez retirer ce consentement à tout moment via l\'icône bouclier en haut.'
              )}
            </p>
          </div>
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
                      ? 'bg-blue-600 text-white rounded-se-none'
                      : 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 rounded-ss-none'
                  }`}
                >
                  {/* User request with image thumbnails */}
                  {m.type === 'image_analysis_request' && m.imageAttachments && (
                    <div className="space-y-2 mb-2">
                      {m.category && (
                        <span className="inline-block px-2.5 py-1 rounded-md bg-white/20 text-white text-[11px] font-bold">
                          {t('ai.destination', 'Destination')} :{' '}
                          {m.category === 'auto'
                            ? language === 'ar'
                              ? 'تحديد تلقائي (AI)'
                              : 'Détection automatique (IA)'
                            : (language === 'ar'
                                ? CATEGORY_DEFINITIONS[m.category]?.labelAr
                                : CATEGORY_DEFINITIONS[m.category]?.labelFr) || m.category}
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

                  {/* NO-TABLE OR AMBIGUITY CLARIFICATION CARD */}
                  {m.type === 'image_analysis_result' &&
                    m.resultData &&
                    (m.resultData.tableFound === false ||
                      m.resultData.multipleTablesAmbiguous ||
                      (m.resultData.categoryAmbiguous && m.resultData.rows.length === 0)) && (() => {
                      const result = m.resultData;
                      const candidateList: ListCategory[] =
                        result.candidateCategories && result.candidateCategories.length > 0
                          ? result.candidateCategories.filter((c) => allowedVisionCats.has(c))
                          : [];

                      return (
                        <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-start gap-2.5">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <div className="space-y-1">
                              <div className="font-bold">
                                {result.tableFound === false
                                  ? t('ai.noTableDetectedTitle', 'Aucun tableau médical exploitable détecté')
                                  : result.multipleTablesAmbiguous
                                  ? t('ai.multipleTablesTitle', 'Plusieurs tableaux détectés — clarification requise')
                                  : t('ai.ambiguousCategoryTitle', 'Catégorie du tableau ambiguë — clarification requise')}
                              </div>
                              <p className="leading-relaxed">
                                {result.noTableReason || result.summaryMessage}
                              </p>
                            </div>
                          </div>

                          {m.sourceFiles && m.sourceFiles.length > 0 && candidateList.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                                {t('ai.selectExactCategoryPrompt', "Sélectionnez la catégorie exacte pour relancer l'extraction :")}
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {candidateList.map((candCat) => (
                                  <button
                                    key={candCat}
                                    type="button"
                                    disabled={isLoading || isAnalyzingImage}
                                    onClick={() => handleClarifyAndReanalyze(m.sourceFiles!, candCat)}
                                    className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-xs font-bold cursor-pointer transition-colors"
                                  >
                                    {language === 'ar'
                                      ? CATEGORY_DEFINITIONS[candCat]?.labelAr
                                      : CATEGORY_DEFINITIONS[candCat]?.labelFr}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                  {/* STRUCTURED EXTRACTION RESULT: EDITABLE TABLE */}
                  {m.type === 'image_analysis_result' &&
                    m.resultData &&
                    m.resultData.tableFound !== false &&
                    m.resultData.rows.length > 0 &&
                    (() => {
                      const result = m.resultData;
                      const fieldDefs = CATEGORY_DEFINITIONS[result.category].fields;
                      const fieldLabelByKey = new Map<string, string>(
                        fieldDefs.map((f) => [f.key, language === 'ar' ? f.labelAr : f.labelFr])
                      );
                      const existingPatients = (StorageRepository.getPatients() || []).filter((p) => !p.archived);
                      const getBlockingErrors = (r: ExtractedRecordRow): string[] =>
                        Array.isArray(r._deterministicUncertainFields)
                          ? r._deterministicUncertainFields
                          : r._uncertainFields || [];
                      const selectableValidRows = result.rows.filter(
                        (r) => getBlockingErrors(r).length === 0
                      );
                      const confirmableDoubtedCount = result.rows.filter(
                        (r) => (r._uncertainFields?.length || 0) > 0 && getBlockingErrors(r).length === 0
                      ).length;
                      const validSelectedCount = result.rows.filter(
                        (r) => r._selected && (!r._uncertainFields || r._uncertainFields.length === 0)
                      ).length;

                      return (
                        <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                          {existingPatients.length > 0 && (
                            <datalist id={`ai-patients-list-${m.id}`}>
                              {existingPatients.map((p) => (
                                <option
                                  key={p.id}
                                  value={`${p.lastName} ${p.firstName}`.trim()}
                                  label={`${p.reference ? `${p.reference} — ` : ''}${p.lastName} ${p.firstName}`}
                                />
                              ))}
                            </datalist>
                          )}

                          {/* Summary Badges */}
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-1 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 text-xs font-bold border border-teal-200/60 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
                              <span>
                                {result.verificationSummary?.secondPassExecuted
                                  ? t('ai.verifiedStagesBadge', 'Tableau vérifié (Stages A, B & C)')
                                  : result.extractionSource === 'local_ocr'
                                  ? t('ai.localOcrBadge', 'OCR local structuré')
                                  : t('ai.isolatedStagesBadge', 'Tableau isolé (Stages A & B)')}
                              </span>
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-200/60">
                              {language === 'ar'
                                ? CATEGORY_DEFINITIONS[result.category]?.labelAr
                                : CATEGORY_DEFINITIONS[result.category]?.labelFr}
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold border border-blue-200/60">
                              {result.totalDetected} {t('ai.detectedRowsCount', result.totalDetected === 1 ? 'ligne détectée' : 'lignes détectées')}
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200/60">
                              {result.validCount} {t('ai.validRowsCount', result.validCount <= 1 ? 'valide' : 'valides')}
                            </span>
                            {result.uncertainCount > 0 && (
                              <span className="px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 text-xs font-bold border border-amber-200/60 flex items-center gap-1">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>{result.uncertainCount} {t('ai.toReviewCount', 'à réviser')}</span>
                              </span>
                            )}
                            {result.duplicateCount > 0 && (
                              <span className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-bold border border-rose-200/60">
                                {result.duplicateCount} {t('ai.potentialDuplicatesCount', 'doublon(s) potentiel(s)')}
                              </span>
                            )}
                          </div>

                          {/* Verification discrepancy notes if Stage C adjusted any cells */}
                          {result.verificationSummary &&
                            result.verificationSummary.correctionsApplied &&
                            result.verificationSummary.correctionsApplied.length > 0 && (
                              <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 text-xs">
                                <span className="font-bold">{t('ai.qualityControlPass2', 'Contrôle qualité (Passe 2) :')} </span>
                                {result.verificationSummary.correctionsApplied.join(' • ')}
                              </div>
                            )}

                          {/* Discrepancy warning banner */}
                          {result.uncertainCount > 0 && (
                            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                <span>
                                  {result.uncertainCount}{' '}
                                  {t(
                                    'ai.uncertainRowsWarning',
                                    'enregistrement(s) contiennent des champs incertains, manquants, invalides ou un patient non résolu. Corrigez-les pour pouvoir les sélectionner.'
                                  )}
                                </span>
                              </div>
                              {confirmableDoubtedCount > 0 && (
                                <button
                                  type="button"
                                  data-testid={`ai-confirm-all-btn-${m.id}`}
                                  onClick={() => handleConfirmAllValidDoubted(m.id)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>
                                    {language === 'ar'
                                      ? `تأكيد الأسطر الصالحة (${confirmableDoubtedCount})`
                                      : `Tout confirmer (${confirmableDoubtedCount})`}
                                  </span>
                                </button>
                              )}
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
                                      disabled={selectableValidRows.length === 0}
                                      checked={
                                        selectableValidRows.length > 0 &&
                                        selectableValidRows.every((r) => r._selected)
                                      }
                                      onChange={(e) => {
                                        const check = e.target.checked;
                                        setMessages((prev) =>
                                          prev.map((msgItem) => {
                                            if (msgItem.id !== m.id || !msgItem.resultData) return msgItem;
                                            if (!check) {
                                              return {
                                                ...msgItem,
                                                resultData: {
                                                  ...msgItem.resultData,
                                                  rows: msgItem.resultData.rows.map((r) => ({
                                                    ...r,
                                                    _selected: false,
                                                  })),
                                                },
                                              };
                                            }
                                            const confirmedRes = VisionExtractionService.confirmAllValidDoubtedRows(
                                              msgItem.resultData.category,
                                              msgItem.resultData.rows
                                            );
                                            return {
                                              ...msgItem,
                                              resultData: {
                                                ...msgItem.resultData,
                                                ...confirmedRes,
                                                rows: confirmedRes.rows.map((r) => ({
                                                  ...r,
                                                  _selected:
                                                    r._uncertainFields && r._uncertainFields.length > 0 ? false : true,
                                                })),
                                              },
                                            };
                                          })
                                        );
                                      }}
                                    />
                                  </th>
                                  <th className="p-2 whitespace-nowrap text-start">{t('common.status', 'Statut')}</th>
                                  {fieldDefs.map((f) => (
                                    <th key={f.key} className="p-2.5 whitespace-nowrap text-start">
                                      {language === 'ar' ? f.labelAr : f.labelFr}
                                      {f.required && <span className="text-rose-500 ms-0.5">*</span>}
                                    </th>
                                  ))}
                                  <th className="p-2 w-10 text-center">{t('common.actions', 'Action')}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-normal">
                                {result.rows.map((row) => {
                                  const blockingErrors = getBlockingErrors(row);
                                  const hasUncertain = (row._uncertainFields?.length || 0) > 0;
                                  const hasBlockingErrors = blockingErrors.length > 0;
                                  const canConfirmRow = hasUncertain && !hasBlockingErrors;
                                  return (
                                    <tr
                                      key={row._rowId}
                                      className={`hover:bg-blue-50/40 dark:hover:bg-slate-800/40 transition-colors ${
                                        row._isDuplicate
                                          ? 'bg-rose-50/30 dark:bg-rose-950/20'
                                          : !row._selected && hasBlockingErrors
                                          ? 'opacity-75 bg-slate-50 dark:bg-slate-950/30'
                                          : !row._selected
                                          ? 'bg-amber-50/20 dark:bg-amber-950/10'
                                          : ''
                                      }`}
                                    >
                                      <td className="p-2 text-center">
                                        <input
                                          type="checkbox"
                                          checked={row._selected}
                                          disabled={hasBlockingErrors}
                                          data-testid={`ai-row-checkbox-${row._rowId}`}
                                          title={
                                            hasBlockingErrors
                                              ? row._patientMatchReason ||
                                                `${t(
                                                  'ai.completeRequiredToSelect',
                                                  'Complétez les champs obligatoires/invalides avant de sélectionner cette ligne'
                                                )} (${blockingErrors
                                                  .map((k) => fieldLabelByKey.get(k) || k)
                                                  .join(', ')})`
                                              : canConfirmRow
                                              ? language === 'ar'
                                                ? 'تحديد وتأكيد صحة هذا السطر'
                                                : 'Cocher pour confirmer que les valeurs sont correctes'
                                              : undefined
                                          }
                                          onChange={() => handleToggleSelectRow(m.id, row._rowId)}
                                        />
                                      </td>
                                      <td className="p-1.5 whitespace-nowrap">
                                        {row._isDuplicate ? (
                                          <span
                                            title={row._duplicateReason || t('ai.duplicateDetected', 'Doublon détecté')}
                                            className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 text-[10px] font-bold"
                                          >
                                            {t('ai.statusDuplicate', 'Doublon')}
                                          </span>
                                        ) : canConfirmRow ? (
                                          <div className="flex items-center gap-1">
                                            <span
                                              title={`${t('ai.statusToVerify', 'À vérifier')} : ${row._uncertainFields
                                                .map((k) => fieldLabelByKey.get(k) || k)
                                                .join(', ')}`}
                                              className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 text-[10px] font-bold"
                                            >
                                              {t('ai.statusToVerify', 'À vérifier')}
                                            </span>
                                            <button
                                              type="button"
                                              data-testid={`ai-confirm-row-btn-${row._rowId}`}
                                              onClick={() => handleConfirmRow(m.id, row._rowId)}
                                              title={
                                                language === 'ar'
                                                  ? 'تأكيد أن القيم صحيحة كما في الصورة'
                                                  : 'Confirmer que ces valeurs sont correctes'
                                              }
                                              className="px-1.5 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold flex items-center gap-0.5 cursor-pointer transition-colors"
                                            >
                                              <Check className="w-3 h-3" />
                                              <span>{language === 'ar' ? 'تأكيد' : 'Confirmer'}</span>
                                            </button>
                                          </div>
                                        ) : hasUncertain ? (
                                          <div className="flex flex-col items-start gap-0.5">
                                            <span
                                              title={
                                                row._patientMatchReason ||
                                                `${t('ai.statusToVerify', 'À vérifier')} : ${blockingErrors
                                                  .map((k) => fieldLabelByKey.get(k) || k)
                                                  .join(', ')}`
                                              }
                                              className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 text-[10px] font-bold"
                                            >
                                              {t('ai.statusToVerify', 'À vérifier')}
                                            </span>
                                            <span className="text-[10px] text-rose-600 dark:text-rose-400 max-w-[140px] truncate">
                                              {blockingErrors.map((k) => fieldLabelByKey.get(k) || k).join(', ')}
                                            </span>
                                          </div>
                                        ) : (
                                          <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                            {t('ai.statusValid', 'Valide')}
                                          </span>
                                        )}
                                      </td>
                                      {fieldDefs.map((f) => {
                                        const isUncertain = row._uncertainFields?.includes(f.key);
                                        const isFieldBlocking = blockingErrors.includes(f.key);
                                        const canConfirmCell = isUncertain && !isFieldBlocking;
                                        const rawVal = row[f.key] ?? '';
                                        const rawStr = String(rawVal);
                                        const isMalformedDateValue =
                                          f.type === 'date' &&
                                          rawStr.trim() !== '' &&
                                          !/^\d{4}-\d{2}-\d{2}$/.test(rawStr.trim());
                                        return (
                                          <td key={f.key} className="p-1.5 whitespace-nowrap align-top">
                                            <div className="flex items-center gap-1">
                                              {f.type === 'select' && f.options ? (
                                                <select
                                                  value={rawVal}
                                                  onChange={(e) =>
                                                    handleUpdateCell(m.id, row._rowId, f.key, e.target.value)
                                                  }
                                                  className={`w-full px-2 py-1 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 transition-all ${
                                                    isUncertain
                                                      ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 focus:ring-amber-500'
                                                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:ring-blue-500'
                                                  }`}
                                                >
                                                  <option value="">--</option>
                                                  {f.options.map((opt) => (
                                                    <option key={opt.value} value={opt.value}>
                                                      {language === 'ar' && opt.value === 'M'
                                                        ? t('patients.genderM', 'ذكر (M)')
                                                        : language === 'ar' && opt.value === 'F'
                                                        ? t('patients.genderF', 'أنثى (F)')
                                                        : opt.label}
                                                    </option>
                                                  ))}
                                                </select>
                                              ) : (
                                                <input
                                                  type={
                                                    f.type === 'number'
                                                      ? 'number'
                                                      : f.type === 'date' && !isMalformedDateValue
                                                      ? 'date'
                                                      : 'text'
                                                  }
                                                  step={f.type === 'number' ? 'any' : undefined}
                                                  list={
                                                    f.key === 'patientName' && existingPatients.length > 0
                                                      ? `ai-patients-list-${m.id}`
                                                      : undefined
                                                  }
                                                  placeholder={
                                                    isMalformedDateValue
                                                      ? 'AAAA-MM-JJ'
                                                      : f.type === 'text' && f.required
                                                      ? language === 'ar'
                                                        ? 'مطلوب'
                                                        : 'Requis'
                                                      : undefined
                                                  }
                                                  value={rawVal}
                                                  title={
                                                    isUncertain && f.key === 'patientName' && row._patientMatchReason
                                                      ? row._patientMatchReason
                                                      : undefined
                                                  }
                                                  onChange={(e) =>
                                                    handleUpdateCell(m.id, row._rowId, f.key, e.target.value)
                                                  }
                                                  className={`w-full min-w-[95px] px-2 py-1 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 transition-all ${
                                                    isUncertain
                                                      ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 focus:ring-amber-500'
                                                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:ring-blue-500'
                                                  }`}
                                                />
                                              )}
                                              {canConfirmCell && (
                                                <button
                                                  type="button"
                                                  onClick={() => handleConfirmField(m.id, row._rowId, f.key)}
                                                  title={
                                                    language === 'ar'
                                                      ? 'تأكيد صحة هذا الحقل'
                                                      : 'Confirmer ce champ tel quel'
                                                  }
                                                  className="p-1 rounded bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/60 dark:hover:bg-emerald-900 text-emerald-700 dark:text-emerald-300 shrink-0 cursor-pointer"
                                                >
                                                  <Check className="w-3 h-3" />
                                                </button>
                                              )}
                                            </div>
                                            {isFieldBlocking && f.key === 'patientName' && row._patientMatchReason && (
                                              <div className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5 max-w-[180px] whitespace-normal leading-tight">
                                                {row._patientMatchReason}
                                              </div>
                                            )}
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
                                  );
                                })}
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
                                disabled={validSelectedCount === 0}
                                onClick={() => handleInitiateImport(m.id, result.category, result.rows)}
                                className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-xs shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                <span>
                                  {t('ai.acceptAndImport', 'Accepter et importer')} ({validSelectedCount})
                                </span>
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
                          {language === 'ar'
                            ? `تم حفظ ${m.importData.importedCount} سجل(ات) في قاعدة البيانات المحلية SQLite.`
                            : `${m.importData.importedCount} ${
                                m.importData.importedCount === 1
                                  ? 'enregistrement enregistré'
                                  : 'enregistrements enregistrés'
                              } dans la base SQLite locale.`}
                        </span>
                      </div>
                      {onNavigateModule && canAccessModule(categoryToModuleMap[m.importData.category]) && (
                        <button
                          type="button"
                          onClick={() => onNavigateModule(categoryToModuleMap[m.importData!.category])}
                          className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-2xs transition-transform active:scale-95 cursor-pointer mt-1"
                        >
                          <span>
                            {t('ai.openModule', 'Ouvrir le module')}{' '}
                            {language === 'ar'
                              ? CATEGORY_DEFINITIONS[m.importData.category].moduleNameAr
                              : CATEGORY_DEFINITIONS[m.importData.category].moduleNameFr}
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
                    dir="ltr"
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
                      ? t('ai.analysisInProgress', "Analyse de l'image et extraction structurée en cours...")
                      : t('ai.processingRequest', "L'assistant traite votre demande...")}
                  </span>
                </div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* SUGGESTED QUESTIONS PILLS */}
          <div className="px-4 py-2.5 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 overflow-x-auto flex items-center gap-2 shrink-0">
            <span className="text-[10px] font-bold uppercase text-slate-400 shrink-0">
              {t('ai.suggestionsLabel', 'Suggestions :')}
            </span>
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
                    {selectedCategory === 'auto'
                      ? language === 'ar'
                        ? 'تحديد تلقائي (AI)'
                        : 'Détection automatique (IA)'
                      : language === 'ar'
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
                  title={t('ai.addAnotherImage', 'Ajouter une autre image')}
                  className="w-20 h-20 shrink-0 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 flex flex-col items-center justify-center text-slate-400 hover:text-blue-600 transition-colors cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                  <span className="text-[10px] font-bold mt-1">{t('ai.addImageShort', '+ Image')}</span>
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

              {/* Attachment button — opens category selector if vision import permitted */}
              {canVisionImport && categoryChoices.length > 0 && (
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
              )}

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
                      : "Cliquez sur Envoyer pour analyser et extraire les données de l'image..."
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
              <span>{t('ai.sendHint', 'Appuyez sur Entrée pour envoyer • Shift + Entrée pour saut de ligne')}</span>
              <button
                type="button"
                onClick={handleWithdrawConsent}
                className="hover:text-slate-600 dark:hover:text-slate-200 underline cursor-pointer"
              >
                {t('ai.privacyConsentLink', 'Confidentialité & Consentement IA')}
              </button>
            </div>
          </div>
        </>
      )}
    </div>,
    document.body
  );
};
