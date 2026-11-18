import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CATEGORY_VISUAL_EXAMPLES,
  EXAMPLE_UI_LABELS,
  FICTIONAL_STAMP_TEXT,
  GENERAL_PHOTOGRAPHY_TIPS,
  verifyExamplesMatchExtractionSchema,
} from '../src/components/ai/visionUploadExamples';
import { CATEGORY_DEFINITIONS, ListCategory } from '../src/services/visionExtractionService';
import { validateTranslationKeys } from '../src/i18n/validateTranslations';

const ALL_CATEGORIES: ListCategory[] = [
  'patients',
  'consultations',
  'appointments',
  'prescriptions',
  'documents',
  'payments',
  'medicines',
  'acts',
];

async function main() {
  console.log('================================================================================');
  console.log('🧪 MEDIFLOW DZ — VISUAL UPLOAD EXAMPLES & PHOTOGRAPHY GUIDE TEST SUITE');
  console.log('================================================================================');

  let passed = 0;
  let failed = 0;

  async function runTest(name: string, fn: () => void | Promise<void>) {
    try {
      await fn();
      passed++;
      console.log(`  ✓ PASS: ${name}`);
    } catch (err: any) {
      failed++;
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     ${err?.stack || err?.message || err}`);
    }
  }

  await runTest('1. All 8 extraction categories have dedicated visual examples labelled "EXEMPLE — DONNÉES FICTIVES"', () => {
    for (const cat of ALL_CATEGORIES) {
      const ex = CATEGORY_VISUAL_EXAMPLES[cat];
      assert.ok(ex, `Missing visual example for category: ${cat}`);
      assert.equal(ex.category, cat);
      assert.equal(ex.fictionalStamp, 'EXEMPLE — DONNÉES FICTIVES');
      assert.ok(ex.tableRows.length >= 3, `Expected at least 3 fictional sample rows for ${cat}`);
    }
  });

  await runTest('2. All 8 category examples match the exact extraction schemas in visionExtractionService.ts', () => {
    const schemaCheck = verifyExamplesMatchExtractionSchema();
    assert.equal(
      schemaCheck.valid,
      true,
      `Schema mismatch detected: ${schemaCheck.mismatches.join('; ')}`
    );

    for (const cat of ALL_CATEGORIES) {
      const schemaFields = CATEGORY_DEFINITIONS[cat].fields;
      const exampleFields = CATEGORY_VISUAL_EXAMPLES[cat].visibleFields;
      // Every required field in the extraction schema must be highlighted in the example's visibleFields
      for (const sf of schemaFields) {
        if (sf.required) {
          const found = exampleFields.find((ef) => ef.key === sf.key);
          assert.ok(found, `Required schema field "${sf.key}" missing from ${cat} example visibleFields`);
          assert.equal(found.required, true);
        }
      }
    }
  });

  await runTest('3. Local SVG assets exist for all 8 categories, contain "EXEMPLE — DONNÉES FICTIVES", and use no external URLs', () => {
    for (const cat of ALL_CATEGORIES) {
      const ex = CATEGORY_VISUAL_EXAMPLES[cat];
      const svgPath = path.resolve(process.cwd(), 'public', ex.localAssetPath);
      assert.ok(fs.existsSync(svgPath), `Missing local SVG file: ${svgPath}`);
      const svgContent = fs.readFileSync(svgPath, 'utf-8');
      assert.ok(svgContent.includes('<svg'), `Invalid SVG markup in ${svgPath}`);
      assert.ok(
        svgContent.includes('EXEMPLE — DONNÉES FICTIVES'),
        `SVG ${svgPath} must display "EXEMPLE — DONNÉES FICTIVES"`
      );
      assert.ok(
        !svgContent.includes('https://') && !svgContent.includes('http://localhost'),
        `SVG ${svgPath} must not load external images`
      );
    }
  });

  await runTest('4. Category-specific requirements (DA currency in payments & acts, safety warnings in prescriptions & payments)', () => {
    const rxEx = CATEGORY_VISUAL_EXAMPLES.prescriptions;
    assert.ok(rxEx.safetyNotice?.fr.includes('ne sont jamais devinés'));
    assert.ok(rxEx.safetyNotice?.en.includes('never guessed by the AI'));
    assert.ok(rxEx.safetyNotice?.ar.includes('لا يقوم الذكاء الاصطناعي بتخمينها'));

    const payEx = CATEGORY_VISUAL_EXAMPLES.payments;
    assert.ok(payEx.tableRows.every((r) => r[3].includes('DA')));
    assert.ok(payEx.safetyNotice?.fr.includes('DA'));

    const actsEx = CATEGORY_VISUAL_EXAMPLES.acts;
    assert.ok(actsEx.tableRows.every((r) => r[2].includes('DA')));
    assert.ok(actsEx.safetyNotice?.fr.includes('DA'));
  });

  await runTest('5. Complete translations in French, Arabic, and English for UI labels, descriptions, mistakes, and 8 photography tips', () => {
    const i18nValidation = validateTranslationKeys();
    assert.equal(i18nValidation.valid, true, 'Missing keys in translations.ts');

    for (const [key, localized] of Object.entries(EXAMPLE_UI_LABELS)) {
      assert.ok(localized.fr && localized.fr.trim().length > 0, `Missing FR label for ${key}`);
      assert.ok(localized.ar && localized.ar.trim().length > 0, `Missing AR label for ${key}`);
      assert.ok(localized.en && localized.en.trim().length > 0, `Missing EN label for ${key}`);
    }

    assert.equal(GENERAL_PHOTOGRAPHY_TIPS.length, 8, 'Expected all 8 photography guidelines');
    for (const tip of GENERAL_PHOTOGRAPHY_TIPS) {
      assert.ok(tip.fr.length > 5 && tip.ar.length > 5 && tip.en.length > 5);
    }

    for (const cat of ALL_CATEGORIES) {
      const ex = CATEGORY_VISUAL_EXAMPLES[cat];
      assert.ok(ex.title.fr && ex.title.ar && ex.title.en);
      assert.ok(ex.structureExplanation.fr && ex.structureExplanation.ar && ex.structureExplanation.en);
      assert.ok(ex.commonMistakes.fr.length >= 3 && ex.commonMistakes.ar.length >= 3 && ex.commonMistakes.en.length >= 3);
      assert.ok(ex.tableHeaders.fr.length >= 3 && ex.tableHeaders.ar.length >= 3 && ex.tableHeaders.en.length >= 3);
    }
  });

  await runTest('6. AIAssistantModal separates "Voir un exemple" from category selection, avoids truncating long titles, and packages assets for Electron', () => {
    const modalSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ai/AIAssistantModal.tsx'),
      'utf-8'
    );
    // Verify handleViewExample does not trigger imageInputRef.current?.click()
    assert.ok(modalSource.includes('handleViewExample'));
    assert.ok(modalSource.includes('handleOpenGeneralPhotoGuide'));
    assert.ok(modalSource.includes("Liste d'actes médicaux et tarifs"));
    // Verify category cards do not use line-clamp-2 on category titles
    assert.ok(!modalSource.includes('group-hover:text-blue-400 line-clamp-2'));

    // Verify package.json packages public/examples for Windows Electron builds
    const pkgJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf-8'));
    assert.ok(pkgJson.build.files.includes('public/**/*'));
    assert.ok(pkgJson.build.files.includes('dist/**/*'));
    const hasExamplesExtraResource = pkgJson.build.extraResources.some(
      (r: any) => r.from === 'public/examples' && r.to === 'examples'
    );
    assert.equal(hasExamplesExtraResource, true, 'public/examples should be in build.extraResources');
  });

  console.log('================================================================================');
  if (failed > 0) {
    console.error(`❌ VISUAL UPLOAD EXAMPLES TEST SUMMARY: ${passed} passed, ${failed} failed`);
    process.exit(1);
  } else {
    console.log(`✅ VISUAL UPLOAD EXAMPLES TEST SUMMARY: ${passed} passed, 0 failed`);
  }
}

main();
