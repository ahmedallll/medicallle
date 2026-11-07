import { validateTranslationKeys } from '../src/i18n/validateTranslations';
const { valid } = validateTranslationKeys();

if (!valid) {
  process.exit(1);
}
console.log('Translation validation passed.');
