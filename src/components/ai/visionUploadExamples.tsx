import React from 'react';
import {
  Camera,
  CheckCircle2,
  AlertTriangle,
  FileImage,
  FileText,
  Sparkles,
} from 'lucide-react';
import { CATEGORY_DEFINITIONS, ListCategory } from '../../services/visionExtractionService';

export type SupportedExampleLanguage = 'fr' | 'ar' | 'en';

export interface LocalizedText {
  fr: string;
  ar: string;
  en: string;
}

export interface LocalizedStringList {
  fr: string[];
  ar: string[];
  en: string[];
}

export interface ExampleVisibleField {
  key: string;
  required: boolean;
  label: LocalizedText;
  exampleValue: string;
}

export interface CategoryVisualExample {
  category: ListCategory;
  localAssetPath: string;
  fictionalStamp: string;
  title: LocalizedText;
  documentHeader: LocalizedText;
  documentSubtitle: LocalizedText;
  structureExplanation: LocalizedText;
  visibleFields: ExampleVisibleField[];
  commonMistakes: LocalizedStringList;
  safetyNotice?: LocalizedText;
  tableHeaders: LocalizedStringList;
  tableRows: string[][];
  footerCaption: LocalizedText;
}

export const FICTIONAL_STAMP_TEXT = 'EXEMPLE — DONNÉES FICTIVES';

export const EXAMPLE_UI_LABELS: Record<string, LocalizedText> = {
  viewExample: {
    fr: 'Voir un exemple',
    ar: 'عرض مثال',
    en: 'View an example',
  },
  howToPrepareGoodImage: {
    fr: 'Comment préparer une bonne image ?',
    ar: 'كيف تحضّر صورة جيدة؟',
    en: 'How to prepare a good image?',
  },
  photoGuidelinesTitle: {
    fr: 'Conseils pour une meilleure analyse',
    ar: 'نصائح لتحليل أفضل',
    en: 'Tips for better analysis',
  },
  fictionalDataBadge: {
    fr: 'EXEMPLE — DONNÉES FICTIVES',
    ar: 'مثال — بيانات افتراضية (EXEMPLE — DONNÉES FICTIVES)',
    en: 'EXAMPLE — FICTIONAL DATA (EXEMPLE — DONNÉES FICTIVES)',
  },
  backToCategories: {
    fr: 'Retour aux catégories',
    ar: 'العودة إلى الفئات',
    en: 'Return to category selection',
  },
  selectThisCategory: {
    fr: 'Choisir cette catégorie et importer',
    ar: 'اختيار هذه الفئة ورفع صورة',
    en: 'Select this category and upload',
  },
  expectedStructureTitle: {
    fr: 'Structure attendue du document',
    ar: 'البنية المتوقعة للوثيقة',
    en: 'Expected document structure',
  },
  visibleInfoTitle: {
    fr: 'Informations importantes qui doivent être visibles',
    ar: 'المعلومات المهمة التي يجب أن تكون ظاهرة',
    en: 'Important information that should be visible',
  },
  commonMistakesTitle: {
    fr: 'Erreurs fréquentes à éviter',
    ar: 'أخطاء شائعة يجب تجنبها',
    en: 'Common mistakes to avoid',
  },
  requiredBadge: {
    fr: 'Obligatoire',
    ar: 'إجباري',
    en: 'Required',
  },
  optionalBadge: {
    fr: 'Optionnel',
    ar: 'اختياري',
    en: 'Optional',
  },
  supportedFormats: {
    fr: 'Formats supportés : PNG, JPG, JPEG et WEBP (Max 10 Mo)',
    ar: 'الصيغ المدعومة: PNG و JPG و JPEG و WEBP (الحد الأقصى 10 ميغابايت)',
    en: 'Supported formats: PNG, JPG, JPEG and WEBP (Max 10 MB)',
  },
  printedVsHandwritten: {
    fr: "Les documents imprimés donnent généralement de meilleurs résultats d'extraction, mais les documents manuscrits clairement lisibles peuvent également être soumis.",
    ar: 'الوثائق المطبوعة تعطي عادة نتائج استخراج أدق، ولكن يمكن أيضاً إرسال الوثائق المكتوبة بخط اليد الواضح والمقروء.',
    en: 'Printed documents generally provide better extraction results, but clearly handwritten documents can also be submitted.',
  },
  overheadSimulationCaption: {
    fr: 'Simulation de document papier photographié verticalement par-dessus (90°)',
    ar: 'محاكاة لوثيقة ورقية مصورة عمودياً من الأعلى (زاوية 90°)',
    en: 'Simulation of a paper document photographed directly from above (90°)',
  },
  quickPreviewExamplesTitle: {
    fr: 'Aperçu rapide des exemples par catégorie :',
    ar: 'معاينة سريعة للأمثلة حسب الفئة:',
    en: 'Quick preview of examples by category:',
  },
};

export const GENERAL_PHOTOGRAPHY_TIPS: LocalizedText[] = [
  {
    fr: '1. Photographiez la page entière sans couper les bords.',
    ar: '1. صوّر الصفحة بالكامل دون قطع الحواف أو الهوامش.',
    en: '1. Photograph the entire page without cropping the edges.',
  },
  {
    fr: "2. Placez l'appareil photo directement au-dessus du document (angle à 90°).",
    ar: '2. ضع الكاميرا مباشرة فوق الوثيقة بشكل عمودي (زاوية 90 درجة).',
    en: '2. Keep the camera directly above the document (90° overhead angle).',
  },
  {
    fr: '3. Évitez les photographies inclinées, pliées ou déformées.',
    ar: '3. تجنب الصور المائلة أو المطوية أو المشوهة.',
    en: '3. Avoid tilted, folded or distorted photographs.',
  },
  {
    fr: '4. Utilisez un bon éclairage naturel ou uniforme.',
    ar: '4. استخدم إضاءة جيدة ومتوازنة.',
    en: '4. Use good, even lighting.',
  },
  {
    fr: '5. Évitez les ombres portées, les reflets et le texte flou.',
    ar: '5. تجنب الظلال والانعكاسات والنصوص الضبابية.',
    en: '5. Avoid shadows, glare/reflections and blurry text.',
  },
  {
    fr: '6. Assurez-vous que toutes les colonnes et les en-têtes sont visibles.',
    ar: '6. تأكد من ظهور جميع الأعمدة وعناوين الجدول بوضوح.',
    en: '6. Make sure all columns and headings are visible.',
  },
  {
    fr: '7. Utilisez une seule catégorie de document par envoi.',
    ar: '7. استخدم فئة وثيقة واحدة فقط في كل عملية رفع.',
    en: '7. Use one document category per upload.',
  },
  {
    fr: '8. Pour plusieurs pages, importez chaque page dans le bon ordre.',
    ar: '8. في حال وجود عدة صفحات، قم برفع كل صفحة بالترتيب الصحيح.',
    en: '8. For multiple pages, upload every page in the correct order.',
  },
];

export function resolveLang(lang?: string): SupportedExampleLanguage {
  if (lang === 'ar') return 'ar';
  if (lang === 'en') return 'en';
  return 'fr';
}

