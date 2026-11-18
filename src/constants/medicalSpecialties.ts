/**
 * MediFlow DZ — Shared Medical Specialties Configuration
 * Provides canonical French values, bilingual French/Arabic labels,
 * logical specialty groupings, legacy/custom value resolution,
 * and Arabic prescription header mapping.
 */

export const DEFAULT_MEDICAL_SPECIALTY = 'Médecine Générale';
export const CUSTOM_SPECIALTY_VALUE = '__CUSTOM_SPECIALTY__';

export interface MedicalSpecialtyOption {
  /** Canonical French value stored in ClinicSettings.specialty */
  value: string;
  /** Display label in French */
  labelFr: string;
  /** Display label in Arabic (UI dropdown) */
  labelAr: string;
  /** Traditional Arabic title used on medical prescriptions (Ordonnance) */
  prescriptionAr: string;
  /** Optional lowercase aliases recognized as matching this specialty */
  aliases?: string[];
}

export interface MedicalSpecialtyGroup {
  id: string;
  labelFr: string;
  labelAr: string;
  options: MedicalSpecialtyOption[];
}

export const MEDICAL_SPECIALTY_GROUPS: MedicalSpecialtyGroup[] = [
  {
    id: 'medical',
    labelFr: 'Médecine générale et spécialités médicales',
    labelAr: 'الطب العام والتخصصات الطبية',
    options: [
      {
        value: 'Médecine Générale',
        labelFr: 'Médecine Générale',
        labelAr: 'الطب العام',
        prescriptionAr: 'طب عام',
        aliases: ['طب عام', 'الطب العام', 'medecine generale', 'médecine générale', 'generaliste', 'généraliste'],
      },
      {
        value: 'Cardiologie',
        labelFr: 'Cardiologie',
        labelAr: 'أمراض القلب والشرايين',
        prescriptionAr: 'أمراض القلب والشرايين',
      },
      {
        value: 'Dermatologie',
        labelFr: 'Dermatologie',
        labelAr: 'الأمراض الجلدية والتناسلية',
        prescriptionAr: 'أمراض الجلد والحساسية',
        aliases: ['أمراض الجلد والحساسية', 'الأمراض الجلدية'],
      },
      {
        value: 'Endocrinologie et Diabétologie',
        labelFr: 'Endocrinologie et Diabétologie',
        labelAr: 'أمراض الغدد الصماء والسكري',
        prescriptionAr: 'أمراض الغدد الصماء والسكري',
        aliases: ['endocrinologie', 'diabétologie', 'diabetologie'],
      },
      {
        value: 'Gastro-entérologie',
        labelFr: 'Gastro-entérologie',
        labelAr: 'أمراض الجهاز الهضمي والكبد',
        prescriptionAr: 'أمراض الجهاز الهضمي والكبد',
        aliases: ['gastro-enterologie', 'hépato-gastro-entérologie', 'hepato-gastro-enterologie'],
      },
      {
        value: 'Gynécologie-Obstétrique',
        labelFr: 'Gynécologie-Obstétrique',
        labelAr: 'أمراض النساء والتوليد',
        prescriptionAr: 'أمراض النساء والتوليد',
        aliases: ['gynecologie-obstetrique', 'gynécologie', 'gynecologie', 'obstétrique'],
      },
      {
        value: 'Hématologie',
        labelFr: 'Hématologie',
        labelAr: 'أمراض الدم',
        prescriptionAr: 'أمراض الدم',
        aliases: ['hematologie'],
      },
      {
        value: 'Infectiologie',
        labelFr: 'Infectiologie',
        labelAr: 'الأمراض المعدية',
        prescriptionAr: 'الأمراض المعدية',
        aliases: ['maladies infectieuses'],
      },
      {
        value: 'Médecine Interne',
        labelFr: 'Médecine Interne',
        labelAr: 'الطب الباطني',
        prescriptionAr: 'الطب الباطني',
        aliases: ['medecine interne'],
      },
      {
        value: 'Néphrologie',
        labelFr: 'Néphrologie',
        labelAr: 'أمراض الكلى',
        prescriptionAr: 'أمراض الكلى',
        aliases: ['nephrologie'],
      },
      {
        value: 'Neurologie',
        labelFr: 'Neurologie',
        labelAr: 'أمراض الأعصاب',
        prescriptionAr: 'أمراض الأعصاب',
      },
      {
        value: 'Oncologie médicale',
        labelFr: 'Oncologie médicale',
        labelAr: 'طب الأورام',
        prescriptionAr: 'طب الأورام والسرطان',
        aliases: ['oncologie medicale', 'oncologie', 'cancérologie'],
      },
      {
        value: 'Ophtalmologie',
        labelFr: 'Ophtalmologie',
        labelAr: 'طب وجراحة العيون',
        prescriptionAr: 'طب وجراحة العيون',
      },
      {
        value: 'ORL (Oto-rhino-laryngologie)',
        labelFr: 'ORL (Oto-rhino-laryngologie)',
        labelAr: 'أمراض الأذن والأنف والحنجرة',
        prescriptionAr: 'أمراض الأذن والأنف والحنجرة',
        aliases: ['orl', 'oto-rhino-laryngologie'],
      },
      {
        value: 'Pédiatrie',
        labelFr: 'Pédiatrie',
        labelAr: 'طب الأطفال',
        prescriptionAr: 'طب الأطفال',
        aliases: ['pediatrie'],
      },
      {
        value: 'Pneumologie',
        labelFr: 'Pneumologie',
        labelAr: 'الأمراض الصدرية والتنفسية',
        prescriptionAr: 'أمراض الصدر والجهاز التنفسي',
        aliases: ['pneumo-phtisiologie', 'أمراض الصدر والجهاز التنفسي'],
      },
      {
        value: 'Psychiatrie',
        labelFr: 'Psychiatrie',
        labelAr: 'الطب النفسي',
        prescriptionAr: 'الطب النفسي',
      },
      {
        value: 'Rhumatologie',
        labelFr: 'Rhumatologie',
        labelAr: 'أمراض الروماتيزم والمفاصل',
        prescriptionAr: 'أمراض الروماتيزم والمفاصل',
      },
      {
        value: 'Allergologie',
        labelFr: 'Allergologie',
        labelAr: 'أمراض الحساسية والمناعة',
        prescriptionAr: 'أمراض الحساسية والمناعة',
      },
      {
        value: 'Gériatrie',
        labelFr: 'Gériatrie',
        labelAr: 'طب الشيخوخة',
        prescriptionAr: 'طب الشيخوخة',
        aliases: ['geriatrie'],
      },
      {
        value: 'Médecine du travail',
        labelFr: 'Médecine du travail',
        labelAr: 'طب العمل',
        prescriptionAr: 'طب العمل',
        aliases: ['medecine du travail'],
      },
      {
        value: "Médecine d'urgence",
        labelFr: "Médecine d'urgence",
        labelAr: 'طب الاستعجالات',
        prescriptionAr: 'طب الاستعجالات',
        aliases: ["medecine d'urgence", 'urgences médicales'],
      },
      {
        value: 'Médecine physique et réadaptation',
        labelFr: 'Médecine physique et réadaptation',
        labelAr: 'الطب الفيزيائي وإعادة التأهيل',
        prescriptionAr: 'الطب الفيزيائي وإعادة التأهيل',
        aliases: ['medecine physique et readaptation', 'rééducation fonctionnelle'],
      },
      {
        value: 'Médecine légale',
        labelFr: 'Médecine légale',
        labelAr: 'الطب الشرعي',
        prescriptionAr: 'الطب الشرعي',
        aliases: ['medecine legale'],
      },
      {
        value: 'Médecine nucléaire',
        labelFr: 'Médecine nucléaire',
        labelAr: 'الطب النووي',
        prescriptionAr: 'الطب النووي',
        aliases: ['medecine nucleaire'],
      },
      {
        value: 'Pédopsychiatrie',
        labelFr: 'Pédopsychiatrie',
        labelAr: 'الطب النفسي للأطفال',
        prescriptionAr: 'الطب النفسي للأطفال',
        aliases: ['pedopsychiatrie'],
      },
      {
        value: 'Néonatologie',
        labelFr: 'Néonatologie',
        labelAr: 'طب حديثي الولادة',
        prescriptionAr: 'طب حديثي الولادة',
        aliases: ['neonatologie'],
      },
    ],
  },
  {
    id: 'surgical',
    labelFr: 'Spécialités chirurgicales',
    labelAr: 'التخصصات الجراحية',
    options: [
      {
        value: 'Chirurgie générale',
        labelFr: 'Chirurgie générale',
        labelAr: 'الجراحة العامة',
        prescriptionAr: 'جراحة عامة',
        aliases: ['chirurgie generale', 'جراحة عامة'],
      },
      {
        value: 'Chirurgie cardiovasculaire',
        labelFr: 'Chirurgie cardiovasculaire',
        labelAr: 'جراحة القلب والشرايين',
        prescriptionAr: 'جراحة القلب والشرايين',
      },
      {
        value: 'Chirurgie pédiatrique',
        labelFr: 'Chirurgie pédiatrique',
        labelAr: 'جراحة الأطفال',
        prescriptionAr: 'جراحة الأطفال',
        aliases: ['chirurgie pediatrique'],
      },
      {
        value: 'Chirurgie plastique et reconstructrice',
        labelFr: 'Chirurgie plastique et reconstructrice',
        labelAr: 'الجراحة التجميلية والترميمية',
        prescriptionAr: 'الجراحة التجميلية والترميمية',
      },
      {
        value: 'Chirurgie thoracique',
        labelFr: 'Chirurgie thoracique',
        labelAr: 'جراحة الصدر',
        prescriptionAr: 'جراحة الصدر',
      },
      {
        value: 'Chirurgie vasculaire',
        labelFr: 'Chirurgie vasculaire',
        labelAr: 'جراحة الأوعية الدموية',
        prescriptionAr: 'جراحة الأوعية الدموية',
      },
      {
        value: 'Chirurgie orthopédique et traumatologique',
        labelFr: 'Chirurgie orthopédique et traumatologique',
        labelAr: 'جراحة العظام والمفاصل والرضوض',
        prescriptionAr: 'جراحة العظام والمفاصل',
        aliases: ['chirurgie orthopedique et traumatologique', 'orthopédie', 'traumatologie', 'جراحة العظام والمفاصل'],
      },
      {
        value: 'Neurochirurgie',
        labelFr: 'Neurochirurgie',
        labelAr: 'جراحة الأعصاب والدماغ',
        prescriptionAr: 'جراحة الأعصاب والدماغ',
      },
      {
        value: 'Stomatologie et chirurgie maxillo-faciale',
        labelFr: 'Stomatologie et chirurgie maxillo-faciale',
        labelAr: 'طب الفم وجراحة الوجه والفكين',
        prescriptionAr: 'طب الفم وجراحة الوجه والفكين',
        aliases: ['stomatologie', 'chirurgie maxillo-faciale'],
      },
      {
        value: 'Urologie',
        labelFr: 'Urologie',
        labelAr: 'جراحة الكلى والمسالك البولية',
        prescriptionAr: 'جراحة الكلى والمسالك البولية',
      },
      {
        value: 'Anesthésie-Réanimation',
        labelFr: 'Anesthésie-Réanimation',
        labelAr: 'التخدير والإنعاش',
        prescriptionAr: 'التخدير والإنعاش',
        aliases: ['anesthesie-reanimation', 'anesthésie', 'réanimation'],
      },
      {
        value: 'Médecine dentaire',
        labelFr: 'Médecine dentaire',
        labelAr: 'طب وجراحة الأسنان',
        prescriptionAr: 'طب وجراحة الأسنان',
        aliases: ['medecine dentaire', 'chirurgie dentaire', 'dentiste'],
      },
    ],
  },
  {
    id: 'diagnostic',
    labelFr: 'Exploration et diagnostic',
    labelAr: 'الفحوصات والتشخيص',
    options: [
      {
        value: 'Radiologie et imagerie médicale',
        labelFr: 'Radiologie et imagerie médicale',
        labelAr: 'الأشعة والتصوير الطبي',
        prescriptionAr: 'الأشعة والتصوير الطبي',
        aliases: ['radiologie et imagerie medicale', 'radiologie', 'imagerie médicale'],
      },
      {
        value: 'Biologie médicale',
        labelFr: 'Biologie médicale',
        labelAr: 'البيولوجيا الطبية والتحاليل',
        prescriptionAr: 'البيولوجيا الطبية والتحاليل',
        aliases: ['biologie medicale'],
      },
      {
        value: 'Anatomie et cytologie pathologiques',
        labelFr: 'Anatomie et cytologie pathologiques',
        labelAr: 'التشريح المرضي والخلايا',
        prescriptionAr: 'التشريح المرضي والخلايا',
        aliases: ['anatomopathologie'],
      },
    ],
  },
];

