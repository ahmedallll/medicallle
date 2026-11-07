import { translations } from './translations';

export function validateTranslationKeys(): { valid: boolean; missingInAr: string[]; missingInFr: string[] } {
  const frKeys = Object.keys(translations.fr);
  const arKeys = Object.keys(translations.ar);

  const missingInAr = frKeys.filter((key) => !(key in translations.ar));
  const missingInFr = arKeys.filter((key) => !(key in translations.fr));

  const valid = missingInAr.length === 0 && missingInFr.length === 0;

  if (!valid) {
    if (missingInAr.length > 0) {
      console.warn(`[i18n Validation] ${missingInAr.length} keys missing in Arabic:`, missingInAr);
    }
    if (missingInFr.length > 0) {
      console.warn(`[i18n Validation] ${missingInFr.length} keys missing in French:`, missingInFr);
    }
  } else {
    console.log(`[i18n Validation] All ${frKeys.length} translation keys are present in both French and Arabic.`);
  }

  return { valid, missingInAr, missingInFr };
}
