import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Send,
  Bot,
  Sparkles,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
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
  Info,
  RefreshCw,
  Edit3,
  Search,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  UserPlus,
  AlertCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useTranslation } from '../../i18n/LanguageContext';
import { ASSISTANT_CONFIG, ThinkingMode } from '../../config/assistant';
import { AssistantDataService } from '../../services/assistantDataService';
import type { Patient } from '../../types';
import {
  VisionExtractionService,
  CATEGORY_DEFINITIONS,
  ListCategory,
  ExtractedRecordRow,
  ExtractionResult,
  ExtractionQualityStatus,
  ManualReviewStatus,
} from '../../services/visionExtractionService';
import {
  CATEGORY_VISUAL_EXAMPLES,
  EXAMPLE_UI_LABELS,
  FICTIONAL_STAMP_TEXT,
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
  const [acknowledgedDiscrepancies, setAcknowledgedDiscrepancies] = useState<Record<string, boolean>>({});

  // Manual row review drawer/modal & retry state
  const [reviewModalState, setReviewModalState] = useState<{ messageId: string; rowId: string } | null>(null);
  const [reviewSourcePreviews, setReviewSourcePreviews] = useState<string[]>([]);
  const [reviewImagePageIndex, setReviewImagePageIndex] = useState<number>(0);
  const [reviewImageZoom, setReviewImageZoom] = useState<boolean>(false);
  const [reviewBlockError, setReviewBlockError] = useState<string | null>(null);
  const [patientSearchQuery, setPatientSearchQuery] = useState<string>('');
  const [retryingMessageId, setRetryingMessageId] = useState<string | null>(null);
  const [bulkConfirmNotice, setBulkConfirmNotice] = useState<
    Record<string, { type: 'success' | 'warning'; text: string }>
  >({});
  const [quickCreatePatientsModal, setQuickCreatePatientsModal] = useState<{
    messageId: string;
    entries: Array<{
      key: string;
      lastName: string;
      firstName: string;
      gender: 'M' | 'F';
      preferredReference: string;
      birthDate: string;
      phone: string;
      rowIds: string[];
    }>;
    errors?: string[];
  } | null>(null);
  const [isCreatingPatients, setIsCreatingPatients] = useState<boolean>(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  // Category choices with icons (FR, AR, EN)
  const categoryChoices: {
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

  // Build & revoke object URLs for the Row Review Modal source document preview
  const activeReviewMessage = reviewModalState
    ? messages.find((msg) => msg.id === reviewModalState.messageId) || null
    : null;

  useEffect(() => {
    if (!activeReviewMessage?.sourceFiles || activeReviewMessage.sourceFiles.length === 0) {
      setReviewSourcePreviews([]);
      return;
    }
    const urls = activeReviewMessage.sourceFiles.map((file) => URL.createObjectURL(file));
    setReviewSourcePreviews(urls);
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [activeReviewMessage?.id, activeReviewMessage?.sourceFiles]);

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
    const categoryDef = CATEGORY_DEFINITIONS[clarifiedCategory];
    setIsLoading(true);
    setIsAnalyzingImage(true);
    setConnectionStatus('connecting');

    try {
      const extractionResult = await VisionExtractionService.analyzeImage(clarifiedCategory, files, '');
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
          text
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
      const safeContext = await AssistantDataService.buildSafeAssistantContext();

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
        id: `welcome-${Date.now()}`,
        sender: 'assistant',
        type: 'text',
        text: welcomeText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
  };

  const rebuildEditedResult = (prevResult: ExtractionResult, nextRows: ExtractedRecordRow[]): ExtractionResult => {
    const recalculated = VisionExtractionService.recalculateRowValidationAndDuplicates(
      prevResult.category,
      nextRows
    );
    return VisionExtractionService.buildReconciledExtractionResult(recalculated, {
      ...prevResult,
      ...recalculated,
    });
  };

  // RETRY REMOTE AI VISION ANALYSIS ON AN EXISTING MESSAGE'S SOURCE IMAGES
  const handleRetryVisionAnalysis = async (message: ChatMessage) => {
    if (!message.sourceFiles || message.sourceFiles.length === 0 || isLoading || isAnalyzingImage) return;
    const categoryArg: ListCategory | 'auto' =
      message.resultData?.category || (message.category as ListCategory | 'auto') || 'auto';

    setRetryingMessageId(message.id);
    setIsLoading(true);
    setIsAnalyzingImage(true);
    setConnectionStatus('connecting');

    try {
      const extractionResult = await VisionExtractionService.analyzeImage(categoryArg, message.sourceFiles, '');
      setConnectionStatus(extractionResult.extractionSource === 'local_ocr' ? 'offline' : 'available');
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === message.id
            ? {
                ...msg,
                text: extractionResult.summaryMessage,
                category: extractionResult.category || msg.category,
                resultData: extractionResult,
                timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              }
            : msg
        )
      );
      setBulkConfirmNotice((prev) => {
        const copy = { ...prev };
        delete copy[message.id];
        return copy;
      });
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
            (language === 'ar'
              ? 'تعذر إعادة تحليل الصورة بالذكاء الاصطناعي.'
              : "Impossible de relancer l'analyse IA pour cette image."),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setRetryingMessageId(null);
      setIsLoading(false);
      setIsAnalyzingImage(false);
    }
  };

  // OPEN ROW REVIEW MODAL / DRAWER
  const handleOpenRowReview = (messageId: string, row: ExtractedRecordRow) => {
    setReviewModalState({ messageId, rowId: row._rowId });
    setReviewImagePageIndex(Math.max(0, (row._sourcePage || 1) - 1));
    setReviewImageZoom(false);
    setReviewBlockError(null);
    setPatientSearchQuery(String(row.patientName || row.patientReference || '').trim());
  };

  // ASSIGN AN EXISTING PATIENT MANUALLY INSIDE ROW REVIEW
  const handleAssignPatientInReview = (messageId: string, rowId: string, patient: Patient) => {
    setReviewBlockError(null);
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const nextCalc = VisionExtractionService.assignPatientToRow(
          msg.resultData.category,
          msg.resultData.rows,
          rowId,
          patient
        );
        return {
          ...msg,
          resultData: VisionExtractionService.buildReconciledExtractionResult(nextCalc, {
            ...msg.resultData,
            ...nextCalc,
          }),
        };
      })
    );
  };

  // EXPLICITLY CONFIRM A SINGLE ROW AFTER HUMAN REVIEW
  const handleConfirmRowAfterReview = (messageId: string, rowId: string) => {
    const targetMsg = messages.find((m) => m.id === messageId);
    if (!targetMsg?.resultData) return;

    const outcome = VisionExtractionService.confirmRowAfterReview(
      targetMsg.resultData.category,
      targetMsg.resultData.rows,
      rowId
    );

    const reconciled = VisionExtractionService.buildReconciledExtractionResult(outcome.result, {
      ...targetMsg.resultData,
      ...outcome.result,
    });

    setMessages((prev) =>
      prev.map((msg) => (msg.id === messageId ? { ...msg, resultData: reconciled } : msg))
    );

    if (!outcome.confirmed) {
      const errorReasons = outcome.blockingIssues
        .filter((issue) => issue.severity === 'error')
        .map((issue) => issue.reason);
      setReviewBlockError(
        errorReasons.length > 0
          ? errorReasons.join(' • ')
          : language === 'ar'
          ? 'توجد حقول إلزامية ناقصة أو غير صالحة.'
          : 'Des champs obligatoires sont manquants ou invalides.'
      );
      return;
    }

    setReviewBlockError(null);

    // Move to the next row needing review if one remains, otherwise close the modal
    const currentIdx = reconciled.rows.findIndex((r) => r._rowId === rowId);
    const nextToReview =
      reconciled.rows.slice(currentIdx + 1).find(
        (r) => !r._isDuplicate && (r._uncertainFields.length > 0 || (reconciled.extractionSource === 'local_ocr' && !r._manuallyConfirmed))
      ) ||
      reconciled.rows.find(
        (r) => r._rowId !== rowId && !r._isDuplicate && (r._uncertainFields.length > 0 || (reconciled.extractionSource === 'local_ocr' && !r._manuallyConfirmed))
      );

    if (nextToReview) {
      handleOpenRowReview(messageId, nextToReview);
    } else {
      setReviewModalState(null);
    }
  };

  // BULK CONFIRM ALL VALID REVIEWED / NON-BLOCKED ROWS
  const handleBulkConfirmValidRows = (messageId: string) => {
    const targetMsg = messages.find((m) => m.id === messageId);
    if (!targetMsg?.resultData) return;

    const bulkOutcome = VisionExtractionService.bulkConfirmRows(
      targetMsg.resultData.category,
      targetMsg.resultData.rows
    );
    const reconciled = VisionExtractionService.buildReconciledExtractionResult(bulkOutcome.result, {
      ...targetMsg.resultData,
      ...bulkOutcome.result,
    });

    setMessages((prev) =>
      prev.map((msg) => (msg.id === messageId ? { ...msg, resultData: reconciled } : msg))
    );

    if (bulkOutcome.blockedCount > 0) {
      const details = bulkOutcome.blockedReasons.slice(0, 3).join(' • ');
      setBulkConfirmNotice((prev) => ({
        ...prev,
        [messageId]: {
          type: 'warning',
          text:
            language === 'ar'
              ? `تم تأكيد ${bulkOutcome.confirmedCount} سطر(اً). بقي ${bulkOutcome.blockedCount} سطر(اً) محجوباً بسبب حقول إلزامية أو مريض غير مرتبط${details ? ` (${details})` : ''}.`
              : `${bulkOutcome.confirmedCount} ligne(s) confirmée(s). ${bulkOutcome.blockedCount} ligne(s) bloquée(s) pour champs obligatoires manquants ou patient non résolu${details ? ` (${details})` : ''}.`,
        },
      }));
    } else {
      setBulkConfirmNotice((prev) => ({
        ...prev,
        [messageId]: {
          type: 'success',
          text:
            language === 'ar'
              ? `تم تأكيد ${bulkOutcome.confirmedCount} سطر(اً) يدوياً بعد التحقق.`
              : `${bulkOutcome.confirmedCount} ligne(s) confirmée(s) manuellement pour l'importation.`,
        },
      }));
    }
  };

  // OPEN QUICK-CREATE MISSING PATIENTS MODAL (FROM TABLE BANNER OR SINGLE ROW REVIEW)
  const handleOpenQuickCreateMissingPatients = (messageId: string, singleRow?: ExtractedRecordRow) => {
    const targetMsg = messages.find((m) => m.id === messageId);
    if (!targetMsg?.resultData) return;

    const candidateRows = singleRow
      ? [singleRow]
      : targetMsg.resultData.rows.filter(
          (r) =>
            !r._isDuplicate &&
            r._patientMatchStatus === 'unresolved' &&
            String(r.patientName || '').trim().length >= 2
        );

    if (candidateRows.length === 0) return;

    const grouped = new Map<
      string,
      {
        key: string;
        lastName: string;
        firstName: string;
        gender: 'M' | 'F';
        preferredReference: string;
        birthDate: string;
        phone: string;
        rowIds: string[];
      }
    >();

    for (const r of candidateRows) {
      const refClean = String(r.patientReference || '').trim().toUpperCase();
      const nameClean = String(r.patientName || '').trim();
      const groupKey = refClean || nameClean.toLowerCase();
      if (!groupKey) continue;

      const existing = grouped.get(groupKey);
      if (existing) {
        existing.rowIds.push(r._rowId);
      } else {
        const split = VisionExtractionService.splitPatientDisplayName(nameClean);
        grouped.set(groupKey, {
          key: groupKey,
          lastName: split.lastName,
          firstName: split.firstName,
          gender: 'M',
          preferredReference: refClean,
          birthDate: '',
          phone: '',
          rowIds: [r._rowId],
        });
      }
    }

    const entries = Array.from(grouped.values());
    if (entries.length === 0) return;
    setQuickCreatePatientsModal({ messageId, entries });
  };

  // CREATE MISSING PATIENTS IN STORAGE & LINK TO EXTRACTED ROWS
  const handleSubmitQuickCreatePatients = async () => {
    if (!quickCreatePatientsModal || isCreatingPatients) return;
    const { messageId, entries } = quickCreatePatientsModal;
    const targetMsg = messages.find((m) => m.id === messageId);
    if (!targetMsg?.resultData) return;

    setIsCreatingPatients(true);
    try {
      const outcome = await VisionExtractionService.createAndAssignPatients(
        targetMsg.resultData.category,
        targetMsg.resultData.rows,
        entries
      );

      const reconciled = VisionExtractionService.buildReconciledExtractionResult(outcome.result, {
        ...targetMsg.resultData,
        ...outcome.result,
      });

      setMessages((prev) =>
        prev.map((msg) => (msg.id === messageId ? { ...msg, resultData: reconciled } : msg))
      );

      if (outcome.createdPatients.length > 0) {
        setBulkConfirmNotice((prev) => ({
          ...prev,
          [messageId]: {
            type: outcome.errors.length > 0 ? 'warning' : 'success',
            text:
              language === 'ar'
                ? `تم إنشاء ${outcome.createdPatients.length} ملف مريض وربطه بالأسطر المستخرجة. يمكنك الآن تأكيد الأسطر الصالحة أو مراجعتها.`
                : `${outcome.createdPatients.length} patient(s) créé(s) et lié(s) aux lignes extraites. Vous pouvez maintenant valider et sélectionner les lignes.`,
          },
        }));
      }

      if (outcome.errors.length === 0) {
        setQuickCreatePatientsModal(null);
      } else {
        const resolvedRowIds = new Set(
          reconciled.rows.filter((r) => r._matchedPatientId).map((r) => r._rowId)
        );
        setQuickCreatePatientsModal((prev) => {
          if (!prev) return null;
          const remaining = prev.entries.filter(
            (e) => e.rowIds.some((rid) => !resolvedRowIds.has(rid))
          );
          return remaining.length > 0
            ? { ...prev, entries: remaining, errors: outcome.errors }
            : null;
        });
      }
    } finally {
      setIsCreatingPatients(false);
    }
  };

  // UPDATE INLINE CELL VALUE IN EXTRACTED RESULTS & RECALCULATE VALIDATION + DUPLICATES LIVE
  const handleUpdateCell = (messageId: string, rowId: string, fieldKey: string, newValue: any) => {
    setReviewBlockError(null);
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const editedRows = msg.resultData.rows.map((row) => {
          if (row._rowId !== rowId) return row;
          const nextEdited = Array.from(new Set([...(row._editedFields || []), fieldKey]));
          const clearedBinding =
            fieldKey === 'patientName' || fieldKey === 'patientReference'
              ? { _matchedPatientId: undefined }
              : {};
          return { ...row, ...clearedBinding, [fieldKey]: newValue, _editedFields: nextEdited };
        });

        return {
          ...msg,
          resultData: rebuildEditedResult(msg.resultData, editedRows),
        };
      })
    );
  };

  // TOGGLE ROW SELECTION (only allowed when required fields are valid)
  const handleToggleSelectRow = (messageId: string, rowId: string) => {
    setMessages((prev) =>
      prev.map((msg) => {
        if (msg.id !== messageId || !msg.resultData) return msg;
        const updatedRows = msg.resultData.rows.map((row) => {
          if (row._rowId !== rowId) return row;
          if (!row._selected && row._uncertainFields && row._uncertainFields.length > 0) {
            return row; // Incomplete/invalid rows cannot be selected until fixed
          }
          return { ...row, _selected: !row._selected };
        });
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
        return {
          ...msg,
          resultData: rebuildEditedResult(msg.resultData, remainingRows),
        };
      })
    );
    if (reviewModalState?.messageId === messageId && reviewModalState.rowId === rowId) {
      setReviewModalState(null);
    }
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
        return {
          ...msg,
          resultData: rebuildEditedResult(msg.resultData, updatedRows),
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
      const outcome = await VisionExtractionService.importApprovedRecords(category, rows);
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
    t('ai.suggest1', "Combien de rendez-vous avons-nous aujourd'hui ?"),
    t('ai.suggest2', 'Combien de patients attendent actuellement ?'),
    t('ai.suggest3', 'Combien de consultations ont été enregistrées ce mois-ci ?'),
    t('ai.suggest4', "Quel est le montant total des paiements aujourd'hui ?"),
    t('ai.suggest5', 'Comment créer une nouvelle ordonnance ?'),
  ];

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

      {/* QUICK CREATE MISSING PATIENTS MODAL */}
      {quickCreatePatientsModal && (
        <div className="absolute inset-0 z-[70] bg-slate-900/70 backdrop-blur-xs p-3 sm:p-5 flex items-center justify-center animate-in fade-in duration-150">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950 shrink-0">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-blue-600" />
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  {language === 'ar'
                    ? `إنشاء المرضى المفقودين (${quickCreatePatientsModal.entries.length})`
                    : `Créer les patients manquants (${quickCreatePatientsModal.entries.length})`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickCreatePatientsModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {language === 'ar'
                  ? 'تحقق من أسماء المرضى وجنسهم قبل إضافتهم إلى قاعدة البيانات وربطهم بهذه القائمة:'
                  : "Vérifiez les informations ci-dessous avant d'enregistrer ces patients dans votre base locale et de les associer automatiquement aux lignes :"}
              </p>

              {quickCreatePatientsModal.errors && quickCreatePatientsModal.errors.length > 0 && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs space-y-0.5">
                  {quickCreatePatientsModal.errors.map((errMsg, errIdx) => (
                    <div key={errIdx}>{errMsg}</div>
                  ))}
                </div>
              )}

              <div className="space-y-2.5">
                {quickCreatePatientsModal.entries.map((entry, idx) => (
                  <div
                    key={entry.key}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                  >
                    <div className="sm:col-span-2 space-y-1">
                      <label className="block text-[10px] font-bold text-slate-500">
                        {language === 'ar' ? 'المرجع' : 'Réf.'}
                      </label>
                      <input
                        type="text"
                        value={entry.preferredReference}
                        onChange={(e) =>
                          setQuickCreatePatientsModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  entries: prev.entries.map((it, i) =>
                                    i === idx ? { ...it, preferredReference: e.target.value } : it
                                  ),
                                }
                              : null
                          )
                        }
                        placeholder="Auto"
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono"
                      />
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <label className="block text-[10px] font-bold text-slate-500">
                        {language === 'ar' ? 'اللقب *' : 'Nom *'}
                      </label>
                      <input
                        type="text"
                        value={entry.lastName}
                        onChange={(e) =>
                          setQuickCreatePatientsModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  entries: prev.entries.map((it, i) =>
                                    i === idx ? { ...it, lastName: e.target.value } : it
                                  ),
                                }
                              : null
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                      />
                    </div>

                    <div className="sm:col-span-4 space-y-1">
                      <label className="block text-[10px] font-bold text-slate-500">
                        {language === 'ar' ? 'الاسم *' : 'Prénom *'}
                      </label>
                      <input
                        type="text"
                        value={entry.firstName}
                        onChange={(e) =>
                          setQuickCreatePatientsModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  entries: prev.entries.map((it, i) =>
                                    i === idx ? { ...it, firstName: e.target.value } : it
                                  ),
                                }
                              : null
                          )
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="block text-[10px] font-bold text-slate-500">
                        {language === 'ar' ? 'الجنس' : 'Sexe'}
                      </label>
                      <select
                        value={entry.gender}
                        onChange={(e) =>
                          setQuickCreatePatientsModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  entries: prev.entries.map((it, i) =>
                                    i === idx ? { ...it, gender: e.target.value === 'F' ? 'F' : 'M' } : it
                                  ),
                                }
                              : null
                          )
                        }
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold"
                      >
                        <option value="M">M</option>
                        <option value="F">F</option>
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isCreatingPatients}
                onClick={() => setQuickCreatePatientsModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {language === 'ar' ? 'إلغاء' : 'Annuler'}
              </button>
              <button
                type="button"
                disabled={isCreatingPatients}
                onClick={handleSubmitQuickCreatePatients}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm cursor-pointer inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" />
                <span>
                  {isCreatingPatients
                    ? language === 'ar'
                      ? 'جاري الإنشاء...'
                      : 'Création...'
                    : language === 'ar'
                    ? `إنشاء وربط (${quickCreatePatientsModal.entries.length})`
                    : `Créer et associer (${quickCreatePatientsModal.entries.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ROW REVIEW MODAL / DRAWER (SOURCE IMAGE PREVIEW + FULL EDITORS + PATIENT PICKER) */}
      {reviewModalState && activeReviewMessage?.resultData && (() => {
        const resultData = activeReviewMessage.resultData;
        const rows = resultData.rows;
        const rowIndex = rows.findIndex((r) => r._rowId === reviewModalState.rowId);
        const activeRow = rowIndex >= 0 ? rows[rowIndex] : null;
        if (!activeRow) return null;

        const categoryDef = CATEGORY_DEFINITIONS[resultData.category];
        const blockingIssues = VisionExtractionService.getRowBlockingIssues(resultData.category, activeRow);
        const blockingErrors = blockingIssues.filter((i) => i.severity === 'error');
        const issuesByField = new Map<string, (typeof blockingIssues)[number]>();
        blockingIssues.forEach((issue) => {
          if (!issuesByField.has(issue.fieldKey)) {
            issuesByField.set(issue.fieldKey, issue);
          }
        });

        const requiresPatientLink = ['consultations', 'appointments', 'prescriptions', 'documents', 'payments'].includes(
          resultData.category
        );
        const patientCandidates = requiresPatientLink
          ? VisionExtractionService.searchPatientsForReview(patientSearchQuery)
          : [];

        const longTextFieldKeys = new Set([
          'reason',
          'diagnosis',
          'clinicalExamination',
          'observations',
          'plannedTreatment',
          'recommendations',
          'content',
          'instructions',
          'description',
          'posology',
          'address',
        ]);

        const reviewStatusLabel = (status?: ManualReviewStatus) => {
          switch (status) {
            case 'ai_verified':
              return { label: language === 'ar' ? 'موثق بالذكاء الاصطناعي' : "Vérifié par l'IA", cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' };
            case 'manually_reviewed':
              return { label: language === 'ar' ? 'تمت المراجعة يدوياً' : 'Vérifié manuellement', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300' };
            case 'ocr_only':
              return { label: language === 'ar' ? 'OCR فقط' : 'OCR uniquement', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300' };
            case 'invalid_for_import':
              return { label: language === 'ar' ? 'غير صالح للاستيراد' : 'Invalide pour import', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300' };
            default:
              return { label: language === 'ar' ? 'يحتاج تصحيحاً' : 'À corriger', cls: 'bg-orange-100 text-orange-800 dark:bg-orange-950/70 dark:text-orange-300' };
          }
        };

        const badge = reviewStatusLabel(activeRow._manualReviewStatus);
        const activeImageUrl =
          reviewSourcePreviews[Math.min(reviewImagePageIndex, Math.max(0, reviewSourcePreviews.length - 1))];

        return (
          <div className="absolute inset-0 z-[60] bg-slate-900/70 backdrop-blur-xs p-2 sm:p-5 flex items-center justify-center animate-in fade-in duration-150">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-6xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden">
              {/* Drawer Header */}
              <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-slate-950 shrink-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Edit3 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    {language === 'ar' ? 'مراجعة السطر' : 'Révision de la ligne'}{' '}
                    <span className="font-mono text-xs text-slate-500">
                      ({typeof activeRow._sourcePage === 'number' ? `P${activeRow._sourcePage} · ` : ''}L
                      {activeRow._sourceRowNumber || rowIndex + 1} / {rows.length})
                    </span>
                  </h3>
                  <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${badge.cls}`}>{badge.label}</span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={rowIndex <= 0}
                    onClick={() => handleOpenRowReview(activeReviewMessage.id, rows[rowIndex - 1])}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer flex items-center gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                    <span>{language === 'ar' ? 'السابق' : 'Précédent'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={rowIndex >= rows.length - 1}
                    onClick={() => handleOpenRowReview(activeReviewMessage.id, rows[rowIndex + 1])}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer flex items-center gap-1"
                  >
                    <span>{language === 'ar' ? 'التالي' : 'Suivant'}</span>
                    <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewModalState(null)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Drawer Body */}
              <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
                {/* Left: Source Document Image Preview */}
                <div className="lg:col-span-5 p-4 bg-slate-100/70 dark:bg-slate-950/60 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {language === 'ar' ? 'الوثيقة المصدر للمقارنة' : 'Image source pour vérification'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {reviewSourcePreviews.length > 1 && (
                        <div className="flex items-center gap-1">
                          {reviewSourcePreviews.map((_, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setReviewImagePageIndex(idx)}
                              className={`px-2 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                reviewImagePageIndex === idx
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              P{idx + 1}
                            </button>
                          ))}
                        </div>
                      )}
                      {activeImageUrl && (
                        <button
                          type="button"
                          onClick={() => setReviewImageZoom((z) => !z)}
                          className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
                          title={reviewImageZoom ? 'Ajuster' : 'Zoomer'}
                        >
                          {reviewImageZoom ? <ZoomOut className="w-3.5 h-3.5" /> : <ZoomIn className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {activeImageUrl ? (
                    <div className="flex-1 min-h-[240px] max-h-[60vh] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2">
                      <img
                        src={activeImageUrl}
                        alt="Document source"
                        className={reviewImageZoom ? 'max-w-none w-[165%] h-auto rounded' : 'w-full h-auto object-contain rounded'}
                      />
                    </div>
                  ) : (
                    <div className="flex-1 min-h-[180px] rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center p-4 text-xs text-slate-500 text-center">
                      {language === 'ar'
                        ? 'معاينة الصورة الأصلية غير متوفرة لهذه الرسالة.'
                        : "Aperçu de l'image source indisponible pour cet enregistrement."}
                    </div>
                  )}
                </div>

                {/* Right: Complete Field Editors + Patient Resolution */}
                <div className="lg:col-span-7 p-4 sm:p-5 space-y-4 overflow-y-auto max-h-[68vh]">
                  {blockingIssues.length > 0 && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-1">
                      <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          {language === 'ar'
                            ? 'نقاط تحتاج إلى التحقق قبل التأكيد :'
                            : 'Points à vérifier / corriger sur cette ligne :'}
                        </span>
                      </div>
                      <ul className="text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5 ps-4 list-disc">
                        {blockingIssues.map((issue, idx) => (
                          <li key={idx} className={issue.severity === 'error' ? 'font-bold text-rose-700 dark:text-rose-300' : ''}>
                            {issue.reason}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Patient Matching & Manual Picker for Patient-Linked Records */}
                  {requiresPatientLink && (
                    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-200">
                          <UserCheck className="w-4 h-4 text-blue-600" />
                          <span>
                            {language === 'ar' ? 'ربط ملف المريض في قاعدة البيانات' : 'Association au patient enregistré'}
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            activeRow._patientMatchStatus === 'matched'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                          }`}
                        >
                          {activeRow._patientMatchStatus === 'matched'
                            ? language === 'ar'
                              ? 'مريض مرتبط'
                              : 'Patient résolu'
                            : activeRow._patientMatchStatus === 'ambiguous'
                            ? language === 'ar'
                              ? 'تشابه أسماء — اختر يدوياً'
                              : 'Homonyme — sélection manuelle requise'
                            : language === 'ar'
                            ? 'مريض غير مرتبط'
                            : 'Patient non résolu'}
                        </span>
                      </div>

                      {activeRow._patientMatchReason && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] text-rose-700 dark:text-rose-300 font-medium flex-1">
                            {activeRow._patientMatchReason}
                          </p>
                          {activeRow._patientMatchStatus === 'unresolved' && String(activeRow.patientName || '').trim().length >= 2 && (
                            <button
                              type="button"
                              onClick={() => handleOpenQuickCreateMissingPatients(activeReviewMessage.id, activeRow)}
                              className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <UserPlus className="w-3.5 h-3.5" />
                              <span>{language === 'ar' ? 'إنشاء هذا المريض' : 'Créer ce patient'}</span>
                            </button>
                          )}
                        </div>
                      )}

                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={patientSearchQuery}
                          onChange={(e) => setPatientSearchQuery(e.target.value)}
                          placeholder={
                            language === 'ar'
                              ? 'ابحث بالاسم أو اللقب أو المرجع أو الهاتف...'
                              : 'Rechercher un patient existant (nom, référence, téléphone)...'
                          }
                          className="w-full ps-8 pe-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>

                      <div className="max-h-36 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        {patientCandidates.length === 0 ? (
                          <div className="p-2.5 text-[11px] text-slate-500 text-center flex flex-wrap items-center justify-center gap-2">
                            <span>
                              {language === 'ar'
                                ? 'لم يتم العثور على مريض مطابق في القاعدة.'
                                : 'Aucun patient correspondant dans la base locale.'}
                            </span>
                            {String(activeRow.patientName || '').trim().length >= 2 && (
                              <button
                                type="button"
                                onClick={() => handleOpenQuickCreateMissingPatients(activeReviewMessage.id, activeRow)}
                                className="px-2 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold border border-blue-200 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <UserPlus className="w-3 h-3" />
                                <span>{language === 'ar' ? 'إنشاء المريض' : 'Créer ce patient'}</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          patientCandidates.map((p) => {
                            const isBound = activeRow._matchedPatientId === p.id;
                            return (
                              <div
                                key={p.id}
                                className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                                  isBound ? 'bg-blue-50/70 dark:bg-blue-950/30' : ''
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                    {p.lastName.toUpperCase()} {p.firstName}{' '}
                                    {p.reference && (
                                      <span className="font-mono text-[10px] text-slate-500">({p.reference})</span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    {p.birthDate ? `Né(e): ${p.birthDate}` : ''} {p.phone ? `• ${p.phone}` : ''}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleAssignPatientInReview(activeReviewMessage.id, activeRow._rowId, p)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer ${
                                    isBound
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200'
                                  }`}
                                >
                                  {isBound
                                    ? language === 'ar'
                                      ? 'مرتبط'
                                      : 'Associé'
                                    : language === 'ar'
                                    ? 'اختيار'
                                    : 'Associer'}
                                </button>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* Full Non-Truncated Field Editors */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {categoryDef.fields.map((f) => {
                      const fieldIssue = issuesByField.get(f.key);
                      const isLong = longTextFieldKeys.has(f.key);
                      const isUncertainField = activeRow._uncertainFields?.includes(f.key);

                      return (
                        <div key={f.key} className={isLong ? 'sm:col-span-2 space-y-1' : 'space-y-1'}>
                          <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                            {language === 'ar' ? f.labelAr : f.labelFr}
                            {f.required && <span className="text-rose-500 ms-0.5">*</span>}
                          </label>

                          {f.type === 'select' && f.options ? (
                            <select
                              value={activeRow[f.key] ?? ''}
                              onChange={(e) =>
                                handleUpdateCell(activeReviewMessage.id, activeRow._rowId, f.key, e.target.value)
                              }
                              className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none focus:ring-2 ${
                                isUncertainField
                                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 focus:ring-amber-500/30'
                                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 focus:ring-blue-500/30'
                              }`}
                            >
                              <option value="">--</option>
                              {f.options.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          ) : isLong ? (
                            <textarea
                              rows={3}
                              value={activeRow[f.key] ?? ''}
                              onChange={(e) =>
                                handleUpdateCell(activeReviewMessage.id, activeRow._rowId, f.key, e.target.value)
                              }
                              className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none focus:ring-2 resize-y ${
                                isUncertainField
                                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 focus:ring-amber-500/30'
                                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 focus:ring-blue-500/30'
                              }`}
                            />
                          ) : (
                            <input
                              type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                              value={activeRow[f.key] ?? ''}
                              onChange={(e) =>
                                handleUpdateCell(activeReviewMessage.id, activeRow._rowId, f.key, e.target.value)
                              }
                              className={`w-full px-3 py-2 rounded-xl text-xs font-semibold border focus:outline-none focus:ring-2 ${
                                isUncertainField
                                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 focus:ring-amber-500/30'
                                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 focus:ring-blue-500/30'
                              }`}
                            />
                          )}

                          {fieldIssue && (
                            <p
                              className={`text-[10px] font-medium ${
                                fieldIssue.severity === 'error'
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {fieldIssue.reason}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Drawer Footer */}
              <div className="px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex flex-col gap-1">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(activeRow._selected)}
                      disabled={Boolean(activeRow._uncertainFields?.length) || blockingErrors.length > 0}
                      onChange={() => handleToggleSelectRow(activeReviewMessage.id, activeRow._rowId)}
                    />
                    <span>
                      {language === 'ar' ? 'تحديد هذا السطر للاستيراد' : 'Sélectionner pour importation'}
                    </span>
                  </label>
                  {reviewBlockError && (
                    <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{reviewBlockError}</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReviewModalState(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {language === 'ar' ? 'إغلاق' : 'Fermer'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleConfirmRowAfterReview(activeReviewMessage.id, activeRow._rowId)}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      {language === 'ar' ? 'تأكيد بعد المراجعة' : 'Confirmer après vérification'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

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
                          ? result.candidateCategories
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

                          {result.providerFailure?.failed && (
                            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs flex flex-wrap items-center justify-between gap-2">
                              <div className="space-y-0.5 flex-1 min-w-[220px]">
                                <div className="font-bold flex items-center gap-1.5">
                                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                  <span>
                                    {language === 'ar' ? 'تعذر التحليل بالذكاء الاصطناعي البعيد' : 'Analyse IA distante indisponible'}
                                  </span>
                                </div>
                                <p className="text-[11px]">{result.providerFailure.userMessage}</p>
                              </div>
                              {m.sourceFiles && m.sourceFiles.length > 0 && (
                                <button
                                  type="button"
                                  disabled={isLoading || isAnalyzingImage}
                                  onClick={() => handleRetryVisionAnalysis(m)}
                                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${retryingMessageId === m.id ? 'animate-spin' : ''}`} />
                                  <span>{language === 'ar' ? 'إعادة المحاولة بالذكاء الاصطناعي' : "Réessayer l'analyse IA"}</span>
                                </button>
                              )}
                            </div>
                          )}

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
                      const selectableValidRows = result.rows.filter(
                        (r) => !r._uncertainFields || r._uncertainFields.length === 0
                      );
                      const validSelectedCount = result.rows.filter(
                        (r) => r._selected && (!r._uncertainFields || r._uncertainFields.length === 0)
                      ).length;

                      const hasCountDiscrepancy = Boolean(
                        result.rowCountDiscrepancy || result.verificationSummary?.rowCountDiscrepancy
                      );
                      const isStrictlyVerifiedComplete =
                        result.extractionQualityStatus === 'verified_complete' &&
                        Boolean(result.verificationSummary?.verified) &&
                        !hasCountDiscrepancy &&
                        result.uncertainCount === 0;

                      const qualityStatus: ExtractionQualityStatus =
                        result.extractionQualityStatus ||
                        (hasCountDiscrepancy
                          ? 'row_count_mismatch'
                          : !result.verificationSummary?.secondPassExecuted
                          ? 'verification_unavailable'
                          : !result.verificationSummary?.verified
                          ? 'manual_review_required'
                          : result.uncertainCount > 0
                          ? 'verified_partial'
                          : 'verified_complete');

                      const qualityBannerConfig: Record<
                        ExtractionQualityStatus,
                        { labelFr: string; labelAr: string; descFr: string; descAr: string; className: string }
                      > = {
                        verified_complete: {
                          labelFr: 'Vérification complète',
                          labelAr: 'تحقق مكتمل',
                          descFr: 'Double passe IA + contrôle de cohérence validés sans écart de lignes ni incertitude.',
                          descAr: 'تم التحقق المزدوج ومطابقة عدد الصفوف دون أي تناقض أو حقول غير مؤكدة.',
                          className:
                            'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200',
                        },
                        verified_partial: {
                          labelFr: 'Vérification partielle',
                          labelAr: 'تحقق جزئي',
                          descFr: 'Extraction vérifiée avec cellules à relire ou désaccords IA/OCR signalés ci-dessous.',
                          descAr: 'تم التحقق مع وجود خلايا تحتاج لمراجعة أو تباين بين الذكاء الاصطناعي و OCR.',
                          className:
                            'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200',
                        },
                        row_count_mismatch: {
                          labelFr: 'Nombre de lignes incohérent',
                          labelAr: 'عدم تطابق عدد الصفوف',
                          descFr:
                            'Le nombre de lignes observées dans la source ne correspond pas au nombre de lignes extraites. Confirmation explicite requise.',
                          descAr:
                            'عدد الصفوف المرصودة في الوثيقة لا يطابق عدد الصفوف المستخرجة. يلزم تأكيد صريح قبل الاستيراد.',
                          className:
                            'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200',
                        },
                        verification_unavailable: {
                          labelFr: 'Vérification indépendante indisponible',
                          labelAr: 'التحقق المستقل غير متاح',
                          descFr:
                            'La seconde passe de vérification IA n’a pas pu être exécutée (mode OCR local ou réponse incomplète). Relisez attentivement chaque ligne.',
                          descAr:
                            'تعذر تنفيذ مرحلة التحقق الثانية بالذكاء الاصطناعي. يرجى مراجعة كل سطر يدوياً بعناية.',
                          className:
                            'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200',
                        },
                        manual_review_required: {
                          labelFr: 'Révision manuelle requise',
                          labelAr: 'مراجعة يدوية مطلوبة',
                          descFr:
                            'Des anomalies structurelles, colonnes ambiguës ou pages incomplètes nécessitent une vérification humaine avant import.',
                          descAr:
                            'توجد ملاحظات بنيوية أو أعمدة ملتبسة أو صفحات غير مكتملة تتطلب مراجعة يدوية قبل الاستيراد.',
                          className:
                            'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200',
                        },
                      };

                      const activeBanner = qualityBannerConfig[qualityStatus];
                      const observedRowsCount =
                        result.observedDataRowCount ?? result.verificationSummary?.observedDataRowCount;
                      const uploadedPagesCount = result.uploadedPages ?? 1;
                      const isDiscrepancyBlocked = hasCountDiscrepancy && !acknowledgedDiscrepancies[m.id];

                      const stageStates = result.stageStates || {
                        structureDetected: result.tableFound !== false,
                        dataExtracted: result.rows.length > 0,
                        independentVerificationCompleted: Boolean(result.verificationSummary?.secondPassExecuted),
                        manualReviewRequired: qualityStatus !== 'verified_complete',
                      };

                      const unconfirmedConfirmableCount = result.rows.filter(
                        (r) => !r._isDuplicate && (!r._manuallyConfirmed || (r._uncertainFields && r._uncertainFields.length > 0))
                      ).length;

                      return (
                        <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                          {/* 4-Stage Pipeline State Strip */}
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px]">
                            <div className={`px-2.5 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 ${
                              stageStates.structureDetected
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500'
                            }`}>
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{language === 'ar' ? 'كشف البنية' : 'Structure détectée'}</span>
                            </div>
                            <div className={`px-2.5 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 ${
                              stageStates.dataExtracted
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500'
                            }`}>
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>{language === 'ar' ? 'استخراج البيانات' : 'Données extraites'}</span>
                            </div>
                            <div className={`px-2.5 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 ${
                              stageStates.independentVerificationCompleted
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                            }`}>
                              {stageStates.independentVerificationCompleted ? (
                                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>
                                {stageStates.independentVerificationCompleted
                                  ? language === 'ar'
                                    ? 'تحقق مستقل مكتمل'
                                    : 'Vérification indépendante OK'
                                  : language === 'ar'
                                  ? 'التحقق غير مكتمل'
                                  : 'Vérification IA absente'}
                              </span>
                            </div>
                            <div className={`px-2.5 py-1.5 rounded-lg border font-bold flex items-center gap-1.5 ${
                              stageStates.manualReviewRequired
                                ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                                : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                            }`}>
                              {stageStates.manualReviewRequired ? (
                                <Edit3 className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>
                                {stageStates.manualReviewRequired
                                  ? language === 'ar'
                                    ? 'مراجعة يدوية مطلوبة'
                                    : 'Révision manuelle requise'
                                  : language === 'ar'
                                  ? 'جاهز للاستيراد'
                                  : 'Prêt pour importation'}
                              </span>
                            </div>
                          </div>

                          {/* Explicit Remote Vision Failure Diagnostic + Retry AI Button */}
                          {(result.providerFailure?.failed || result.extractionSource === 'local_ocr') && (
                            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs flex flex-wrap items-center justify-between gap-2.5">
                              <div className="space-y-0.5 flex-1 min-w-[240px]">
                                <div className="font-black flex items-center gap-1.5">
                                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                                  <span>
                                    {language === 'ar'
                                      ? 'الاستخراج المحلي فقط — فشل التحليل عبر الذكاء الاصطناعي'
                                      : "Échec de l'analyse IA vision (brouillon OCR local uniquement)"}
                                    {result.providerFailure?.httpStatus ? ` · HTTP ${result.providerFailure.httpStatus}` : ''}
                                  </span>
                                </div>
                                <p className="text-[11px] leading-snug">
                                  {result.providerFailure?.userMessage ||
                                    "Le service IA vision distant n'a pas répondu. Vous pouvez relancer l'analyse IA ou réviser et confirmer les lignes manuellement ci-dessous."}
                                </p>
                              </div>
                              {m.sourceFiles && m.sourceFiles.length > 0 && (
                                <button
                                  type="button"
                                  disabled={isLoading || isAnalyzingImage}
                                  onClick={() => handleRetryVisionAnalysis(m)}
                                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
                                >
                                  <RefreshCw className={`w-3.5 h-3.5 ${retryingMessageId === m.id ? 'animate-spin' : ''}`} />
                                  <span>{language === 'ar' ? 'إعادة المحاولة بالذكاء الاصطناعي' : "Réessayer l'analyse IA"}</span>
                                </button>
                              )}
                            </div>
                          )}

                          {/* 5-state Extraction Quality Banner */}
                          <div className={`p-3 rounded-xl border text-xs flex items-start gap-2.5 ${activeBanner.className}`}>
                            {isStrictlyVerifiedComplete ? (
                              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            ) : qualityStatus === 'row_count_mismatch' || qualityStatus === 'manual_review_required' ? (
                              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                            ) : (
                              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                            )}
                            <div className="space-y-0.5 flex-1">
                              <div className="font-black flex flex-wrap items-center gap-2">
                                <span>{language === 'ar' ? activeBanner.labelAr : activeBanner.labelFr}</span>
                                <span className="text-[10px] font-semibold opacity-80">
                                  ({result.extractionSource === 'local_ocr' ? 'OCR Local' : 'Gemini Vision + Stage C'})
                                </span>
                              </div>
                              <p className="text-[11px] leading-snug opacity-90">
                                {language === 'ar' ? activeBanner.descAr : activeBanner.descFr}
                              </p>
                            </div>
                          </div>

                          {/* Summary Badges & Reconciliation Counters */}
                          <div className="flex flex-wrap items-center gap-2">
                            {isStrictlyVerifiedComplete ? (
                              <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold border border-emerald-200/70 flex items-center gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                <span>{t('ai.verifiedStagesBadge', 'Vérification complète (Stages A, B & C)')}</span>
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold border border-slate-200 dark:border-slate-700 flex items-center gap-1">
                                <Info className="w-3.5 h-3.5 text-slate-500" />
                                <span>{language === 'ar' ? activeBanner.labelAr : activeBanner.labelFr}</span>
                              </span>
                            )}
                            <span className="px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-200/60">
                              {language === 'ar'
                                ? CATEGORY_DEFINITIONS[result.category]?.labelAr
                                : CATEGORY_DEFINITIONS[result.category]?.labelFr}
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 text-xs font-bold border border-slate-200 dark:border-slate-700">
                              {uploadedPagesCount}{' '}
                              {language === 'ar'
                                ? 'صفحة'
                                : uploadedPagesCount === 1
                                ? 'page chargée'
                                : 'pages chargées'}
                            </span>
                            <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-xs font-bold border border-blue-200/60">
                              {typeof observedRowsCount === 'number'
                                ? `${observedRowsCount} obs. / ${result.totalDetected} ext.`
                                : `${result.totalDetected} ${t('ai.detectedRowsCount', result.totalDetected === 1 ? 'ligne détectée' : 'lignes détectées')}`}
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

                          {/* Detected Headers & Per-Page Breakdown */}
                          {((result.detectedHeaders && result.detectedHeaders.length > 0) ||
                            (result.pageRowCounts && result.pageRowCounts.length > 0)) && (
                            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                              {result.detectedHeaders && result.detectedHeaders.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-slate-700 dark:text-slate-200">
                                    {language === 'ar' ? 'الأعمدة المكتشفة :' : 'Colonnes détectées :'}
                                  </span>
                                  {result.detectedHeaders.map((hdr, hIdx) => (
                                    <span
                                      key={hIdx}
                                      className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-medium"
                                    >
                                      {hdr}
                                    </span>
                                  ))}
                                </div>
                              )}
                              {result.pageRowCounts && result.pageRowCounts.length > 0 && (
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-slate-700 dark:text-slate-200">
                                    {language === 'ar' ? 'التفصيل حسب الصفحة :' : 'Lignes par page :'}
                                  </span>
                                  {result.pageRowCounts.map((prc) => {
                                    const extractedOnPage = result.rows.filter((r) => r._sourcePage === prc.page).length;
                                    const mismatch = extractedOnPage !== prc.dataRows;
                                    return (
                                      <span
                                        key={prc.page}
                                        className={`px-1.5 py-0.5 rounded font-mono ${
                                          mismatch
                                            ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 font-bold'
                                            : 'bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                                        }`}
                                      >
                                        P{prc.page}: {prc.dataRows} obs. / {extractedOnPage} ext.
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          {/* Ambiguous Columns & Incomplete Processing Warnings */}
                          {result.ambiguousColumns && result.ambiguousColumns.length > 0 && (
                            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-0.5">
                              <div className="font-bold">
                                {language === 'ar' ? 'أعمدة غير واضحة أو متعارضة :' : 'Colonnes ambiguës détectées :'}
                              </div>
                              {result.ambiguousColumns.map((ac, idx) => (
                                <div key={idx} className="text-[11px]">
                                  • « {ac.header} » → {ac.candidateFields.join(' / ')}{ac.reason ? ` (${ac.reason})` : ''}
                                </div>
                              ))}
                            </div>
                          )}

                          {result.processingIncomplete && (
                            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs">
                              <span className="font-bold">
                                {language === 'ar' ? 'معالجة غير مكتملة :' : 'Traitement incomplet :'}
                              </span>{' '}
                              {language === 'ar'
                                ? `الصفحات غير المعالجة : ${(result.unprocessedPages || []).join(', ')}`
                                : `Pages non traitées intégralement : ${(result.unprocessedPages || []).map((p) => `Page ${p}`).join(', ')}`}
                            </div>
                          )}

                          {/* OCR Cross-Check Summary */}
                          {result.ocrCrossCheck && (
                            <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 text-xs space-y-1">
                              <div className="font-bold flex flex-wrap items-center gap-2">
                                <span>{language === 'ar' ? 'التحقق المتقاطع OCR المحلي :' : 'Contrôle croisé OCR local :'}</span>
                                {result.ocrCrossCheck.executed ? (
                                  <span className="font-normal">
                                    {result.ocrCrossCheck.ocrRowCount} ligne(s) OCR •{' '}
                                    {result.ocrCrossCheck.disagreementsCount} désaccord(s)
                                  </span>
                                ) : (
                                  <span className="font-normal text-slate-500">
                                    {result.ocrCrossCheck.unavailableReason || 'Indisponible dans cet environnement'}
                                  </span>
                                )}
                              </div>
                              {result.ocrCrossCheck.disagreements && result.ocrCrossCheck.disagreements.length > 0 && (
                                <ul className="text-[11px] text-amber-800 dark:text-amber-300 space-y-0.5 ps-3 list-disc">
                                  {result.ocrCrossCheck.disagreements.slice(0, 6).map((d, dIdx) => (
                                    <li key={dIdx}>{d}</li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          )}

                          {/* Verification discrepancies & Stage C corrections */}
                          {result.verificationSummary &&
                            result.verificationSummary.discrepanciesFound &&
                            result.verificationSummary.discrepanciesFound.length > 0 && (
                              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs">
                                <span className="font-bold">
                                  {language === 'ar' ? 'ملاحظات التحقق :' : 'Anomalies signalées :'}
                                </span>{' '}
                                {result.verificationSummary.discrepanciesFound.join(' • ')}
                              </div>
                            )}

                          {result.verificationSummary &&
                            result.verificationSummary.correctionsApplied &&
                            result.verificationSummary.correctionsApplied.length > 0 && (
                              <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200 text-xs">
                                <span className="font-bold">{t('ai.qualityControlPass2', 'Contrôle qualité (Passe 2) :')} </span>
                                {result.verificationSummary.correctionsApplied.join(' • ')}
                              </div>
                            )}

                          {/* Discrepancy warning banner */}
                          {result.uncertainCount > 0 && (() => {
                            const unresolvedRows = result.rows.filter(
                              (r) => !r._isDuplicate && r._patientMatchStatus === 'unresolved' && String(r.patientName || '').trim().length >= 2
                            );
                            const firstReviewRow = result.rows.find((r) => !r._isDuplicate && (r._uncertainFields?.length || 0) > 0) || result.rows[0];

                            return (
                              <div className="space-y-2">
                                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                                    <span>
                                      {result.uncertainCount} {t('ai.uncertainRowsWarning', 'enregistrement(s) contiennent des champs incertains, manquants, invalides ou un patient non résolu. Corrigez-les pour pouvoir les sélectionner.')}
                                    </span>
                                  </div>
                                  {firstReviewRow && (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenRowReview(m.id, firstReviewRow)}
                                      className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                      <span>{language === 'ar' ? 'مراجعة السطر الأول' : 'Réviser la 1ère ligne'}</span>
                                    </button>
                                  )}
                                </div>

                                {unresolvedRows.length > 0 && (
                                  <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200 text-xs flex flex-wrap items-center justify-between gap-2.5">
                                    <div className="space-y-0.5 flex-1 min-w-[240px]">
                                      <div className="font-bold flex items-center gap-1.5">
                                        <UserPlus className="w-4 h-4 text-blue-600 shrink-0" />
                                        <span>
                                          {language === 'ar'
                                            ? `${unresolvedRows.length} سطر(اً) لمرضى غير مسجلين بعد في قاعدة البيانات`
                                            : `${unresolvedRows.length} ligne(s) bloquée(s) : patient(s) absent(s) de votre base locale`}
                                        </span>
                                      </div>
                                      <p className="text-[11px] opacity-90">
                                        {language === 'ar'
                                          ? 'أنشئ ملفات هؤلاء المرضى مباشرة من هنا أو اربطهم يدوياً عبر زر "مراجعة" لتفعيل التحديد والاستيراد.'
                                          : 'Créez ces fiches patients en un clic pour lier automatiquement les lignes et débloquer la validation.'}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenQuickCreateMissingPatients(m.id)}
                                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
                                    >
                                      <UserPlus className="w-3.5 h-3.5" />
                                      <span>
                                        {language === 'ar'
                                          ? `إنشاء المرضى المفقودين (${unresolvedRows.length})`
                                          : `Créer les patients manquants (${unresolvedRows.length})`}
                                      </span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* Editable Table */}
                          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xs max-h-[55vh] overflow-y-auto">
                            <table className="w-full text-start text-xs border-collapse">
                              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 sticky top-0 z-10 font-bold border-b border-slate-200 dark:border-slate-800">
                                <tr>
                                  <th className="p-2 w-8 text-center" title={language === 'ar' ? 'تحديد للاستيراد' : 'Sélectionner pour importation'}>
                                    <input
                                      type="checkbox"
                                      aria-label={language === 'ar' ? 'تحديد للاستيراد' : 'Sélectionner pour importation'}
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
                                            return {
                                              ...msgItem,
                                              resultData: {
                                                ...msgItem.resultData,
                                                rows: msgItem.resultData.rows.map((r) => ({
                                                  ...r,
                                                  _selected:
                                                    r._uncertainFields && r._uncertainFields.length > 0 ? false : check,
                                                })),
                                              },
                                            };
                                          })
                                        );
                                      }}
                                    />
                                  </th>
                                  <th className="p-2 whitespace-nowrap text-start">{t('ai.provenanceCol', 'Page / Ligne')}</th>
                                  <th className="p-2 whitespace-nowrap text-start">{t('common.status', 'Statut')}</th>
                                  <th className="p-2 whitespace-nowrap text-center">{t('common.actions', 'Actions')}</th>
                                  {CATEGORY_DEFINITIONS[result.category].fields.map((f) => (
                                    <th key={f.key} className="p-2.5 whitespace-nowrap text-start">
                                      {language === 'ar' ? f.labelAr : f.labelFr}
                                      {f.required && <span className="text-rose-500 ms-0.5">*</span>}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-normal">
                                {result.rows.map((row) => {
                                  const hasUncertain = row._uncertainFields && row._uncertainFields.length > 0;
                                  const provenanceLabel =
                                    typeof row._sourcePage === 'number' && typeof row._sourceRowNumber === 'number'
                                      ? `P${row._sourcePage} · L${row._sourceRowNumber}`
                                      : typeof row._sourceRowNumber === 'number'
                                      ? `L${row._sourceRowNumber}`
                                      : 'Manuel';

                                  const statusBadgeConfig = (() => {
                                    const st: ManualReviewStatus =
                                      row._manualReviewStatus ||
                                      (hasUncertain
                                        ? 'needs_correction'
                                        : row._manuallyConfirmed
                                        ? 'manually_reviewed'
                                        : result.extractionSource === 'local_ocr'
                                        ? 'ocr_only'
                                        : 'ai_verified');
                                    switch (st) {
                                      case 'ai_verified':
                                        return {
                                          label: language === 'ar' ? 'موثق AI' : "Vérifié par l'IA",
                                          cls: 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300',
                                        };
                                      case 'manually_reviewed':
                                        return {
                                          label: language === 'ar' ? 'مراجع يدوياً' : 'Vérifié manuellement',
                                          cls: 'bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300',
                                        };
                                      case 'ocr_only':
                                        return {
                                          label: language === 'ar' ? 'OCR فقط' : 'OCR uniquement',
                                          cls: 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300',
                                        };
                                      case 'invalid_for_import':
                                        return {
                                          label: language === 'ar' ? 'غير صالح للاستيراد' : 'Invalide pour import',
                                          cls: 'bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300',
                                        };
                                      default:
                                        return {
                                          label: language === 'ar' ? 'يحتاج تصحيحاً' : 'À corriger',
                                          cls: 'bg-orange-100 dark:bg-orange-950/80 text-orange-800 dark:text-orange-300',
                                        };
                                    }
                                  })();

                                  return (
                                    <tr
                                      key={row._rowId}
                                      className={`hover:bg-blue-50/40 dark:hover:bg-slate-800/40 transition-colors ${
                                        row._isDuplicate
                                          ? 'bg-rose-50/30 dark:bg-rose-950/20'
                                          : !row._selected
                                          ? 'opacity-75 bg-slate-50 dark:bg-slate-950/30'
                                          : ''
                                      }`}
                                    >
                                      <td className="p-2 text-center">
                                        <input
                                          type="checkbox"
                                          aria-label={language === 'ar' ? 'تحديد للاستيراد' : 'Sélectionner pour importation'}
                                          checked={row._selected}
                                          disabled={hasUncertain}
                                          title={
                                            hasUncertain
                                              ? t('ai.completeRequiredToSelect', 'Complétez les champs obligatoires/invalides ou révisez cette ligne avant de la sélectionner')
                                              : language === 'ar'
                                              ? 'تحديد للاستيراد'
                                              : 'Sélectionner pour importation'
                                          }
                                          onChange={() => handleToggleSelectRow(m.id, row._rowId)}
                                        />
                                      </td>
                                      <td className="p-1.5 whitespace-nowrap font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                        {provenanceLabel}
                                      </td>
                                      <td className="p-1.5 whitespace-nowrap">
                                        {row._isDuplicate ? (
                                          <div className="flex flex-col gap-0.5">
                                            <span
                                              title={row._duplicateReason || t('ai.duplicateDetected', 'Doublon détecté')}
                                              className="px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 text-[10px] font-bold inline-block w-fit"
                                            >
                                              {t('ai.statusDuplicate', 'Doublon')}
                                            </span>
                                            {row._duplicateReason && (
                                              <span className="text-[10px] text-rose-600 dark:text-rose-400 max-w-[170px] truncate" title={row._duplicateReason}>
                                                {row._duplicateReason}
                                              </span>
                                            )}
                                          </div>
                                        ) : (
                                          <div className="flex flex-col gap-0.5">
                                            <button
                                              type="button"
                                              onClick={() => handleOpenRowReview(m.id, row)}
                                              title={
                                                row._patientMatchReason ||
                                                (hasUncertain ? `${statusBadgeConfig.label} : ${row._uncertainFields.join(', ')}` : statusBadgeConfig.label)
                                              }
                                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold inline-block w-fit cursor-pointer hover:opacity-85 transition-opacity ${statusBadgeConfig.cls}`}
                                            >
                                              {statusBadgeConfig.label}
                                            </button>
                                            {row._patientMatchStatus && row._patientMatchStatus !== 'matched' && (
                                              <span className="text-[10px] text-rose-600 dark:text-rose-400 font-medium">
                                                {row._patientMatchStatus === 'ambiguous'
                                                  ? language === 'ar'
                                                    ? 'تشابه أسماء'
                                                    : 'Homonyme à choisir'
                                                  : language === 'ar'
                                                  ? 'مريض غير مسجل'
                                                  : 'Patient non enregistré'}
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                      <td className="p-1.5 text-center whitespace-nowrap">
                                        <div className="inline-flex items-center gap-1">
                                          <button
                                            type="button"
                                            onClick={() => handleOpenRowReview(m.id, row)}
                                            title={language === 'ar' ? 'مراجعة وتصحيح السطر' : 'Réviser et confirmer cette ligne'}
                                            className={`px-2 py-1 rounded-md text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                              hasUncertain || row._manualReviewStatus === 'ocr_only'
                                                ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs'
                                                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                                            }`}
                                          >
                                            <Edit3 className="w-3 h-3" />
                                            <span>{language === 'ar' ? 'مراجعة' : 'Réviser'}</span>
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleDeleteRow(m.id, row._rowId)}
                                            title={t('ai.deleteRow', 'Supprimer')}
                                            className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </td>
                                      {CATEGORY_DEFINITIONS[result.category].fields.map((f) => {
                                        const isUncertain = row._uncertainFields?.includes(f.key);
                                        const isOcrConflict = row._ocrUncertainFields?.includes(f.key);
                                        const isAiUncertain = row._aiUncertainFields?.includes(f.key);
                                        const cellTooltip = isUncertain
                                          ? f.key === 'patientName' && row._patientMatchReason
                                            ? row._patientMatchReason
                                            : isOcrConflict
                                            ? 'Désaccord détecté entre IA et OCR local — vérifiez la valeur sur le document source.'
                                            : isAiUncertain
                                            ? 'Cellule signalée comme incertaine ou partiellement lisible par l’IA.'
                                            : 'Champ obligatoire manquant ou format invalide.'
                                          : String(row[f.key] ?? '') || undefined;

                                        const colWidthClass =
                                          f.type === 'date'
                                            ? 'min-w-[128px]'
                                            : f.type === 'number'
                                            ? 'min-w-[95px]'
                                            : f.type === 'select'
                                            ? 'min-w-[115px]'
                                            : ['patientReference', 'reference', 'time'].includes(f.key)
                                            ? 'min-w-[100px]'
                                            : ['clinicalExamination', 'observations', 'plannedTreatment', 'recommendations', 'content', 'instructions', 'description'].includes(f.key)
                                            ? 'min-w-[195px]'
                                            : 'min-w-[150px]';

                                        return (
                                          <td key={f.key} className={`p-1.5 whitespace-nowrap ${colWidthClass}`}>
                                            {f.type === 'select' && f.options ? (
                                              <select
                                                value={row[f.key] ?? ''}
                                                title={cellTooltip}
                                                onChange={(e) =>
                                                  handleUpdateCell(m.id, row._rowId, f.key, e.target.value)
                                                }
                                                className={`w-full px-2 py-1 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 transition-all ${
                                                  isUncertain
                                                    ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 focus:ring-amber-500'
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
                                                type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                                                value={row[f.key] ?? ''}
                                                title={cellTooltip}
                                                onChange={(e) =>
                                                  handleUpdateCell(m.id, row._rowId, f.key, e.target.value)
                                                }
                                                className={`w-full px-2 py-1 rounded-md text-xs font-semibold focus:outline-none focus:ring-1 transition-all ${
                                                  isOcrConflict
                                                    ? 'bg-orange-50 dark:bg-orange-950/40 border border-orange-400 dark:border-orange-700 text-orange-900 dark:text-orange-200 focus:ring-orange-500'
                                                    : isUncertain
                                                    ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200 focus:ring-amber-500'
                                                    : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:ring-blue-500'
                                                }`}
                                              />
                                            )}
                                          </td>
                                        );
                                      })}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          {/* Explicit Acknowledgement Required on Row-Count Discrepancy */}
                          {hasCountDiscrepancy && (
                            <label className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200 text-xs flex items-start gap-2.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={Boolean(acknowledgedDiscrepancies[m.id])}
                                onChange={(e) =>
                                  setAcknowledgedDiscrepancies((prev) => ({
                                    ...prev,
                                    [m.id]: e.target.checked,
                                  }))
                                }
                                className="mt-0.5 shrink-0"
                              />
                              <span className="font-semibold leading-snug">
                                {language === 'ar'
                                  ? 'أؤكد أنني راجعت فرق عدد الصفوف بين الوثيقة الأصلية والجدول المستخرج وأوافق على الاستيراد.'
                                  : "Je confirme avoir vérifié l'écart entre les lignes observées sur le document et les lignes extraites, et je valide l'importation."}
                              </span>
                            </label>
                          )}

                          {/* Bulk confirmation feedback */}
                          {bulkConfirmNotice[m.id] && (
                            <div
                              className={`p-2.5 rounded-xl border text-xs font-medium ${
                                bulkConfirmNotice[m.id].type === 'warning'
                                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                                  : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200'
                              }`}
                            >
                              {bulkConfirmNotice[m.id].text}
                            </div>
                          )}

                          {/* Actions below table */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleAddRow(m.id, result.category)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>{t('ai.addMissingRow', 'Ajouter une ligne')}</span>
                              </button>

                              {unconfirmedConfirmableCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleBulkConfirmValidRows(m.id)}
                                  className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 border border-blue-200 dark:border-blue-800 text-xs font-bold text-blue-700 dark:text-blue-300 flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>
                                    {language === 'ar'
                                      ? 'تأكيد الأسطر الصالحة'
                                      : 'Confirmer les lignes valides'}
                                  </span>
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={validSelectedCount === 0 || isDiscrepancyBlocked}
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
                      {onNavigateModule && (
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