export const ALL_PREDEFINED_SPECIALTIES: MedicalSpecialtyOption[] =
  MEDICAL_SPECIALTY_GROUPS.flatMap((group) => group.options);

export const CUSTOM_SPECIALTY_LABELS = {
  fr: 'Autre spécialité (à préciser)',
  ar: 'تخصص آخر (يرجى التحديد)',
  placeholderFr: 'Précisez votre spécialité médicale...',
  placeholderAr: 'يرجى تحديد تخصصك الطبي...',
};

/**
 * Finds a predefined specialty option matching a stored value (canonical French name,
 * Arabic equivalent, or legacy alias like "طب عام").
 */
export function findPredefinedSpecialty(rawSpecialty?: string | null): MedicalSpecialtyOption | undefined {
  if (!rawSpecialty) return undefined;
  const trimmed = rawSpecialty.trim();
  if (!trimmed) return undefined;
  const lower = trimmed.toLowerCase();

  return ALL_PREDEFINED_SPECIALTIES.find((opt) => {
    if (opt.value.toLowerCase() === lower) return true;
    if (opt.labelFr.toLowerCase() === lower) return true;
    if (opt.labelAr === trimmed) return true;
    if (opt.prescriptionAr === trimmed) return true;
    if (opt.aliases?.some((alias) => alias.toLowerCase() === lower)) return true;
    return false;
  });
}

