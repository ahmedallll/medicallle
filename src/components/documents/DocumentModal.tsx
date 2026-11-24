import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  FileText,
  Printer,
  Eye,
  Calendar,
  AlertCircle,
  CheckCircle,
  BookOpen,
  Sparkles,
  Layers,
} from 'lucide-react';
import { StorageRepository } from '../../services/storage';
import { MedicalDocument, MedicalDocumentType } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { formatDate, calculateAge, getDocumentTypeLabel } from '../../utils/formatters';
import { MedicalDocumentSheet } from './MedicalDocumentSheet';
import { LabRequestSelector } from './LabRequestSelector';
import { ReferralLetterForm } from './ReferralLetterForm';
import { ClinicalTemplateModal } from '../consultations/ClinicalTemplateModal';
import {
  PRINT_PORTAL_ATTR,
  cleanupDynamicPrintStyle,
  getMedicalDocumentPaperSize,
  getPaperFormatSpec,
  printWithPaperSize,
} from '../../utils/printLayout';

interface DocumentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPatientId?: string;
  documentToEdit?: MedicalDocument | null;
  onSaved: (doc: MedicalDocument) => void;
}

export const DocumentModal: React.FC<DocumentModalProps> = ({
  isOpen,
  onClose,
  initialPatientId,
  documentToEdit,
  onSaved,
}) => {
  const { t, language, dir } = useTranslation();
  const { hasPermission } = useAuth();
  const canSave = hasPermission(documentToEdit ? 'medical_documents.update' : 'medical_documents.create');
  const canPrint = hasPermission('medical_documents.print');
  const canUseTemplates = hasPermission('clinical_templates.view');
  const [currentSettings, setCurrentSettings] = useState(() => StorageRepository.getSettings());
  const settings = currentSettings;
  const docPaperSize = getMedicalDocumentPaperSize(currentSettings);
  const paperSpec = getPaperFormatSpec(docPaperSize);
  const db = StorageRepository.getDatabase();
  const patients = db.patients.filter((p) => !p.archived);

  useEffect(() => {
    const syncSettings = () => {
      setCurrentSettings(StorageRepository.getSettings());
    };
    window.addEventListener('mediflow_settings_changed', syncSettings);
    window.addEventListener('mediflow_data_imported', syncSettings);
    window.addEventListener('mediflow_cabinet_logo_changed', syncSettings);
    return () => {
      window.removeEventListener('mediflow_settings_changed', syncSettings);
      window.removeEventListener('mediflow_data_imported', syncSettings);
      window.removeEventListener('mediflow_cabinet_logo_changed', syncSettings);
    };
  }, []);

  useEffect(() => {
    if (isOpen) {
      setCurrentSettings(StorageRepository.getSettings());
    } else {
      cleanupDynamicPrintStyle();
    }
    return () => {
      cleanupDynamicPrintStyle();
    };
  }, [isOpen]);

  const [patientId, setPatientId] = useState(initialPatientId || '');
  const [type, setType] = useState<MedicalDocumentType>('CERTIFICATE_GOOD_HEALTH');
  const [title, setTitle] = useState(() => getDocumentTypeLabel('CERTIFICATE_GOOD_HEALTH', language));
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [content, setContent] = useState('');
  const [daysOfRest, setDaysOfRest] = useState<number>(3);
  const [selectedLabTestIds, setSelectedLabTestIds] = useState<string[]>([]);
  const [referralData, setReferralData] = useState<any>(null);
  const [isReportTemplateModalOpen, setIsReportTemplateModalOpen] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedPatient = patients.find((p) => p.id === patientId);

  // Template generator based on type and active language
  const generateTemplateContent = (docType: MedicalDocumentType, pName: string, pAge: number, days: number) => {
    const isAr = language === 'ar';
    const docName = settings.doctorName || t('consultations.doctorFallback', 'Dr. Praticien');
    const timeStr = new Date().toLocaleTimeString(isAr ? 'ar-DZ' : 'fr-FR', { hour: '2-digit', minute: '2-digit' });

    if (isAr) {
      switch (docType) {
        case 'CERTIFICATE_GOOD_HEALTH':
          return `أنا الموقع أدناه، د. ${docName}، أشهد أنني فحصت اليوم المريض(ة) ${pName}، البالغ(ة) من العمر ${pAge} سنة.\n\nيتبين من هذا الفحص السريري الدقيق أن المعني(ة) لا يبدي أي علامة سريرية ظاهرة لمرض معدٍ أو متطور في تاريخ اليوم.\n\nسُلِّمت هذه الشهادة بطلب من المعني(ة) للإدلاء بها عند الحاجة.`;

        case 'CERTIFICATE_FITNESS':
          return `أنا الموقع أدناه، د. ${docName}، أشهد أنني فحصت اليوم المريض(ة) ${pName}، البالغ(ة) من العمر ${pAge} سنة.\n\nلا يُظهر الفحص السريري لهذا اليوم (القلب والأوعية الدموية، الرئتين والمفاصل) أي موانع طبية ظاهرة لممارسة الأنشطة البدنية والرياضية.\n\nسُلِّمت هذه الشهادة للمعني(ة) للعمل بها قانونياً.`;

        case 'WORK_STOPPAGE':
          return `أنا الموقع أدناه، د. ${docName}، أشهد أنني فحصت اليوم المريض(ة) ${pName}، البالغ(ة) من العمر ${pAge} سنة.\n\nتستدعي حالته(ا) الصحية راحة طبية تامة وتوقفاً عن العمل لمدة ${days} يوم/أيام، ابتداءً من تاريخ اليوم، ما لم تطرأ مضاعفات لاحقة.\n\nسُلِّمت هذه الشهادة الطبية لتقديمها إلى الجهات المعنية.`;

        case 'PRESENCE_CERTIFICATE':
          return `أنا الموقع أدناه، د. ${docName}، أشهد أن المريض(ة) ${pName} حضر(ت) اليوم إلى العيادة الطبية لإجراء فحص واستشارة على الساعة ${timeStr}.\n\nسُلِّمت شهادة الحضور هذه لتبرير التغيب لدى جهة العمل أو المؤسسة التعليمية.`;

        case 'REFERRAL_LETTER':
          return `زميلي العزيز،\n\nأوجه إليكم المريض(ة) ${pName}، البالغ(ة) من العمر ${pAge} سنة، لإجراء استشارة متخصصة والتكفل العلاجي المناسب.\n\nسبب الاستشارة / الأعراض الملاحظة:\n- \n\nالسوابق المرضية:\n- \n\nالفحوصات المنجزة:\n- \n\nمع خالص الشكر لتعاونكم الزميلي.\nد. ${docName}`;

        case 'LAB_REQUEST':
          return `يرجى إجراء الفحوصات البيولوجية التالية للمريض(ة) ${pName} (${pAge} سنة):\n\n- تعداد الدم الكامل (NFS)\n- نسبة السكر في الدم صائماً\n- وظائف الكلى: اليوريا، الكرياتينين\n- دهون الدم: الكوليسترول الكلي، HDL، LDL، الدهون الثلاثية\n- وظائف الكبد: ASAT، ALAT\n- البروتين التفاعلي (CRP)\n- سرعة التثقل (VS)\n\nيُشترط الصيام.`;

        case 'IMAGING_REQUEST':
          return `يرجى إجراء الفحص التصويري التالي للمريض(ة) ${pName} (${pAge} سنة):\n\nالداعي السريري:\n\nالفحص المطلوب:\n- تصوير إشعاعي / فحص بالصدى\n- إرفاق الصور مع تقرير طبي مفصل.`;

        case 'CUSTOM':
        default:
          return `أنا الموقع أدناه، د. ${docName}، أشهد أنني فحصت اليوم المريض(ة) ${pName}، البالغ(ة) من العمر ${pAge} سنة.\n\nالملاحظات الطبية:\n\n`;
      }
    }

    switch (docType) {
      case 'CERTIFICATE_GOOD_HEALTH':
        return `Je soussigné, Dr. ${docName}, certifie avoir examiné ce jour le (la) nommé(e) ${pName}, âgé(e) de ${pAge} ans.\n\nIl ressort de cet examen clinique attentif que le (la) patient(e) ne présente aucun signe clinique apparent de maladie contagieuse ou évolutive ce jour.\n\nCertificat délivré à la demande de l'intéressé(e) pour servir et valoir ce que de droit.`;

      case 'CERTIFICATE_FITNESS':
        return `Je soussigné, Dr. ${docName}, certifie avoir examiné ce jour le (la) nommé(e) ${pName}, âgé(e) de ${pAge} ans.\n\nL'examen clinique de ce jour (cardio-vasculaire, pleuro-pulmonaire et ostéo-articulaire) ne révèle aucune contre-indication médicale apparente à la pratique des activités physiques et sportives en milieu scolaire ou associatif.\n\nCertificat délivré en main propre pour faire valoir ce que de droit.`;

      case 'WORK_STOPPAGE':
        return `Je soussigné, Dr. ${docName}, certifie avoir examiné ce jour le (la) nommé(e) ${pName}, âgé(e) de ${pAge} ans.\n\nSon état de santé nécessite un repos médical strict et un arrêt de travail d'une durée de ${days} (${days === 1 ? 'un' : days === 2 ? 'deux' : days === 3 ? 'trois' : days === 5 ? 'cinq' : days === 7 ? 'sept' : days === 10 ? 'dix' : days === 15 ? 'quinze' : days}) jour(s), à compter de ce jour, sauf complication ultérieure.\n\nCertificat médical délivré pour être produit auprès de qui de droit.`;

      case 'PRESENCE_CERTIFICATE':
        return `Je soussigné, Dr. ${docName}, certifie que le (la) nommé(e) ${pName} a été reçu(e) ce jour en consultation médicale au cabinet de ${timeStr}.\n\nCertificat de présence délivré pour justifier son absence auprès de son employeur ou de son établissement d'enseignement.`;

      case 'REFERRAL_LETTER':
        return `Cher(e) Confrère,\n\nJe vous adresse en consultation le (la) nommé(e) ${pName}, âgé(e) de ${pAge} ans, pour avis spécialisé et prise en charge adaptée.\n\nMotif de consultation / Symptômes observés :\n- \n\nAntécédents notables :\n- \n\nExamens déjà réalisés :\n- \n\nEn vous remerciant vivement pour votre collaboration confraternelle.\nBien cordialement,\nDr. ${docName}`;

      case 'LAB_REQUEST':
        return `Prière d'effectuer pour le (la) patient(e) ${pName} (${pAge} ans) le bilan biologique suivant :\n\n- Numération Formule Sanguine (NFS) complète\n- Glycémie à jeun\n- Bilan rénal : Urée, Créatininémie\n- Bilan lipidique : Cholestérol total, HDL, LDL, Triglycérides\n- Bilan hépatique : ASAT, ALAT\n- CRP (Protéine C-Réactive)\n- Vitesse de sédimentation (VS)\n\nÀ jeun impératif.`;

      case 'IMAGING_REQUEST':
        return `Prière de pratiquer pour le (la) patient(e) ${pName} (${pAge} ans) l'examen d'imagerie suivant :\n\nIndication clinique : \n\nExamen demandé :\n- Radiographie / Échographie abdomino-pelvienne\n- Cliché avec compte-rendu médical détaillé.`;

      case 'CUSTOM':
      default:
        return `Je soussigné, Dr. ${docName}, certifie avoir examiné ce jour le (la) nommé(e) ${pName}, âgé(e) de ${pAge} ans.\n\nObservations médicales :\n\n`;
    }
  };

  useEffect(() => {
    if (documentToEdit) {
      setPatientId(documentToEdit.patientId);
      setType(documentToEdit.type);
      setTitle(documentToEdit.title);
      setDate(documentToEdit.date);
      setContent(documentToEdit.content);
      setDaysOfRest(Number(documentToEdit.daysOfRest) || 3);
      setSelectedLabTestIds(documentToEdit.selectedLabTestIds || []);
      setReferralData(documentToEdit.referralData || null);
    } else {
      setPatientId(initialPatientId || '');
      setDate(new Date().toISOString().slice(0, 10));
      setSelectedLabTestIds([]);
      setReferralData(null);
      const p = patients.find((pt) => pt.id === (initialPatientId || ''));
      const fallbackPlaceholder = language === 'ar' ? '[اسم المريض]' : '[NOM DU PATIENT]';
      const pName = p ? `${p.lastName.toUpperCase()} ${p.firstName}` : fallbackPlaceholder;
      const pAge = p ? Number(calculateAge(p.birthDate)) || 30 : 30;
      setTitle(getDocumentTypeLabel('CERTIFICATE_GOOD_HEALTH', language));
      setContent(generateTemplateContent('CERTIFICATE_GOOD_HEALTH', pName, pAge, 3));
    }
    setError(null);
    setShowPreview(false);
  }, [documentToEdit, initialPatientId, isOpen]);

  // Handle Type Change
  const handleTypeChange = (newType: MedicalDocumentType) => {
    setType(newType);
    setTitle(getDocumentTypeLabel(newType, language));
    const fallbackPlaceholder = language === 'ar' ? '[اسم المريض]' : '[NOM DU PATIENT]';
    const pName = selectedPatient ? `${selectedPatient.lastName.toUpperCase()} ${selectedPatient.firstName}` : fallbackPlaceholder;
    const pAge = selectedPatient ? Number(calculateAge(selectedPatient.birthDate)) || 30 : 30;
    setContent(generateTemplateContent(newType, pName, pAge, daysOfRest));
  };

  // Re-fill when patient changes
  const handlePatientChange = (newPatientId: string) => {
    setPatientId(newPatientId);
    const p = patients.find((pt) => pt.id === newPatientId);
    if (p) {
      const pName = `${p.lastName.toUpperCase()} ${p.firstName}`;
      const pAge = Number(calculateAge(p.birthDate)) || 30;
      setContent(generateTemplateContent(type, pName, pAge, daysOfRest));
    }
  };

  const handleDaysChange = (days: number) => {
    setDaysOfRest(days);
    if (type === 'WORK_STOPPAGE') {
      const fallbackPlaceholder = language === 'ar' ? '[اسم المريض]' : '[NOM DU PATIENT]';
      const pName = selectedPatient ? `${selectedPatient.lastName.toUpperCase()} ${selectedPatient.firstName}` : fallbackPlaceholder;
      const pAge = selectedPatient ? Number(calculateAge(selectedPatient.birthDate)) || 30 : 30;
      setContent(generateTemplateContent('WORK_STOPPAGE', pName, pAge, days));
    }
  };

  if (!isOpen) return null;

  const handleSave = async () => {
    if (!canSave) {
      setError(t('common.accessDenied', 'Permission insuffisante pour enregistrer ce document.'));
      return;
    }
    if (!patientId) {
      setError(t('prescriptions.patientRequired', 'Veuillez sélectionner un patient'));
      return;
    }
    if (!content.trim()) {
      setError(t('documents.contentRequired', 'Le contenu du document ne peut pas être vide'));
      return;
    }

    const patient = patients.find((p) => p.id === patientId);
    if (!patient) {
      setError(t('consultations.patientNotFound', 'Patient introuvable.'));
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      let res;
      const docData = {
        patientId,
        patientName: `${patient.lastName.toUpperCase()} ${patient.firstName}`,
        type,
        title: title.trim() || getDocumentTypeLabel(type, language),
        date,
        content: content.trim(),
        doctorName: settings.doctorName || t('consultations.doctorFallback', 'Dr. Praticien'),
        daysOfRest: type === 'WORK_STOPPAGE' ? daysOfRest : undefined,
        selectedLabTestIds: type === 'LAB_REQUEST' ? selectedLabTestIds : undefined,
        referralData: type === 'REFERRAL_LETTER' ? referralData : undefined,
      };

      if (documentToEdit) {
        res = await StorageRepository.updateMedicalDocument(documentToEdit.id, docData);
      } else {
        res = await StorageRepository.addMedicalDocument(docData);
      }

      if (!res.success || !res.data) {
        setError(res.error || t('documents.saveError', "Erreur lors de l'enregistrement du document."));
        return;
      }

      onSaved(res.data);
      onClose();
    } catch (err: any) {
      setError(err?.message || t('common.error', 'Erreur inattendue.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrint = () => {
    if (!canPrint) return;
    printWithPaperSize(docPaperSize, {
      documentSelector: '#printable-medical-document',
      isolatePortal: true,
    });
  };

  const portalProps = { [PRINT_PORTAL_ATTR]: 'true' };

  return createPortal(
    <div
      dir={dir}
      {...portalProps}
      className="fixed inset-0 z-[1000] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto print:p-0 print:m-0 print:bg-white print:static print:overflow-visible"
    >
      <div
        className={`bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full ${
          showPreview && docPaperSize === 'A4' ? 'max-w-5xl' : 'max-w-4xl'
        } max-h-[92vh] flex flex-col overflow-hidden print:max-w-none print:max-h-none print:shadow-none print:border-none print:rounded-none print:m-0 print:p-0 print:bg-white print:overflow-visible animate-in fade-in duration-150`}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40 print:hidden">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {documentToEdit ? t('documents.editTitle', 'Modifier le document') : t('documents.createTitle', 'Rédiger un Document Médical')}
              </h2>
              <p className="text-xs text-slate-500">
                {t('documents.modalSubtitle', 'Certificats, arrêts de travail, courriers confrères & bilans')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPreview(!showPreview)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Eye className="w-4 h-4 text-slate-500" />
              {showPreview
                ? t('documents.modeEdit', 'Édition')
                : `${t('printFormat.previewPrefix', 'Aperçu')} ${docPaperSize}`}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5 print:p-0 print:overflow-visible print:space-y-0">
          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl flex items-center gap-2 text-rose-700 dark:text-rose-300 text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {!showPreview ? (
            <>
              {/* Type, Patient and Date Selection */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('documents.docModelLabel', 'Modèle de document *')}
                  </label>
                  <select
                    value={type}
                    onChange={(e) => handleTypeChange(e.target.value as MedicalDocumentType)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  >
                    <option value="CERTIFICATE_GOOD_HEALTH">{t('documents.typeGoodHealth', 'Certificat de bonne santé')}</option>
                    <option value="CERTIFICATE_FITNESS">{t('documents.typeFitness', 'Aptitude physique / Sport')}</option>
                    <option value="WORK_STOPPAGE">{t('documents.typeWorkStoppage', 'Arrêt de travail / Repos')}</option>
                    <option value="PRESENCE_CERTIFICATE">{t('documents.typePresence', 'Certificat de présence')}</option>
                    <option value="REFERRAL_LETTER">{t('documents.typeReferral', 'Lettre d\'orientation confrère')}</option>
                    <option value="LAB_REQUEST">{t('documents.typeLab', 'Demande de bilan biologique')}</option>
                    <option value="IMAGING_REQUEST">{t('documents.typeImaging', 'Demande d\'imagerie / Écho')}</option>
                    <option value="COMPTE_RENDU">{t('docs.typeCompteRendu', 'Compte-rendu médical')}</option>
                    <option value="CUSTOM">{t('documents.typeCustom', 'Texte libre / Personnalisé')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('documents.concernedPatientLabel', 'Patient concerné *')}
                  </label>
                  <select
                    value={patientId}
                    onChange={(e) => handlePatientChange(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  >
                    <option value="">{t('documents.selectPatientOption', '-- Sélectionner un patient --')}</option>
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.lastName.toUpperCase()} {p.firstName} ({calculateAge(p.birthDate)} {t('common.yearsOld', 'ans')})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('documents.docDateLabel', 'Date du document')}
                  </label>
                  <input
                    type="date"
                    dir="ltr"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {type === 'WORK_STOPPAGE' && (
                <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl flex items-center gap-4">
                  <span className="text-xs font-bold text-amber-900 dark:text-amber-200">
                    {t('documents.workStoppageDurationLabel', 'Durée de l\'arrêt de travail :')}
                  </span>
                  <div className="flex items-center gap-2">
                    {[1, 2, 3, 5, 7, 10, 15].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => handleDaysChange(d)}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                          daysOfRest === d
                            ? 'bg-amber-600 text-white'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        {d} {t('license.daysUnit', 'j')}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Interactive Lab Request Selector */}
              {type === 'LAB_REQUEST' && (
                <LabRequestSelector
                  selectedTestIds={selectedLabTestIds}
                  onChangeSelectedTestIds={setSelectedLabTestIds}
                  onGeneratedTextChange={setContent}
                  patientName={
                    selectedPatient
                      ? `${selectedPatient.lastName.toUpperCase()} ${selectedPatient.firstName}`
                      : undefined
                  }
                  patientAge={
                    selectedPatient ? Number(calculateAge(selectedPatient.birthDate)) : undefined
                  }
                />
              )}

              {/* Interactive Structured Referral Letter Form */}
              {type === 'REFERRAL_LETTER' && selectedPatient && (
                <ReferralLetterForm
                  patient={selectedPatient}
                  doctorName={settings.doctorName}
                  onGenerateContent={(newText, data) => {
                    setContent(newText);
                    setReferralData(data);
                  }}
                />
              )}

              <div className="flex items-center justify-between">
                <div className="flex-1 me-4">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {t('documents.docTitleLabel', 'Titre du document (imprimé en en-tête)')}
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-semibold focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white"
                  />
                </div>

                {type === 'COMPTE_RENDU' && canUseTemplates && (
                  <button
                    type="button"
                    onClick={() => setIsReportTemplateModalOpen(true)}
                    className="mt-4 px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>{t('documents.chooseReportTemplateBtn', 'Choisir un modèle de compte rendu')}</span>
                  </button>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {t('documents.bodyTextLabel', 'Corps du texte médical *')}
                </label>
                <textarea
                  rows={10}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full px-4 py-3 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-mono focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white leading-relaxed resize-y"
                />
              </div>
            </>
          ) : (
            /* Printable Medical Document Preview (Configured A4 / A5) */
            <div className="flex flex-col items-center w-full">
              <div className="mb-3 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 print:hidden">
                <span>{t('printFormat.activePaperLabel', 'Format configuré :')}</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  {docPaperSize}
                </span>
                <span className="font-mono text-[11px]" dir="ltr">
                  ({paperSpec.dimensionsLabel})
                </span>
              </div>

              <MedicalDocumentSheet
                settings={currentSettings}
                title={title}
                date={date}
                content={content}
                reference={documentToEdit?.reference || 'DOC-PREVIEW'}
                language={language}
                paperSize={docPaperSize}
                refLabel={t('documents.colRef', 'Réf')}
              />

              {canPrint && (
                <div className="mt-4 flex gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={handlePrint}
                    className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold flex items-center gap-2 hover:bg-slate-800 transition-colors shadow-sm cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    {`${t('printFormat.printDocumentBase', 'Imprimer le document')} (${docPaperSize})`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40 print:hidden">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {t('common.cancel', 'Annuler')}
          </button>
          {canSave && (
            <button
              type="button"
              disabled={isSubmitting}
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-2 transition-colors shadow-sm shadow-blue-500/20 disabled:opacity-50"
            >
              <FileText className="w-4 h-4" />
              {t('common.save', 'Enregistrer le document')}
            </button>
          )}
        </div>
      </div>

      {isReportTemplateModalOpen && (
        <ClinicalTemplateModal
          isOpen={isReportTemplateModalOpen}
          onClose={() => setIsReportTemplateModalOpen(false)}
          defaultCategory="COMPTE_RENDU"
          currentText={content}
          onSelectTemplate={(tplText, mode) => {
            setContent((prev) => (mode === 'replace' ? tplText : prev ? `${prev}\n\n${tplText}` : tplText));
          }}
        />
      )}
    </div>,
    document.body
  );
};