export const CATEGORY_VISUAL_EXAMPLES: Record<ListCategory, CategoryVisualExample> = {
  patients: {
    category: 'patients',
    localAssetPath: 'examples/example-patients.svg',
    fictionalStamp: FICTIONAL_STAMP_TEXT,
    title: {
      fr: 'Liste de patients',
      ar: 'قائمة المرضى',
      en: 'Patient List',
    },
    documentHeader: {
      fr: 'LISTE DES PATIENTS DU CABINET MÉDICAL',
      ar: 'قائمة مرضى العيادة الطبية',
      en: 'MEDICAL CLINIC PATIENT REGISTER',
    },
    documentSubtitle: {
      fr: 'Tableau complet avec en-têtes de colonnes clairement visibles',
      ar: 'جدول كامل مع عناوين الأعمدة واضحة ومقروءة',
      en: 'Complete table with clearly visible column headers',
    },
    structureExplanation: {
      fr: "Photographiez un tableau structuré où chaque ligne correspond à un seul patient. Le tableau complet ainsi que la ligne d'en-tête des colonnes (Nom, Prénom, Date de naissance, Sexe, Téléphone, Référence) doivent être entièrement visibles sur la page.",
      ar: 'صوّر جدولاً منظماً يمثل كل سطر فيه مريضاً واحداً. يجب أن يكون الجدول كاملاً مع سطر عناوين الأعمدة (اللقب، الاسم، تاريخ الميلاد، الجنس، الهاتف، المرجع) ظاهراً بوضوح في الصورة.',
      en: 'Photograph a structured table where each row represents a single patient. The complete table and its column headers (Last Name, First Name, Birth Date, Gender, Phone, Patient Reference) must be fully visible.',
    },
    visibleFields: [
      {
        key: 'reference',
        required: false,
        label: { fr: 'Référence patient', ar: 'مرجع المريض', en: 'Patient Reference' },
        exampleValue: 'PAT-001',
      },
      {
        key: 'lastName',
        required: true,
        label: { fr: 'Nom', ar: 'اللقب', en: 'Last Name' },
        exampleValue: 'BENALI',
      },
      {
        key: 'firstName',
        required: true,
        label: { fr: 'Prénom', ar: 'الاسم', en: 'First Name' },
        exampleValue: 'Karim',
      },
      {
        key: 'birthDate',
        required: false,
        label: { fr: 'Date de naissance', ar: 'تاريخ الميلاد', en: 'Date of Birth' },
        exampleValue: '1984-05-14',
      },
      {
        key: 'gender',
        required: true,
        label: { fr: 'Sexe (M / F)', ar: 'الجنس (M / F أو ذكر / أنثى)', en: 'Gender (M / F)' },
        exampleValue: 'M',
      },
      {
        key: 'phone',
        required: false,
        label: { fr: 'Téléphone', ar: 'رقم الهاتف', en: 'Phone Number' },
        exampleValue: '0551 23 45 67',
      },
      {
        key: 'email',
        required: false,
        label: { fr: 'Email', ar: 'البريد الإلكتروني', en: 'Email' },
        exampleValue: 'k.benali@exemple.dz',
      },
      {
        key: 'address',
        required: false,
        label: { fr: 'Adresse', ar: 'العنوان', en: 'Address' },
        exampleValue: '12 Rue Didouche Mourad',
      },
      {
        key: 'wilaya',
        required: false,
        label: { fr: 'Wilaya', ar: 'الولاية', en: 'Wilaya' },
        exampleValue: 'Alger',
      },
    ],
    commonMistakes: {
      fr: [
        "Couper la ligne d'en-tête du tableau (Nom, Prénom, Sexe, Téléphone).",
        'Fusionner plusieurs patients dans une même ligne ou cellule.',
        'Omettre le sexe (M/F) ou inverser les colonnes Nom et Prénom sans en-tête clair.',
        'Photographier de biais au point de rendre les numéros de téléphone ou dates de naissance illisibles.',
      ],
      ar: [
        'قطع سطر عناوين الأعمدة في أعلى الجدول (اللقب، الاسم، الجنس، الهاتف).',
        'دمج عدة مرضى في سطر واحد.',
        'إغفال عمود الجنس (M/F) أو عدم وضوح أرقام الهاتف وتواريخ الميلاد.',
        'تصوير الورقة بزاوية مائلة تؤدي إلى تشويه الأرقام.',
      ],
      en: [
        'Cropping out the table column headers (Last Name, First Name, Gender, Phone).',
        'Combining multiple patients on the same row.',
        'Omitting gender (M/F) or blurring phone numbers and birth dates.',
        'Taking the photo at a steep angle that distorts text alignment.',
      ],
    },
    tableHeaders: {
      fr: ['Référence', 'Nom *', 'Prénom *', 'Date naissance', 'Sexe *', 'Téléphone', 'Wilaya'],
      ar: ['المرجع', 'اللقب *', 'الاسم *', 'تاريخ الميلاد', 'الجنس *', 'الهاتف', 'الولاية'],
      en: ['Reference', 'Last Name *', 'First Name *', 'Birth Date', 'Gender *', 'Phone', 'Wilaya'],
    },
    tableRows: [
      ['PAT-001', 'BENALI', 'Karim', '1984-05-14', 'M', '0551 23 45 67', 'Alger'],
      ['PAT-002', 'MANSOURI', 'Amina', '1992-11-03', 'F', '0662 89 10 11', 'Oran'],
      ['PAT-003', 'KHELIFI', 'Yacine', '1978-02-20', 'M', '0770 44 55 66', 'Constantine'],
      ['PAT-004', 'BOUZID', 'Meriem', '2001-08-19', 'F', '0558 77 88 99', 'Blida'],
    ],
    footerCaption: {
      fr: '✓ Tableau complet et en-têtes visibles • Aucune date de naissance ni sexe ne sera inventé si illisible',
      ar: '✓ الجدول وعناوين الأعمدة ظاهرة بالكامل • لا يتم افتراض أي تاريخ ميلاد أو جنس غير واضح',
      en: '✓ Complete table and headers visible • Missing birth dates or genders are never fabricated',
    },
  },

  consultations: {
    category: 'consultations',
    localAssetPath: 'examples/example-consultations.svg',
    fictionalStamp: FICTIONAL_STAMP_TEXT,
    title: {
      fr: 'Liste de consultations',
      ar: 'قائمة الاستشارات',
      en: 'Consultation List',
    },
    documentHeader: {
      fr: 'REGISTRE DES CONSULTATIONS MÉDICALES',
      ar: 'سجل الاستشارات الطبية',
      en: 'MEDICAL CONSULTATIONS REGISTER',
    },
    documentSubtitle: {
      fr: 'Chaque consultation doit être clairement associée à son patient',
      ar: 'يجب ربط كل استشارة طبية بالمريض الخاص بها بوضوح',
      en: 'Each consultation must be clearly associated with its patient',
    },
    structureExplanation: {
      fr: "Présentez un registre ou tableau de consultations où chaque ligne indique clairement la date, l'identité du patient (Nom complet et/ou Référence PAT-XXX), le motif de consultation, le diagnostic retenu ainsi que le traitement ou les observations éventuelles.",
      ar: 'قدم سجلاً أو جدولاً للاستشارات يوضح في كل سطر التاريخ، هوية المريض (الاسم الكامل و/أو المرجع PAT-XXX)، سبب الاستشارة، التشخيص الطبي، والعلاج أو الملاحظات المسجلة.',
      en: 'Provide a consultation register or table where each row clearly lists the date, patient identification (full name and/or PAT-XXX reference), consultation reason, diagnosis, and any recorded treatment or notes.',
    },
    visibleFields: [
      {
        key: 'patientReference',
        required: false,
        label: { fr: 'Réf. Patient', ar: 'مرجع المريض', en: 'Patient Ref.' },
        exampleValue: 'PAT-001',
      },
      {
        key: 'patientName',
        required: true,
        label: { fr: 'Nom Patient', ar: 'اسم المريض', en: 'Patient Name' },
        exampleValue: 'BENALI Karim',
      },
      {
        key: 'date',
        required: true,
        label: { fr: 'Date de consultation', ar: 'تاريخ الاستشارة', en: 'Consultation Date' },
        exampleValue: '2025-05-10',
      },
      {
        key: 'reason',
        required: true,
        label: { fr: 'Motif de consultation', ar: 'سبب الاستشارة', en: 'Consultation Reason' },
        exampleValue: 'Contrôle tensionnel',
      },
      {
        key: 'diagnosis',
        required: true,
        label: { fr: 'Diagnostic', ar: 'التشخيص', en: 'Diagnosis' },
        exampleValue: 'HTA équilibrée',
      },
      {
        key: 'clinicalExamination',
        required: false,
        label: { fr: 'Examen clinique', ar: 'الفحص السريري', en: 'Clinical Examination' },
        exampleValue: 'TA 125/80 mmHg, FC 72 bpm',
      },
      {
        key: 'observations',
        required: false,
        label: { fr: 'Observations / Notes', ar: 'ملاحظات', en: 'Observations / Notes' },
        exampleValue: 'Bonne observance',
      },
      {
        key: 'plannedTreatment',
        required: false,
        label: { fr: 'Traitement', ar: 'العلاج المقرر', en: 'Planned Treatment' },
        exampleValue: 'Continuer traitement habituel',
      },
      {
        key: 'recommendations',
        required: false,
        label: { fr: 'Recommandations', ar: 'التوصيات', en: 'Recommendations' },
        exampleValue: 'Régime hyposodé',
      },
      {
        key: 'followUpDate',
        required: false,
        label: { fr: 'Date de contrôle', ar: 'تاريخ المتابعة', en: 'Follow-up Date' },
        exampleValue: '2025-08-10',
      },
    ],
    commonMistakes: {
      fr: [
        'Omettre le nom ou la référence du patient sur certaines lignes (ex: guillemets "idem" non explicites).',
        'Laisser la date ou le diagnostic illisible ou manquant.',
        'Mélanger des consultations et des ordonnances détaillées sur la même grille sans colonnes distinctes.',
      ],
      ar: [
        'إغفال اسم المريض أو مرجعه في بعض الأسطر.',
        'عدم وضوح تاريخ الاستشارة أو التشخيص الطبي.',
        'خلط سجلات الاستشارات مع جداول أخرى في نفس الصورة.',
      ],
      en: [
        'Leaving out the patient name or reference on individual rows.',
        'Missing or unreadable consultation dates or diagnoses.',
        'Mixing consultation logs with unrelated document types on the same sheet.',
      ],
    },
    tableHeaders: {
      fr: ['Date *', 'Réf. Patient', 'Nom Patient *', 'Motif *', 'Diagnostic *', 'Traitement / Notes'],
      ar: ['التاريخ *', 'مرجع المريض', 'اسم المريض *', 'السبب *', 'التشخيص *', 'العلاج / ملاحظات'],
      en: ['Date *', 'Patient Ref.', 'Patient Name *', 'Reason *', 'Diagnosis *', 'Treatment / Notes'],
    },
    tableRows: [
      ['2025-05-10', 'PAT-001', 'BENALI Karim', 'Contrôle tensionnel', 'HTA équilibrée', 'Continuer traitement'],
      ['2025-05-10', 'PAT-002', 'MANSOURI Amina', 'Toux et fièvre', 'Bronchite aiguë', 'Repos + hydratation'],
      ['2025-05-11', 'PAT-003', 'KHELIFI Yacine', 'Bilan glycémique', 'Diabète type 2', 'Contrôle HbA1c 3 mois'],
      ['2025-05-12', 'PAT-004', 'BOUZID Meriem', 'Douleur épigastrique', 'Gastrite aiguë', 'Régime + IPP 14j'],
    ],
    footerCaption: {
      fr: '✓ Chaque consultation est liée à un patient précis • Date, motif et diagnostic lisibles',
      ar: '✓ كل استشارة مرتبطة بمريض محدد • التاريخ والسبب والتشخيص واضحة',
      en: '✓ Every consultation is tied to a specific patient • Date, reason and diagnosis are readable',
    },
  },

  appointments: {
    category: 'appointments',
    localAssetPath: 'examples/example-appointments.svg',
    fictionalStamp: FICTIONAL_STAMP_TEXT,
    title: {
      fr: 'Liste de rendez-vous',
      ar: 'قائمة المواعيد',
      en: 'Appointment List',
    },
    documentHeader: {
      fr: 'PLANNING DES RENDEZ-VOUS DU CABINET',
      ar: 'جدول مواعيد العيادة الطبية',
      en: 'CLINIC APPOINTMENT SCHEDULE',
    },
    documentSubtitle: {
      fr: 'Dates, heures (HH:MM), patients, motifs et statuts clairement lisibles',
      ar: 'التواريخ، الأوقات (HH:MM)، أسماء المرضى، الأسباب والحالات مقروءة بوضوح',
      en: 'Dates, times (HH:MM), patients, reasons and statuses clearly readable',
    },
    structureExplanation: {
      fr: "Photographiez votre agenda ou liste de rendez-vous sous forme de tableau. Chaque ligne doit comporter la date, l'heure précise (format HH:MM comme 09:00 ou 14:30), le nom complet (ou la référence) du patient, et si disponible le motif et le statut.",
      ar: 'صوّر جدول المواعيد بحيث يحتوي كل سطر على التاريخ، الوقت الدقيق (بصيغة HH:MM مثل 09:00 أو 14:30)، اسم المريض أو مرجعه، مع سبب الموعد والحالة إن توفرت.',
      en: 'Photograph your appointment schedule table where each row shows the date, exact time (HH:MM format such as 09:00 or 14:30), patient full name (or reference), reason for appointment, and status when available.',
    },
    visibleFields: [
      {
        key: 'patientReference',
        required: false,
        label: { fr: 'Réf. Patient', ar: 'مرجع المريض', en: 'Patient Ref.' },
        exampleValue: 'PAT-001',
      },
      {
        key: 'patientName',
        required: true,
        label: { fr: 'Nom Patient', ar: 'اسم المريض', en: 'Patient Name' },
        exampleValue: 'BENALI Karim',
      },
      {
        key: 'date',
        required: true,
        label: { fr: 'Date du rendez-vous', ar: 'تاريخ الموعد', en: 'Appointment Date' },
        exampleValue: '2025-05-15',
      },
      {
        key: 'time',
        required: true,
        label: { fr: 'Heure (HH:MM)', ar: 'الوقت (HH:MM)', en: 'Time (HH:MM)' },
        exampleValue: '09:00',
      },
      {
        key: 'duration',
        required: false,
        label: { fr: 'Durée (min)', ar: 'المدة (دقيقة)', en: 'Duration (min)' },
        exampleValue: '30',
      },
      {
        key: 'reason',
        required: false,
        label: { fr: 'Motif du rendez-vous', ar: 'سبب الموعد', en: 'Reason for Appointment' },
        exampleValue: 'Suivi HTA',
      },
      {
        key: 'status',
        required: false,
        label: { fr: 'Statut', ar: 'الحالة', en: 'Status' },
        exampleValue: 'Confirmé',
      },
    ],
    commonMistakes: {
      fr: [
        "Photographier une page d'agenda sans que la date complète (jour/mois/année) ne soit visible.",
        'Écrire des heures ambiguës ou raturées (ex: sans préciser 09:00 ou 14:00).',
        'Inscrire uniquement un prénom sans nom de famille ni référence patient.',
      ],
      ar: [
        'تصوير صفحة المواعيد دون إظهار التاريخ الكامل (اليوم/الشهر/السنة).',
        'كتابة أوقات غير واضحة أو مشطوبة.',
        'كتابة الاسم الأول فقط للمريض دون اللقب أو رقم المرجع.',
      ],
      en: [
        'Photographing a schedule page where the full date (year/month/day) is missing.',
        'Unclear or crossed-out appointment times.',
        'Listing only a first name without the patient last name or reference.',
      ],
    },
    tableHeaders: {
      fr: ['Date *', 'Heure *', 'Réf. Patient', 'Nom Patient *', 'Durée', 'Motif', 'Statut'],
      ar: ['التاريخ *', 'الوقت *', 'مرجع المريض', 'اسم المريض *', 'المدة', 'السبب', 'الحالة'],
      en: ['Date *', 'Time *', 'Patient Ref.', 'Patient Name *', 'Duration', 'Reason', 'Status'],
    },
    tableRows: [
      ['2025-05-15', '09:00', 'PAT-001', 'BENALI Karim', '30 min', 'Suivi HTA', 'Confirmé'],
      ['2025-05-15', '09:30', 'PAT-002', 'MANSOURI Amina', '30 min', 'Consultation générale', 'Confirmé'],
      ['2025-05-15', '10:15', 'PAT-003', 'KHELIFI Yacine', '45 min', 'Contrôle résultats', 'En attente'],
      ['2025-05-15', '11:00', 'PAT-004', 'BOUZID Meriem', '30 min', 'Échographie', 'Confirmé'],
    ],
    footerCaption: {
      fr: '✓ Dates et heures (HH:MM) parfaitement nettes • Patient identifié sur chaque créneau',
      ar: '✓ التواريخ والأوقات (HH:MM) واضحة تماماً • المريض محدد في كل موعد',
      en: '✓ Dates and times (HH:MM) are sharp and readable • Patient identified on every slot',
    },
  },

  prescriptions: {
    category: 'prescriptions',
    localAssetPath: 'examples/example-prescriptions.svg',
    fictionalStamp: FICTIONAL_STAMP_TEXT,
    title: {
      fr: "Liste d'ordonnances",
      ar: 'قائمة الوصفات الطبية',
      en: 'Prescription List',
    },
    documentHeader: {
      fr: 'ORDONNANCE / LISTE DE PRESCRIPTIONS MÉDICALES',
      ar: 'وصفة طبية / قائمة الأدوية الموصوفة',
      en: 'MEDICAL PRESCRIPTION / PRESCRIPTION LIST',
    },
    documentSubtitle: {
      fr: 'Patient, date de prescription, médicament, dosage, posologie (fréquence) et durée',
      ar: 'هوية المريض، تاريخ الوصفة، اسم الدواء، الجرعة، طريقة الاستعمال والمدة',
      en: 'Patient ID, prescription date, medication name, dosage, frequency and duration',
    },
    structureExplanation: {
      fr: "Photographiez une ordonnance structurée ou un registre de prescriptions comportant l'identité du patient, la date de prescription, et pour chaque ligne : le nom du médicament (et DCI si présente), le dosage, la forme, la posologie (fréquence par jour) et la durée du traitement.",
      ar: 'صوّر وصفة طبية منظمة أو جدول وصفات يظهر هوية المريض، تاريخ الوصفة، ولكل دواء: الاسم التجاري (والاسم العلمي إن وجد)، الجرعة، الشكل الصيدلاني، طريقة الاستعمال (التكرار اليومي)، ومدة العلاج.',
      en: 'Photograph a structured prescription document or table showing the patient identification, prescription date, and for each medication: medication name (and generic DCI if present), dosage, form, frequency/posology, and treatment duration.',
    },
    visibleFields: [
      {
        key: 'patientReference',
        required: false,
        label: { fr: 'Réf. Patient', ar: 'مرجع المريض', en: 'Patient Ref.' },
        exampleValue: 'PAT-001',
      },
      {
        key: 'patientName',
        required: true,
        label: { fr: 'Patient', ar: 'اسم المريض', en: 'Patient Name' },
        exampleValue: 'BENALI Karim',
      },
      {
        key: 'date',
        required: true,
        label: { fr: 'Date de prescription', ar: 'تاريخ الوصفة', en: 'Prescription Date' },
        exampleValue: '2025-05-12',
      },
      {
        key: 'medicationName',
        required: true,
        label: { fr: 'Nom du médicament', ar: 'اسم الدواء', en: 'Medication Name' },
        exampleValue: 'AMOXICILLINE',
      },
      {
        key: 'dci',
        required: false,
        label: { fr: 'DCI (Dénomination Commune)', ar: 'الاسم العلمي (DCI)', en: 'Generic Name (DCI)' },
        exampleValue: 'Amoxicilline trihydratée',
      },
      {
        key: 'dosage',
        required: false,
        label: { fr: 'Dosage', ar: 'الجرعة', en: 'Dosage' },
        exampleValue: '1 g',
      },
      {
        key: 'form',
        required: false,
        label: { fr: 'Forme', ar: 'الشكل الصيدلاني', en: 'Form' },
        exampleValue: 'Comprimé',
      },
      {
        key: 'posology',
        required: false,
        label: { fr: 'Posologie / Fréquence', ar: 'طريقة الاستعمال / التكرار', en: 'Frequency / Posology' },
        exampleValue: '1 cp matin et soir',
      },
      {
        key: 'duration',
        required: false,
        label: { fr: 'Durée', ar: 'مدة العلاج', en: 'Duration' },
        exampleValue: '7 jours',
      },
      {
        key: 'quantity',
        required: false,
        label: { fr: 'Quantité', ar: 'الكمية', en: 'Quantity' },
        exampleValue: '2 boîtes',
      },
      {
        key: 'instructions',
        required: false,
        label: { fr: 'Instructions', ar: 'تعليمات إضافية', en: 'Instructions' },
        exampleValue: 'Pendant les repas',
      },
    ],
    commonMistakes: {
      fr: [
        'Soumettre une écriture manuscrite cursive illisible pour les noms de médicaments ou les dosages.',
        "Oublier d'inclure le nom du patient et la date de l'ordonnance dans le cadrage.",
        'Cacher la posologie ou la durée sous un tampon ou une signature.',
      ],
      ar: [
        'رفع صورة بخط يد غير مقروء لأسماء الأدوية أو الجرعات.',
        'إغفال إظهار اسم المريض وتاريخ الوصفة في الصورة.',
        'تغطية الجرعة أو مدة العلاج بختم أو توقيع.',
      ],
      en: [
        'Uploading illegible cursive handwriting for medication names or dosages.',
        'Cropping out the patient name or prescription date at the top of the sheet.',
        'Obscuring dosages or durations with a stamp or signature.',
      ],
    },
    safetyNotice: {
      fr: "Avertissement de sécurité médicale : Les noms de médicaments, dosages, fréquences ou durées illisibles ou incertains doivent impérativement être vérifiés manuellement et ne sont jamais devinés par l'IA.",
      ar: 'تنبيه السلامة الطبية: أسماء الأدوية أو الجرعات أو مدد العلاج غير الواضحة يجب مراجعتها يدوياً ولا يقوم الذكاء الاصطناعي بتخمينها أبداً.',
      en: 'Medical Safety Warning: Unclear medication names, dosages, frequencies or durations must be reviewed manually and are never guessed by the AI.',
    },
    tableHeaders: {
      fr: ['Patient & Date *', 'Médicament (DCI) *', 'Dosage', 'Forme', 'Posologie / Fréq.', 'Durée / Qté'],
      ar: ['المريض والتاريخ *', 'الدواء (DCI) *', 'الجرعة', 'الشكل', 'طريقة الاستعمال', 'المدة / الكمية'],
      en: ['Patient & Date *', 'Medication (DCI) *', 'Dosage', 'Form', 'Frequency / Posology', 'Duration / Qty'],
    },
    tableRows: [
      ['BENALI Karim (2025-05-12)', 'AMOXICILLINE', '1 g', 'Comprimé', '1 cp matin et soir', '7 jours (2 b.)'],
      ['BENALI Karim (2025-05-12)', 'PARACÉTAMOL', '1000 mg', 'Comprimé', '1 cp x 3 / jour', '5 jours (1 b.)'],
      ['MANSOURI Amina (2025-05-12)', 'OMÉPRAZOLE', '20 mg', 'Gélule', '1 gél. le soir', '14 jours (1 b.)'],
    ],
    footerCaption: {
      fr: "⚠ Sécurité : Les médicaments, dosages ou durées incertains ne sont jamais devinés par l'IA et doivent être revus manuellement",
      ar: '⚠ تنبيه: لا يتم أبداً تخمين أسماء الأدوية أو الجرعات أو المدة غير الواضحة ويجب مراجعتها يدوياً',
      en: '⚠ Safety: Unclear medication names, dosages or durations are never guessed by the AI and must be reviewed manually',
    },
  },

  documents: {
    category: 'documents',
    localAssetPath: 'examples/example-documents.svg',
    fictionalStamp: FICTIONAL_STAMP_TEXT,
    title: {
      fr: 'Liste de documents médicaux',
      ar: 'قائمة الوثائق الطبية',
      en: 'Medical Document List',
    },
    documentHeader: {
      fr: 'LISTE / COMPTE-RENDU DE DOCUMENTS MÉDICAUX',
      ar: 'قائمة / تقارير الوثائق الطبية',
      en: 'MEDICAL DOCUMENTS & REPORTS REGISTER',
    },
    documentSubtitle: {
      fr: 'Document complet visible sans recadrage : titre, patient, date et paragraphes structurés',
      ar: 'وثيقة كاملة دون اقتصاص: العنوان، هوية المريض، التاريخ والفقرات المنظمة',
      en: 'Entire document visible without cropping: title, patient ID, date and structured sections',
    },
    structureExplanation: {
      fr: "Photographiez le document médical ou la liste de documents dans son intégralité sans couper les marges. Le titre du document, le type (Compte-rendu, Certificat, Lettre d'orientation), l'identification du patient, la date et les paragraphes structurés doivent être entièrement visibles.",
      ar: 'صوّر الوثيقة الطبية أو قائمة الوثائق بالكامل دون اقتصاص الهوامش. يجب أن يظهر عنوان الوثيقة، نوعها (تقرير طبي، شهادة طبية، رسالة توجيه)، هوية المريض، التاريخ، والفقرات النصية بوضوح.',
      en: 'Photograph the entire medical document or document register without cropping. The clear title, document type, patient identification, date, and readable structured paragraphs must all be visible.',
    },
    visibleFields: [
      {
        key: 'patientReference',
        required: false,
        label: { fr: 'Réf. Patient', ar: 'مرجع المريض', en: 'Patient Ref.' },
        exampleValue: 'PAT-001',
      },
      {
        key: 'patientName',
        required: true,
        label: { fr: 'Patient', ar: 'اسم المريض', en: 'Patient Name' },
        exampleValue: 'BENALI Karim',
      },
      {
        key: 'type',
        required: true,
        label: { fr: 'Type de document', ar: 'نوع الوثيقة', en: 'Document Type' },
        exampleValue: 'Compte-rendu',
      },
      {
        key: 'date',
        required: true,
        label: { fr: 'Date du document', ar: 'تاريخ الوثيقة', en: 'Document Date' },
        exampleValue: '2025-05-10',
      },
      {
        key: 'title',
        required: true,
        label: { fr: 'Titre du document', ar: 'عنوان الوثيقة', en: 'Document Title' },
        exampleValue: 'Échographie Abdominale',
      },
      {
        key: 'content',
        required: false,
        label: { fr: 'Contenu / Conclusion', ar: 'المحتوى / الخلاصة', en: 'Content / Paragraphs' },
        exampleValue: 'Foie de taille normale, voies biliaires libres.',
      },
      {
        key: 'doctorName',
        required: false,
        label: { fr: 'Médecin rédacteur', ar: 'الطبيب المحرر', en: 'Doctor Name' },
        exampleValue: 'Dr. K. MERAIMI (Exemple fictif)',
      },
    ],
    commonMistakes: {
      fr: [
        'Couper le haut ou le bas du document où figurent le titre, la date ou le nom du patient.',
        'Prendre une photo trop éloignée ou floue rendant les paragraphes illisibles.',
        'Plier la feuille au niveau des conclusions médicales.',
      ],
      ar: [
        'اقتصاص الجزء العلوي أو السفلي من الوثيقة حيث يوجد العنوان أو التاريخ أو اسم المريض.',
        'التقاط صورة بعيدة جداً أو ضبابية تجعل الفقرات غير قابلة للقراءة.',
        'طي الورقة فوق نص التقرير الطبي.',
      ],
      en: [
        'Cropping the top or bottom of the page where the title, date, or patient name is located.',
        'Taking a blurry or distant photo that makes paragraphs unreadable.',
        'Folding the sheet across structured text sections.',
      ],
    },
    tableHeaders: {
      fr: ['Date *', 'Patient (Réf.) *', 'Type *', 'Titre du document *', 'Contenu structuré'],
      ar: ['التاريخ *', 'المريض (المرجع) *', 'النوع *', 'عنوان الوثيقة *', 'المحتوى المنظم'],
      en: ['Date *', 'Patient (Ref.) *', 'Type *', 'Document Title *', 'Structured Content'],
    },
    tableRows: [
      ['2025-05-10', 'BENALI Karim (PAT-001)', 'Compte-rendu', 'Échographie Abdominale', 'Foie de taille normale, voies biliaires libres.'],
      ['2025-05-11', 'MANSOURI Amina (PAT-002)', 'Certificat médical', "Certificat d'aptitude", 'Examen clinique normal. Apte au sport.'],
      ['2025-05-12', 'KHELIFI Yacine (PAT-003)', "Lettre d'orientation", 'Orientation Cardiologie', 'Avis spécialisé pour bilan cardiovasculaire.'],
    ],
    footerCaption: {
      fr: '✓ Document entier visible sans recadrage • Titre, patient, date et paragraphes lisibles',
      ar: '✓ الوثيقة كاملة دون اقتصاص • العنوان والمريض والتاريخ والفقرات واضحة',
      en: '✓ Entire document visible without cropping • Title, patient, date and paragraphs readable',
    },
  },

  payments: {
    category: 'payments',
    localAssetPath: 'examples/example-payments.svg',
    fictionalStamp: FICTIONAL_STAMP_TEXT,
    title: {
      fr: 'Liste de paiements',
      ar: 'قائمة المدفوعات',
      en: 'Payment List',
    },
    documentHeader: {
      fr: 'REGISTRE FINANCIER & LISTE DES PAIEMENTS (EN DA)',
      ar: 'السجل المالي وقائمة المدفوعات (بالدينار الجزائري DA)',
      en: 'FINANCIAL REGISTER & PAYMENT LIST (IN DA)',
    },
    documentSubtitle: {
      fr: 'Date, patient/référence, prestation, montant total, montant payé, reste et statut en DA',
      ar: 'التاريخ، المريض/المرجع، البيان، المبلغ الإجمالي، المبلغ المدفوع، الباقي والحالة (DA)',
      en: 'Date, patient/invoice ref, service, total amount, amount paid, balance and status in DA',
    },
    structureExplanation: {
      fr: 'Photographiez un registre de facturation ou de paiements indiquant pour chaque ligne : la date, le nom du patient (ou la référence facture), la prestation médicale, le montant total en DA, le montant payé en DA, ainsi que le reste à payer ou le statut de paiement.',
      ar: 'صوّر سجل الفواتير أو المدفوعات بحيث يظهر في كل سطر: التاريخ، اسم المريض (أو مرجع الفاتورة)، الخدمة الطبية، المبلغ الإجمالي بالدينار الجزائري (DA)، المبلغ المدفوع (DA)، والباقي أو حالة الدفع.',
      en: 'Photograph a financial register showing the date, patient or invoice reference, service description, total amount in DA, amount paid in DA, remaining balance, and payment status.',
    },
    visibleFields: [
      {
        key: 'patientReference',
        required: false,
        label: { fr: 'Réf. Patient', ar: 'مرجع المريض', en: 'Patient Ref.' },
        exampleValue: 'PAT-001',
      },
      {
        key: 'patientName',
        required: true,
        label: { fr: 'Patient', ar: 'اسم المريض', en: 'Patient Name' },
        exampleValue: 'BENALI Karim',
      },
      {
        key: 'date',
        required: true,
        label: { fr: 'Date de paiement', ar: 'تاريخ الدفع', en: 'Payment Date' },
        exampleValue: '2025-05-12',
      },
      {
        key: 'description',
        required: true,
        label: { fr: 'Prestation / Acte', ar: 'البيان / الخدمة الطبية', en: 'Service / Description' },
        exampleValue: 'Consultation générale',
      },
      {
        key: 'amount',
        required: true,
        label: { fr: 'Montant total (DA)', ar: 'المبلغ الإجمالي (دج / DA)', en: 'Total Amount (DA)' },
        exampleValue: '2000',
      },
      {
        key: 'amountPaid',
        required: false,
        label: { fr: 'Montant payé (DA)', ar: 'المبلغ المدفوع (دج / DA)', en: 'Amount Paid (DA)' },
        exampleValue: '2000',
      },
      {
        key: 'paymentMethod',
        required: false,
        label: { fr: 'Mode / Statut de paiement', ar: 'طريقة / حالة الدفع', en: 'Payment Method / Status' },
        exampleValue: 'Espèces (Payé)',
      },
      {
        key: 'reference',
        required: false,
        label: { fr: 'Référence facture', ar: 'مرجع الفاتورة', en: 'Invoice Reference' },
        exampleValue: 'FAC-101',
      },
    ],
    commonMistakes: {
      fr: [
        'Soumettre des montants raturés, tronqués ou partiellement cachés.',
        'Confondre la colonne Montant Total et la colonne Montant Payé sans en-tête clair.',
        'Omettre le nom du patient associé au règlement.',
      ],
      ar: [
        'رفع صورة تحتوي على مبالغ مشطوبة أو مقطوعة عند حافة الورقة.',
        'الخلط بين عمود المبلغ الإجمالي وعمود المبلغ المدفوع دون عنوان واضح.',
        'إغفال اسم المريض المرتبط بالدفعة المالية.',
      ],
      en: [
        'Uploading crossed-out, cropped, or partially hidden currency amounts.',
        'Confusing Total Amount and Amount Paid columns without clear headers.',
        'Omitting the patient name associated with the payment.',
      ],
    },
    safetyNotice: {
      fr: "Précision comptable : Les montants originaux en DA doivent être parfaitement lisibles. L'IA n'estime et n'invente jamais un montant manquant ou illisible.",
      ar: 'دقة البيانات المالية: يجب أن تكون المبالغ الأصلية بالدينار (DA) واضحة تماماً. لا يقوم الذكاء الاصطناعي أبداً بتقدير أو افتراض أي مبلغ غير مقروء.',
      en: 'Financial Accuracy: Original amounts in DA must be clearly readable and are never estimated or invented by the AI.',
    },
    tableHeaders: {
      fr: ['Date *', 'Réf. / Patient *', 'Prestation *', 'Montant (DA) *', 'Payé (DA)', 'Reste / Statut'],
      ar: ['التاريخ *', 'المرجع / المريض *', 'البيان *', 'المبلغ (DA) *', 'المدفوع (DA)', 'الباقي / الحالة'],
      en: ['Date *', 'Ref. / Patient *', 'Service *', 'Total (DA) *', 'Paid (DA)', 'Balance / Status'],
    },
    tableRows: [
      ['2025-05-12', 'BENALI Karim (FAC-101)', 'Consultation générale', '2 000 DA', '2 000 DA', 'Reste: 0 DA • Payé'],
      ['2025-05-12', 'MANSOURI Amina (FAC-102)', 'Échographie abdominale', '4 000 DA', '2 500 DA', 'Reste: 1 500 DA • Partiel'],
      ['2025-05-12', 'KHELIFI Yacine (FAC-103)', 'ECG + Consultation', '3 500 DA', '0 DA', 'Reste: 3 500 DA • Impayé'],
      ['2025-05-12', 'BOUZID Meriem (FAC-104)', 'Contrôle médical', '1 500 DA', '1 500 DA', 'Reste: 0 DA • Payé'],
    ],
    footerCaption: {
      fr: '✓ Montants en DA nets et complets • Aucun montant nest estimé si illisible',
      ar: '✓ المبالغ بالدينار الجزائري (DA) واضحة وكاملة • لا يتم تقدير أي مبلغ غير واضح',
      en: '✓ Original amounts in DA are sharp and complete • Amounts are never estimated if unreadable',
    },
  },

  medicines: {
    category: 'medicines',
    localAssetPath: 'examples/example-medicines.svg',
    fictionalStamp: FICTIONAL_STAMP_TEXT,
    title: {
      fr: 'Liste de médicaments',
      ar: 'قائمة الأدوية',
      en: 'Medicine List',
    },
    documentHeader: {
      fr: 'CATALOGUE / LISTE DE MÉDICAMENTS',
      ar: 'قائمة / دليل الأدوية',
      en: 'STRUCTURED MEDICINE CATALOGUE LIST',
    },
    documentSubtitle: {
      fr: 'Uniquement les champs supportés : Nom Commercial, DCI, Dosage, Forme, Conditionnement, Laboratoire, N° Enreg.',
      ar: 'الحقول المدعومة فقط: الاسم التجاري، الاسم العلمي، العيار، الشكل، التعليب، المخبر، رقم التسجيل',
      en: 'Supported fields only: Brand Name, Generic DCI, Dosage, Form, Packaging, Laboratory, Reg. Number',
    },
    structureExplanation: {
      fr: "Photographiez une liste ou nomenclature de médicaments structurée en colonnes correspondant aux champs supportés par MediFlow DZ : Nom commercial (obligatoire), DCI (générique), Dosage, Forme pharmaceutique, Conditionnement, Laboratoire et N° d'enregistrement.",
      ar: 'صوّر قائمة أدوية منظمة في أعمدة تطابق الحقول المدعومة في التطبيق: الاسم التجاري (إجباري)، الاسم العلمي (DCI)، العيار/الجرعة، الشكل الصيدلاني، التعليب، المخبر، ورقم التسجيل.',
      en: 'Photograph a structured medicine list containing the fields supported by the application schema: Brand Name (required), Generic Name (DCI), Dosage, Pharmaceutical Form, Packaging, Laboratory, and Registration Number.',
    },
    visibleFields: [
      {
        key: 'brandName',
        required: true,
        label: { fr: 'Nom Commercial', ar: 'الاسم التجاري', en: 'Brand Name' },
        exampleValue: 'PARALGAN',
      },
      {
        key: 'dci',
        required: false,
        label: { fr: 'DCI (Générique)', ar: 'الاسم العلمي (DCI)', en: 'Generic Name (DCI)' },
        exampleValue: 'Paracétamol',
      },
      {
        key: 'dosage',
        required: false,
        label: { fr: 'Dosage', ar: 'العيار / الجرعة', en: 'Dosage' },
        exampleValue: '500 mg',
      },
      {
        key: 'form',
        required: false,
        label: { fr: 'Forme pharmaceutique', ar: 'الشكل الصيدلاني', en: 'Pharmaceutical Form' },
        exampleValue: 'Comprimé',
      },
      {
        key: 'packaging',
        required: false,
        label: { fr: 'Conditionnement', ar: 'التعليب', en: 'Packaging' },
        exampleValue: 'Boîte de 20',
      },
      {
        key: 'laboratory',
        required: false,
        label: { fr: 'Laboratoire', ar: 'المخبر المصنع', en: 'Laboratory' },
        exampleValue: 'Saidal',
      },
      {
        key: 'registrationNumber',
        required: false,
        label: { fr: "N° d'enregistrement", ar: 'رقم التسجيل', en: 'Registration Number' },
        exampleValue: 'EN-12045',
      },
    ],
    commonMistakes: {
      fr: [
        'Photographier une boîte de médicament en 3D au lieu d’une liste ou d’un tableau de médicaments.',
        'Omettre le nom commercial du médicament.',
        'Mélanger une ordonnance patient avec le catalogue général des médicaments.',
      ],
      ar: [
        'تصوير علبة دواء ثلاثية الأبعاد بدلاً من قائمة أو جدول الأدوية.',
        'عدم إظهار الاسم التجاري للدواء بوضوح.',
        'خلط وصفة مريض مع قائمة دليل الأدوية.',
      ],
      en: [
        'Photographing a 3D medicine box instead of a structured medicine list or table.',
        'Omitting the commercial brand name of the medicine.',
        'Confusing a patient prescription with the clinic medicine catalogue.',
      ],
    },
    tableHeaders: {
      fr: ['Nom Commercial *', 'DCI (Générique)', 'Dosage', 'Forme', 'Conditionnement', 'Laboratoire / N°'],
      ar: ['الاسم التجاري *', 'الاسم العلمي (DCI)', 'العيار', 'الشكل', 'التعليب', 'المخبر / رقم التسجيل'],
      en: ['Brand Name *', 'Generic (DCI)', 'Dosage', 'Form', 'Packaging', 'Laboratory / Reg. No'],
    },
    tableRows: [
      ['PARALGAN', 'Paracétamol', '500 mg', 'Comprimé', 'Boîte de 20', 'Saidal (EN-12045)'],
      ['BIOCLAV', 'Amoxicilline + Ac. clav.', '1 g / 125 mg', 'Sachet', 'Boîte de 14', 'Biopharm (EN-18320)'],
      ['GLUCOPHAGE', 'Metformine', '850 mg', 'Comprimé', 'Boîte de 30', 'Novapharm (EN-09412)'],
      ['LOMAC', 'Oméprazole', '20 mg', 'Gélule', 'Boîte de 14', 'Hikma (EN-15609)'],
    ],
    footerCaption: {
      fr: '✓ Structure conforme au schéma du catalogue médicaments • Champs optionnels vides non inventés',
      ar: '✓ بنية مطابقة لدليل الأدوية في التطبيق • لا يتم اختلاق أي بيانات غير موجودة',
      en: '✓ Matches the medicine extraction schema • Missing optional fields are never invented',
    },
  },

  acts: {
    category: 'acts',
    localAssetPath: 'examples/example-acts.svg',
    fictionalStamp: FICTIONAL_STAMP_TEXT,
    title: {
      fr: "Liste d'actes médicaux et tarifs",
      ar: 'قائمة الفحوصات والتعريفات',
      en: 'Medical Acts and Tariffs List',
    },
    documentHeader: {
      fr: 'BARÈME DES ACTES MÉDICAUX ET TARIFS (EN DA)',
      ar: 'قائمة الأعمال والفحوصات الطبية والتعريفات (DA)',
      en: 'MEDICAL ACTS AND TARIFFS PRICE LIST (IN DA)',
    },
    documentSubtitle: {
      fr: "Nom de l'acte médical, description (si disponible) et tarif en DA entièrement visibles",
      ar: 'اسم العمل الطبي، الوصف (إن وجد)، والسعر بالدينار الجزائري (DA) واضحة بالكامل',
      en: 'Medical act name, description (if available) and price in DA fully visible and readable',
    },
    structureExplanation: {
      fr: "Photographiez votre grille tarifaire ou liste d'actes médicaux. Chaque ligne doit présenter clairement le nom de l'acte médical, sa description éventuelle et son tarif en Dinars Algériens (DA) parfaitement lisible.",
      ar: 'صوّر قائمة الأسعار أو الأعمال الطبية الخاصة بالعيادة، بحيث يظهر في كل سطر اسم العمل الطبي، الوصف (إن وجد)، والتعريفة بالدينار الجزائري (DA) بشكل واضح ومقروء.',
      en: 'Photograph your clinic price list showing the medical act name, optional description, and price in Algerian Dinars (DA). Ensure all prices are fully visible and readable.',
    },
    visibleFields: [
      {
        key: 'name',
        required: true,
        label: { fr: "Nom de l'acte", ar: 'اسم العمل الطبي', en: 'Medical Act Name' },
        exampleValue: 'Consultation générale',
      },
      {
        key: 'description',
        required: false,
        label: { fr: 'Description', ar: 'الوصف', en: 'Description' },
        exampleValue: 'Examen clinique complet et suivi médical',
      },
      {
        key: 'price',
        required: true,
        label: { fr: 'Tarif (DA)', ar: 'السعر (دج / DA)', en: 'Price (DA)' },
        exampleValue: '2000',
      },
    ],
    commonMistakes: {
      fr: [
        'Couper la colonne de droite contenant les tarifs en DA.',
        'Laisser des tarifs illisibles, raturés ou sans chiffre clair.',
        'Mettre plusieurs actes et plusieurs prix différents sur une seule et même ligne.',
      ],
      ar: [
        'قطع العمود الجانبي الذي يحتوي على الأسعار بالدينار (DA).',
        'ترك الأسعار غير مقروءة أو مشطوبة.',
        'وضع عدة فحوصات وأسعار مختلفة في سطر واحد.',
      ],
      en: [
        'Cropping the right-hand column containing the prices in DA.',
        'Submitting blurry or crossed-out prices.',
        'Combining multiple acts and different prices on a single line.',
      ],
    },
    safetyNotice: {
      fr: "Exactitude des tarifs : Les prix en DA doivent être entièrement visibles et lisibles. Aucun tarif par défaut (ex: 2000 DA) n'est appliqué automatiquement si le prix est absent.",
      ar: 'دقة التعريفات: يجب أن تكون الأسعار بالدينار (DA) ظاهرة ومقروءة بالكامل. لا يتم فرض أي سعر افتراضي إذا كان السعر غير واضح.',
      en: 'Price Accuracy: Prices in DA must be fully visible and readable. No default price is ever assumed if a price is missing or unreadable.',
    },
    tableHeaders: {
      fr: ["Nom de l'acte *", 'Description', 'Tarif (DA) *'],
      ar: ['اسم العمل الطبي *', 'الوصف', 'السعر (DA) *'],
      en: ['Medical Act Name *', 'Description', 'Price (DA) *'],
    },
    tableRows: [
      ['Consultation générale', 'Examen clinique complet et suivi médical', '2 000 DA'],
      ['Électrocardiogramme (ECG)', 'ECG de repos 12 dérivations avec interprétation', '2 500 DA'],
      ['Échographie abdominale', 'Exploration hépato-biliaire, pancréatique et rénale', '4 000 DA'],
      ['Soins et pansement complexe', 'Désinfection chirurgicale et réfection de pansement', '1 500 DA'],
    ],
    footerCaption: {
      fr: "✓ Nom de l'acte et tarif en DA entièrement visibles • Correspond exactement au schéma d'extraction",
      ar: '✓ اسم العمل الطبي والسعر بالدينار (DA) واضحان بالكامل • مطابق تماماً لحقول الاستخراج',
      en: '✓ Medical act name and price in DA fully visible • Matches the exact extraction schema',
    },
  },
};