/**
 * Resolves an existing saved specialty string into dropdown state:
 * - If it matches a predefined option (including "طب عام" -> "Médecine Générale"),
 *   returns { isCustom: false, selectValue: canonicalValue, customText: '' }.
 * - If it is empty, returns { isCustom: false, selectValue: '', customText: '' }.
 * - Otherwise, treats it as a custom specialty and returns
 *   { isCustom: true, selectValue: CUSTOM_SPECIALTY_VALUE, customText: trimmed }.
 */
export function resolveSpecialtyFieldState(rawSpecialty?: string | null): {
  isCustom: boolean;
  selectValue: string;
  customText: string;
  canonicalOrCustomValue: string;
} {
  const trimmed = (rawSpecialty ?? '').trim();
  if (!trimmed) {
    return {
      isCustom: false,
      selectValue: '',
      customText: '',
      canonicalOrCustomValue: '',
    };
  }

  const matched = findPredefinedSpecialty(trimmed);
  if (matched) {
    return {
      isCustom: false,
      selectValue: matched.value,
      customText: '',
      canonicalOrCustomValue: matched.value,
    };
  }

  return {
    isCustom: true,
    selectValue: CUSTOM_SPECIALTY_VALUE,
    customText: rawSpecialty ?? trimmed,
    canonicalOrCustomValue: rawSpecialty ?? trimmed,
  };
}

