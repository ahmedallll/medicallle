/**
 * MediFlow DZ — Medical Specialty Dropdown & Ordonnance Mapping Verification Suite
 * Verifies all 10 requirements for Modification 01.
 */

import assert from 'node:assert';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DEFAULT_MEDICAL_SPECIALTY,
  CUSTOM_SPECIALTY_VALUE,
  MEDICAL_SPECIALTY_GROUPS,
  ALL_PREDEFINED_SPECIALTIES,
  findPredefinedSpecialty,
  resolveSpecialtyFieldState,
  getSpecialtyDisplayLabel,
  getArabicPrescriptionSpecialty,
} from '../src/constants/medicalSpecialties';
import { OrdonnanceDocument } from '../src/components/prescriptions/OrdonnanceDocument';
import { StorageRepository } from '../src/services/storage';
import { ClinicSettings } from '../src/types';

async function runTests() {
  console.log('================================================================');
  console.log('🩺 MEDIFLOW DZ — MEDICAL SPECIALTY DROPDOWN VERIFICATION SUITE');
  console.log('================================================================');

  let passed = 0;

  // 1. Predefined groups and options completeness
  console.log('1. Verifying predefined medical specialty groups and options...');
  assert.strictEqual(MEDICAL_SPECIALTY_GROUPS.length, 3, 'Must have 3 logical specialty groups');
  assert.strictEqual(
    MEDICAL_SPECIALTY_GROUPS[0].labelFr,
    'Médecine générale et spécialités médicales'
  );
  assert.strictEqual(
    MEDICAL_SPECIALTY_GROUPS[1].labelFr,
    'Spécialités chirurgicales'
  );
  assert.strictEqual(
    MEDICAL_SPECIALTY_GROUPS[2].labelFr,
    'Exploration et diagnostic'
  );
  assert.strictEqual(MEDICAL_SPECIALTY_GROUPS[0].options.length, 27, 'Group 1 must have 27 options');
  assert.strictEqual(MEDICAL_SPECIALTY_GROUPS[1].options.length, 12, 'Group 2 must have 12 options');
  assert.strictEqual(MEDICAL_SPECIALTY_GROUPS[2].options.length, 3, 'Group 3 must have 3 options');
  assert.strictEqual(ALL_PREDEFINED_SPECIALTIES.length, 42, 'Total predefined specialties must be 42');
  console.log('   ✔ PASS: All 42 predefined specialties across 3 groups are present.');
  passed++;

  // 2. Default specialty is Médecine Générale
  console.log('2. Verifying default specialty selection...');
  assert.strictEqual(DEFAULT_MEDICAL_SPECIALTY, 'Médecine Générale');
  const defaultState = resolveSpecialtyFieldState(DEFAULT_MEDICAL_SPECIALTY);
  assert.strictEqual(defaultState.isCustom, false);
  assert.strictEqual(defaultState.selectValue, 'Médecine Générale');
  console.log('   ✔ PASS: Médecine Générale is the canonical default selection.');
  passed++;

  // 3. Bilingual labels (FR and AR) while storing canonical French value
  console.log('3. Verifying bilingual French & Arabic labels and canonical French values...');
  for (const opt of ALL_PREDEFINED_SPECIALTIES) {
    assert(opt.value.length > 0, 'Canonical French value must be non-empty');
    assert.strictEqual(opt.value, opt.labelFr, 'Canonical value must match French label');
    assert(opt.labelAr.length > 0, `Arabic label missing for ${opt.value}`);
    assert(opt.prescriptionAr.length > 0, `Arabic prescription title missing for ${opt.value}`);
    assert.strictEqual(getSpecialtyDisplayLabel(opt.value, 'fr'), opt.labelFr);
    assert.strictEqual(getSpecialtyDisplayLabel(opt.value, 'ar'), opt.labelAr);
  }
  assert.strictEqual(getSpecialtyDisplayLabel('Médecine Générale', 'ar'), 'الطب العام');
  console.log('   ✔ PASS: All 42 specialties have French and Arabic labels and canonical French storage values.');
  passed++;

  // 4. Existing data compatibility: Legacy Arabic default "طب عام" and predefined matches
  console.log('4. Verifying existing data compatibility ("طب عام" & predefined values)...');
  const legacyArabicState = resolveSpecialtyFieldState('طب عام');
  assert.strictEqual(legacyArabicState.isCustom, false, '"طب عام" must not be treated as custom');
  assert.strictEqual(
    legacyArabicState.selectValue,
    'Médecine Générale',
    '"طب عام" must resolve to "Médecine Générale"'
  );

  for (const opt of ALL_PREDEFINED_SPECIALTIES) {
    const state = resolveSpecialtyFieldState(opt.value);
    assert.strictEqual(state.isCustom, false);
    assert.strictEqual(state.selectValue, opt.value);
  }
  console.log('   ✔ PASS: Legacy "طب عام" and all predefined values resolve cleanly.');
  passed++;

  // 5. Custom specialty resolution & preservation
  console.log('5. Verifying custom specialty preservation ("Autre spécialité")...');
  const customSpec = 'Médecine Aéronautique et Spatiale';
  const customState = resolveSpecialtyFieldState(customSpec);
  assert.strictEqual(customState.isCustom, true, 'Unknown specialty must select Autre spécialité');
  assert.strictEqual(customState.selectValue, CUSTOM_SPECIALTY_VALUE);
  assert.strictEqual(customState.customText, customSpec, 'Custom specialty text must be preserved');
  assert.strictEqual(
    getSpecialtyDisplayLabel(customSpec, 'fr'),
    customSpec,
    'Custom specialty display in FR must preserve custom value'
  );
  assert.strictEqual(
    getSpecialtyDisplayLabel(customSpec, 'ar'),
    customSpec,
    'Custom specialty display in AR must preserve custom value'
  );
  console.log('   ✔ PASS: Previously saved custom specialties are preserved and select "Autre spécialité".');
  passed++;

  // 6. Settings persistence across save & reload
  console.log('6. Verifying Settings persistence for predefined and custom specialties...');
  await StorageRepository.init();
  const initialSettings = StorageRepository.getSettings();

  // Save a predefined specialty
  await StorageRepository.saveSettings({
    ...initialSettings,
    specialty: 'Néphrologie',
  });
  assert.strictEqual(StorageRepository.getSettings().specialty, 'Néphrologie');

  // Save a custom specialty
  await StorageRepository.saveSettings({
    ...initialSettings,
    specialty: 'Médecine du Sport',
  });
  assert.strictEqual(StorageRepository.getSettings().specialty, 'Médecine du Sport');
  const reloadedCustomState = resolveSpecialtyFieldState(StorageRepository.getSettings().specialty);
  assert.strictEqual(reloadedCustomState.isCustom, true);
  assert.strictEqual(reloadedCustomState.customText, 'Médecine du Sport');

  // Restore initial settings
  await StorageRepository.saveSettings(initialSettings);
  console.log('   ✔ PASS: Predefined and custom specialties persist accurately in StorageRepository.');
  passed++;

  // 7. OrdonnanceDocument Arabic specialty mapping for all predefined options, empty, and custom
  console.log('7. Verifying OrdonnanceDocument Arabic specialty mapping...');
  assert.strictEqual(
    getArabicPrescriptionSpecialty(''),
    'طب عام',
    'Empty specialty must default to "طب عام" on Arabic prescriptions'
  );
  assert.strictEqual(
    getArabicPrescriptionSpecialty(undefined),
    'طب عام',
    'Undefined specialty must default to "طب عام" on Arabic prescriptions'
  );

  for (const opt of ALL_PREDEFINED_SPECIALTIES) {
    const arTitle = getArabicPrescriptionSpecialty(opt.value);
    assert.strictEqual(arTitle, opt.prescriptionAr, `Mismatch for ${opt.value}`);
    if (opt.value !== 'Médecine Générale') {
      assert.notStrictEqual(
        arTitle,
        'طب عام',
        `Non-general specialty ${opt.value} must not fall back to "طب عام"`
      );
    }

    // Verify rendered OrdonnanceDocument includes the exact Arabic specialty title
    const baseSettings: ClinicSettings = {
      ...initialSettings,
      doctorName: 'Dr. Karim Benali',
      specialty: opt.value,
    };
    const html = renderToStaticMarkup(
      React.createElement(OrdonnanceDocument, {
        settings: baseSettings,
        prescriptionDate: '2026-11-16',
        items: [],
      })
    );
    const escapedValue = opt.value.replace(/'/g, '&#x27;');
    assert(
      html.includes(opt.value) || html.includes(escapedValue),
      `OrdonnanceDocument must render French specialty "${opt.value}"`
    );
    assert(
      html.includes(opt.prescriptionAr),
      `OrdonnanceDocument must render Arabic specialty "${opt.prescriptionAr}" for "${opt.value}"`
    );
  }

  // Verify custom specialty on OrdonnanceDocument is preserved
  const customOrdonnanceHtml = renderToStaticMarkup(
    React.createElement(OrdonnanceDocument, {
      settings: {
        ...initialSettings,
        doctorName: 'Dr. Karim Benali',
        specialty: 'Médecine du Sport',
      },
      prescriptionDate: '2026-11-16',
      items: [],
    })
  );
  assert(
    customOrdonnanceHtml.includes('Médecine du Sport'),
    'OrdonnanceDocument must preserve custom specialty value'
  );
  assert.strictEqual(
    getArabicPrescriptionSpecialty('Médecine du Sport'),
    'Médecine du Sport',
    'Custom specialty must not be overwritten with "طب عام"'
  );
  console.log('   ✔ PASS: OrdonnanceDocument maps all 42 predefined specialties and preserves custom & empty values.');
  passed++;

  console.log('================================================================');
  console.log(`✅ ALL ${passed} MEDICAL SPECIALTY VERIFICATION CHECKS PASSED!`);
  console.log('================================================================');
}

runTests().catch((err) => {
  console.error('❌ Verification failed:', err);
  process.exit(1);
});