/**
 * Verifies that every category's visibleFields in CATEGORY_VISUAL_EXAMPLES
 * correspond strictly to actual supported fields in CATEGORY_DEFINITIONS.
 */
export function verifyExamplesMatchExtractionSchema(): {
  valid: boolean;
  mismatches: string[];
} {
  const mismatches: string[] = [];
  const categories = Object.keys(CATEGORY_DEFINITIONS) as ListCategory[];

  for (const cat of categories) {
    const schemaDef = CATEGORY_DEFINITIONS[cat];
    const exampleDef = CATEGORY_VISUAL_EXAMPLES[cat];
    if (!exampleDef) {
      mismatches.push(`Missing example definition for category: ${cat}`);
      continue;
    }

    const schemaKeys = new Set(schemaDef.fields.map((f) => f.key));
    for (const vf of exampleDef.visibleFields) {
      if (!schemaKeys.has(vf.key)) {
        mismatches.push(`Category "${cat}" example field "${vf.key}" is not in CATEGORY_DEFINITIONS.${cat}`);
      }
    }
  }

  return {
    valid: mismatches.length === 0,
    mismatches,
  };
}

/**
 * Renders a realistic overhead photograph mockup of a paper document on a desk
 * with camera framing guides, "EXEMPLE — DONNÉES FICTIVES" stamp, and structured table.
 */