/**
 * Returns the localized display label for a specialty in the UI.
 * Predefined specialties are translated to Arabic when language === 'ar',
 * while custom specialties are preserved as entered.
 */
export function getSpecialtyDisplayLabel(
  specialtyValue?: string | null,
  language: 'fr' | 'ar' = 'fr'
): string {
  const trimmed = (specialtyValue ?? '').trim();
  if (!trimmed) return '';
  const matched = findPredefinedSpecialty(trimmed);
  if (matched) {
    return language === 'ar' ? matched.labelAr : matched.labelFr;
  }
  return trimmed;
}

/**
 * Maps a stored specialty value to its Arabic prescription title for OrdonnanceDocument.
 * - Empty specialty -> 'طب عام' (preserves existing default behavior)
 * - Predefined specialty -> its Arabic prescription title
 * - Partial keyword match -> corresponding Arabic specialty
 * - Custom specialty -> preserved as entered
 */
export function getArabicPrescriptionSpecialty(specialtyFr?: string | null): string {
  if (!specialtyFr || !specialtyFr.trim()) return 'طب عام';

  const trimmed = specialtyFr.trim();
  const matched = findPredefinedSpecialty(trimmed);
  if (matched) {
    return matched.prescriptionAr;
  }

  // Fallback keyword checks for partial free-text variations of standard specialties
  const s = trimmed.toLowerCase();
  if (s.includes('général') || s.includes('general')) {
    if (s.includes('chirurg')) return 'جراحة عامة';
    return 'طب عام';
  }
  if (s.includes('cardio') && s.includes('chirurg')) return 'جراحة القلب والشرايين';
  if (s.includes('cardio')) return 'أمراض القلب والشرايين';
  if (s.includes('pédopsychiat') || s.includes('pedopsychiat')) return 'الطب النفسي للأطفال';
  if (s.includes('pédiatr') || s.includes('pediatr')) {
    if (s.includes('chirurg')) return 'جراحة الأطفال';
    return 'طب الأطفال';
  }
  if (s.includes('néonat') || s.includes('neonat')) return 'طب حديثي الولادة';
  if (s.includes('gynéco') || s.includes('gyneco') || s.includes('obstét')) return 'أمراض النساء والتوليد';
  if (s.includes('dermat')) return 'أمراض الجلد والحساسية';
  if (s.includes('ophtalm')) return 'طب وجراحة العيون';
  if (s.includes('orl') || s.includes('oto-rhino')) return 'أمراض الأذن والأنف والحنجرة';
  if (s.includes('maxillo') || s.includes('stomat')) return 'طب الفم وجراحة الوجه والفكين';
  if (s.includes('dent')) return 'طب وجراحة الأسنان';
  if (s.includes('pneumo')) return 'أمراض الصدر والجهاز التنفسي';
  if (s.includes('gastro') || s.includes('hépato')) return 'أمراض الجهاز الهضمي والكبد';
  if (s.includes('neurochir')) return 'جراحة الأعصاب والدماغ';
  if (s.includes('neurolog')) return 'أمراض الأعصاب';
  if (s.includes('psychiat')) return 'الطب النفسي';
  if (s.includes('orthopéd') || s.includes('orthoped') || s.includes('traumat')) return 'جراحة العظام والمفاصل';
  if (s.includes('urolog')) return 'جراحة الكلى والمسالك البولية';
  if (s.includes('néphro') || s.includes('nephro')) return 'أمراض الكلى';
  if (s.includes('endocrino') || s.includes('diabét') || s.includes('diabet')) return 'أمراض الغدد الصماء والسكري';
  if (s.includes('rhumat')) return 'أمراض الروماتيزم والمفاصل';
  if (s.includes('hémato') || s.includes('hemato')) return 'أمراض الدم';
  if (s.includes('infect')) return 'الأمراض المعدية';
  if (s.includes('interne')) return 'الطب الباطني';
  if (s.includes('oncolog') || s.includes('cancéro') || s.includes('cancero')) return 'طب الأورام والسرطان';
  if (s.includes('allergo')) return 'أمراض الحساسية والمناعة';
  if (s.includes('gériatr') || s.includes('geriatr')) return 'طب الشيخوخة';
  if (s.includes('travail')) return 'طب العمل';
  if (s.includes('urgence')) return 'طب الاستعجالات';
  if (s.includes('réadapt') || s.includes('readapt') || s.includes('rééduc')) return 'الطب الفيزيائي وإعادة التأهيل';
  if (s.includes('légale') || s.includes('legale')) return 'الطب الشرعي';
  if (s.includes('nucléaire') || s.includes('nucleaire')) return 'الطب النووي';
  if (s.includes('plastique') || s.includes('reconstruct')) return 'الجراحة التجميلية والترميمية';
  if (s.includes('thorac')) return 'جراحة الصدر';
  if (s.includes('vascul')) return 'جراحة الأوعية الدموية';
  if (s.includes('anesthés') || s.includes('anesthes') || s.includes('réanim')) return 'التخدير والإنعاش';
  if (s.includes('radiolog') || s.includes('imagerie')) return 'الأشعة والتصوير الطبي';
  if (s.includes('biolog')) return 'البيولوجيا الطبية والتحاليل';
  if (s.includes('anatom') || s.includes('cytolog')) return 'التشريح المرضي والخلايا';
  if (s.includes('chirurg')) return 'جراحة عامة';

  // Preserve custom specialty value as entered
  return trimmed;
}