export const OverheadDocumentExamplePreview: React.FC<{
  example: CategoryVisualExample;
  language?: string;
}> = ({ example, language }) => {
  const lang = resolveLang(language);
  const isRtl = lang === 'ar';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="relative w-full rounded-2xl bg-slate-200 dark:bg-slate-800/90 p-3.5 sm:p-5 border border-slate-300 dark:border-slate-700 shadow-inner select-none"
    >
      {/* Camera Viewfinder Corner Guides */}
      <div className="pointer-events-none absolute top-2 left-2 w-4 h-4 border-t-2 border-l-2 border-blue-600 dark:border-blue-400 rounded-tl-xs" />
      <div className="pointer-events-none absolute top-2 right-2 w-4 h-4 border-t-2 border-r-2 border-blue-600 dark:border-blue-400 rounded-tr-xs" />
      <div className="pointer-events-none absolute bottom-2 left-2 w-4 h-4 border-b-2 border-l-2 border-blue-600 dark:border-blue-400 rounded-bl-xs" />
      <div className="pointer-events-none absolute bottom-2 right-2 w-4 h-4 border-b-2 border-r-2 border-blue-600 dark:border-blue-400 rounded-br-xs" />

      {/* Top Camera Angle Indicator */}
      <div className="flex items-center justify-between gap-2 mb-2 px-1 text-[10px] font-bold text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1">
          <Camera className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
          <span>{EXAMPLE_UI_LABELS.overheadSimulationCaption[lang]}</span>
        </span>
        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
          {example.localAssetPath}
        </span>
      </div>

      {/* Simulated A4 Paper Sheet Photographed from Above */}
      <div className="bg-white text-slate-900 rounded-lg shadow-lg border border-slate-300 p-3.5 sm:p-5 space-y-3">
        {/* Document Header + Fictional Data Stamp */}
        <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b-2 border-slate-200">
          <div>
            <div className="text-xs sm:text-sm font-black tracking-tight text-slate-900 uppercase">
              {example.documentHeader[lang]}
            </div>
            <div className="text-[11px] text-slate-600 font-medium mt-0.5">
              {example.documentSubtitle[lang]}
            </div>
          </div>

          {/* Mandatory Fictional Label */}
          <div className="px-2.5 py-1 rounded-md bg-rose-50 border-2 border-dashed border-rose-600 text-rose-700 font-black text-[10px] sm:text-[11px] tracking-wide uppercase shrink-0">
            {EXAMPLE_UI_LABELS.fictionalDataBadge[lang]}
          </div>
        </div>

        {/* Printed Table Mockup */}
        <div className="overflow-x-auto rounded-md border border-slate-300">
          <table className="w-full text-start border-collapse text-[11px]">
            <thead>
              <tr className="bg-blue-50 text-blue-950 border-b border-blue-200 font-bold">
                {example.tableHeaders[lang].map((header, idx) => (
                  <th
                    key={idx}
                    className="py-1.5 px-2 text-start whitespace-nowrap border-e last:border-e-0 border-slate-300"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {example.tableRows.map((row, rIdx) => (
                <tr key={rIdx} className={rIdx % 2 === 1 ? 'bg-slate-50/80' : 'bg-white'}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`py-1.5 px-2 whitespace-nowrap border-e last:border-e-0 border-slate-200 ${
                        cIdx === 0 ? 'font-mono text-slate-700' : 'font-semibold text-slate-900'
                      }`}
                    >
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Footer Caption inside Paper Sheet */}
        <div className="pt-1 flex items-center justify-between gap-2 text-[10px] text-slate-600 font-medium">
          <span>{example.footerCaption[lang]}</span>
          <span className="font-mono text-[9px] text-slate-400 uppercase">A4 • 100%</span>
        </div>
      </div>
    </div>
  );
};

/**
 * Renders the "Conseils pour une meilleure analyse" section with all 8 practical guidelines,
 * supported formats (PNG, JPG, JPEG, WEBP), and printed vs handwritten note.
 */
export const GeneralPhotographyGuidelinesSection: React.FC<{
  language?: string;
  compact?: boolean;
}> = ({ language, compact = false }) => {
  const lang = resolveLang(language);
  const isRtl = lang === 'ar';

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/30 p-3.5 sm:p-4 space-y-2.5"
    >
      <div className="flex items-center gap-2 text-blue-900 dark:text-blue-300 font-bold text-xs sm:text-sm">
        <Camera className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
        <h4>{EXAMPLE_UI_LABELS.photoGuidelinesTitle[lang]}</h4>
      </div>

      <div className={`grid grid-cols-1 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2'} gap-1.5 text-[11px] text-slate-700 dark:text-slate-300`}>
        {GENERAL_PHOTOGRAPHY_TIPS.map((tip, idx) => (
          <div
            key={idx}
            className="flex items-start gap-1.5 bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 rounded-lg border border-blue-100 dark:border-slate-800"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <span className="leading-snug font-medium">{tip[lang]}</span>
          </div>
        ))}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1.5 border-t border-blue-200/60 dark:border-blue-900/50 text-[11px]">
        <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-200">
          <FileImage className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          <span>{EXAMPLE_UI_LABELS.supportedFormats[lang]}</span>
        </div>
        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
          <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
          <span>{EXAMPLE_UI_LABELS.printedVsHandwritten[lang]}</span>
        </div>
      </div>
    </div>
  );
};
