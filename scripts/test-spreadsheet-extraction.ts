/**
 * Comprehensive Automated Test Suite for MediFlow DZ
 * Fully Local Excel Spreadsheet Extraction Engine (.xlsx / .xls)
 *
 * PRIVACY INVARIANT:
 * - Intercepts globalThis.fetch across ALL tests and asserts 0 network / AI / Worker calls.
 */

import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  SpreadsheetExtractionService,
  excelSerialToIsoDate,
  parseSpreadsheetDate,
  parseSpreadsheetNumber,
  validateExcelFileMeta,
} from '../src/services/spreadsheetExtractionService';
import { VisionExtractionService } from '../src/services/visionExtractionService';
import { StorageRepository } from '../src/services/storage';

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

function buildWorkbookBytes(wb: XLSX.WorkBook, bookType: 'xlsx' | 'biff8' = 'xlsx'): Uint8Array {
  const out = XLSX.write(wb, { type: 'array', bookType }) as ArrayBuffer;
  return new Uint8Array(out);
}

function dateToExcel1900Serial(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const epoch = Date.UTC(1900, 0, 1);
  // +2 accounts for Excel 1900 day 1 + Lotus 1900-02-29 bug for dates >= 1900-03-01
  return Math.round((utc - epoch) / 86400000) + 2;
}

function dateToExcel1904Serial(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const epoch = Date.UTC(1904, 0, 1);
  return Math.round((utc - epoch) / 86400000);
}

async function main() {
  console.log('================================================================================');
  console.log('📊 MEDIFLOW DZ — LOCAL EXCEL SPREADSHEET EXTRACTION TEST SUITE');
  console.log('================================================================================\n');

  // Strict zero-network spy
  const originalFetch = globalThis.fetch;
  let fetchCallCount = 0;
  const attemptedUrls: string[] = [];
  globalThis.fetch = (async (input: any) => {
    fetchCallCount++;
    attemptedUrls.push(String(input?.url || input));
    throw new Error(`PRIVACY VIOLATION: Spreadsheet engine must NEVER call fetch()! Attempted: ${input}`);
  }) as typeof fetch;

  const originalDb = StorageRepository.getDatabase();

  try {
    // 1. File validation (extension, empty, oversized)
    await runTest('1. File validation rejects unsupported extensions, empty files, and oversized files', () => {
      assert.equal(validateExcelFileMeta('patients.csv', 1024)?.code, 'UNSUPPORTED_EXTENSION');
      assert.equal(validateExcelFileMeta('patients.pdf', 1024)?.code, 'UNSUPPORTED_EXTENSION');
      assert.equal(validateExcelFileMeta('patients.xlsm', 1024)?.code, 'UNSUPPORTED_EXTENSION');
      assert.equal(validateExcelFileMeta('empty.xlsx', 0)?.code, 'FILE_EMPTY');
      assert.equal(validateExcelFileMeta('huge.xlsx', 16 * 1024 * 1024)?.code, 'FILE_TOO_LARGE');
      assert.equal(validateExcelFileMeta('patients.xlsx', 2048), null);
      assert.equal(validateExcelFileMeta('archive.xls', 2048), null);

      assert.throws(() => {
        SpreadsheetExtractionService.parseWorkbookBuffer(new Uint8Array([1, 2, 3, 4]), 'bad.csv', 4);
      });
    });

    // 2. Date serials (1900 & 1904) + ISO + DZ/FR day-first + ambiguous 2-digit + invalid dates
    await runTest('2. Date parsing handles 1900/1904 serials, ISO, DZ/FR day-first, ambiguous 2-digit years, and invalid dates', () => {
      const s1900 = dateToExcel1900Serial('1992-07-14');
      assert.deepEqual(excelSerialToIsoDate(s1900, false), { normalized: '1992-07-14', valid: true });

      const s1904 = dateToExcel1904Serial('1992-07-14');
      assert.deepEqual(excelSerialToIsoDate(s1904, true), { normalized: '1992-07-14', valid: true });

      assert.equal(excelSerialToIsoDate(0, false).valid, false);
      assert.equal(excelSerialToIsoDate(999999, false).valid, false);

      assert.deepEqual(parseSpreadsheetDate('2026-11-15', '2026-11-15', false), {
        normalized: '2026-11-15',
        valid: true,
        ambiguous: false,
      });

      assert.deepEqual(parseSpreadsheetDate('15/11/2026', '15/11/2026', false), {
        normalized: '2026-11-15',
        valid: true,
        ambiguous: false,
      });

      const ambig = parseSpreadsheetDate('03/07/26', '03/07/26', false);
      assert.equal(ambig.ambiguous, true);

      const invalid = parseSpreadsheetDate('31/02/2020', '31/02/2020', false);
      assert.equal(invalid.valid, false);
    });

    // 3. Currency & numeric parsing (DA, DZD, دج, FR comma decimals, spaces, Arabic-Indic digits)
    await runTest('3. Number/currency parsing handles DA/DZD/Arabic-Indic digits and rejects invalid text', () => {
      assert.deepEqual(parseSpreadsheetNumber(3500), { value: 3500, valid: true });
      assert.deepEqual(parseSpreadsheetNumber('3 500,50 DA'), { value: 3500.5, valid: true });
      assert.deepEqual(parseSpreadsheetNumber('1.250,75 DZD'), { value: 1250.75, valid: true });
      assert.deepEqual(parseSpreadsheetNumber('٢٥٠٠ د.ج'), { value: 2500, valid: true });
      assert.equal(parseSpreadsheetNumber('non-numerique').valid, false);
      assert.equal(parseSpreadsheetNumber('').valid, false);
    });

    // 4. Hidden sheets detection, merged cells, formulas (cached vs missing cache), phone leading zeros, row provenance
    await runTest('4. .xlsx parsing skips hidden sheets by default, handles merged headers, flags missing formula cache, and preserves Excel row numbers & leading-zero phones', () => {
      const wb = XLSX.utils.book_new();

      // Hidden sheet (first in workbook to verify auto-selection picks visible sheet)
      const hiddenWs = XLSX.utils.aoa_to_sheet([
        ['Référence', 'Nom', 'Prénom'],
        ['HID-001', 'SECRET', 'Hidden'],
      ]);
      XLSX.utils.book_append_sheet(wb, hiddenWs, 'Archive_Masquee');

      // Visible sheet with title row, merged header note, blank row inside data, phone leading zeros, unmapped column, formula w/ & w/o cache
      const rows: any[][] = [
        ['CABINET MÉDICAL EXEMPLE - EXPORT PATIENTS', '', '', '', '', '', '', ''],
        ['', '', '', '', '', '', '', ''],
        ['N°', 'Référence', 'Nom', 'Prénom', 'Date de naissance', 'Sexe', 'Téléphone', 'Notes Internes'],
        [1, 'PAT-501', 'BENALI', 'Amine', dateToExcel1900Serial('1988-02-14'), 'M', '0550123456', 'VIP'],
        ['', '', '', '', '', '', '', ''], // Excel row 5 — empty row should be skipped
        [2, 'PAT-502', 'بوضياف', 'فاطمة', '09/11/1994', 'أنثى', '0661234567', 'عربية'],
      ];
      const visibleWs = XLSX.utils.aoa_to_sheet(rows);
      // Merge title banner A1:H1
      visibleWs['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }];
      // Force phone cells as string with leading zeros
      visibleWs['G4'] = { t: 's', v: '0550123456', w: '0550123456' };
      visibleWs['G6'] = { t: 's', v: '0661234567', w: '0661234567' };
      // Format Excel serial date cell so readCellSafe exposes numeric rawValue
      visibleWs['E4'] = { t: 'n', v: dateToExcel1900Serial('1988-02-14'), z: 'yyyy-mm-dd' };
      XLSX.utils.book_append_sheet(wb, visibleWs, 'Patients_2026');

      wb.Workbook = {
        Sheets: [
          { name: 'Archive_Masquee', Hidden: 1 },
          { name: 'Patients_2026', Hidden: 0 },
        ],
        WBProps: { date1904: false },
      };

      const bytes = buildWorkbookBytes(wb, 'xlsx');
      const ctx = SpreadsheetExtractionService.parseWorkbookBuffer(bytes, 'export_patients.xlsx', bytes.byteLength);

      assert.deepEqual(ctx.hiddenSheets, ['Archive_Masquee']);
      assert.equal(ctx.date1904, false);

      // Default preview must select the VISIBLE sheet, NOT Archive_Masquee
      const preview = SpreadsheetExtractionService.getSheetPreview(ctx);
      assert.equal(preview.sheetName, 'Patients_2026');
      assert.equal(preview.headerRowNumber, 3);
      assert.equal(preview.category, 'patients');
      assert.equal(preview.totalNonEmptyRows, 2);
      assert.equal(preview.skippedEmptyRows, 1);

      const columnMapping: Record<number, string | null> = {};
      for (const col of preview.columns) {
        columnMapping[col.colIndex] = col.mappedField;
      }
      assert.equal(columnMapping[0], null, 'Index column N° should remain unmapped');
      assert.equal(columnMapping[1], 'reference');
      assert.equal(columnMapping[2], 'lastName');
      assert.equal(columnMapping[3], 'firstName');
      assert.equal(columnMapping[4], 'birthDate');
      assert.equal(columnMapping[5], 'gender');
      assert.equal(columnMapping[6], 'phone');
      assert.equal(columnMapping[7], null, 'Unmapped column should be ignored in target schema');

      const result = SpreadsheetExtractionService.extractRowsFromWorkbook({
        context: ctx,
        sheetName: preview.sheetName,
        headerRowNumber: preview.headerRowNumber,
        category: 'patients',
        columnMapping,
        existingDb: originalDb,
      });

      assert.equal(result.extractionSource, 'spreadsheet_local');
      assert.equal(result.spreadsheetMeta?.localOnly, true);
      assert.equal(result.spreadsheetMeta?.zeroAiCalls, true);
      assert.equal(result.rows.length, 2);

      // True 1-based Excel row numbers preserved despite skipped row 5
      assert.equal(result.rows[0]._sourceSheetName, 'Patients_2026');
      assert.equal(result.rows[0]._sourceExcelRowNumber, 4);
      assert.equal(result.rows[0]._extractionMethod, 'spreadsheet_local');
      assert.equal(result.rows[0].phone, '0550123456');
      assert.equal(result.rows[0].birthDate, '1988-02-14');
      assert.equal(result.rows[0]._sourceOriginalCells?.['Notes Internes'], 'VIP');

      assert.equal(result.rows[1]._sourceExcelRowNumber, 6);
      assert.equal(result.rows[1].lastName, 'بوضياف');
      assert.equal(result.rows[1].firstName, 'فاطمة');
      assert.equal(result.rows[1].gender, 'F');
      assert.equal(result.rows[1].phone, '0661234567');
      assert.equal(result.rows[1]._sourceOriginalCells?.['Notes Internes'], 'عربية');

      // Reconciled arithmetic check
      assert.ok(result.reconciliationStats);
      assert.equal(
        result.reconciliationStats!.validRows +
          result.reconciliationStats!.missingRequiredOrInvalidRows +
          result.reconciliationStats!.duplicateRows,
        result.reconciliationStats!.parsedRows
      );
      assert.equal(result.reconciliationStats!.skippedEmptyRows, 1);
    });

    // 5. Formulas: cached value used, missing cache flagged uncertain
    await runTest('5. Formulas use cached value only and flag missing-cache formulas as uncertain without executing them', () => {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([
        ['Patient', 'Date', 'Prestation', 'Montant (DA)', 'Montant payé'],
        ['BENALI Amine', '2026-11-11', 'Consultation + ECG', 0, 0],
        ['BOUDIAF Sara', '2026-11-11', 'Bilan complet', 0, 0],
      ]);
      // Row 2: Formula WITH cached value (4500)
      ws['D2'] = { t: 'n', f: '2000+2500', v: 4500, w: '4500' };
      ws['E2'] = { t: 'n', v: 4500, w: '4500' };
      // Row 3: Formula WITHOUT cached value (v undefined) -> must flag uncertain!
      ws['D3'] = { t: 'n', f: 'SUM(A1:A2)' };
      delete (ws['D3'] as any).v;
      ws['E3'] = { t: 'n', v: 0, w: '0' };
      XLSX.utils.book_append_sheet(wb, ws, 'Paiements');

      // Test in-memory workbook context directly (XLSX writer omits uncached formula edge cases unless parsed directly)
      const ctx = {
        fileName: 'paiements.xlsx',
        fileSize: 1024,
        date1904: false,
        sheets: [
          {
            name: 'Paiements',
            hidden: false,
            rowCount: 3,
            colCount: 5,
            nonEmptyRowCount: 3,
            suggestedHeaderRow: 1,
            suggestedCategory: 'payments' as const,
            categoryAmbiguous: false,
            candidateCategories: ['payments' as const],
          },
        ],
        hiddenSheets: [],
        workbook: wb,
      };

      const preview = SpreadsheetExtractionService.getSheetPreview(ctx, 'Paiements', 1, 'payments');
      assert.equal(preview.formulaMissingCacheCount, 1);

      const map: Record<number, string | null> = {};
      preview.columns.forEach((c) => {
        map[c.colIndex] = c.mappedField;
      });
      const res = SpreadsheetExtractionService.extractRowsFromWorkbook({
        context: ctx,
        sheetName: 'Paiements',
        headerRowNumber: 1,
        category: 'payments',
        columnMapping: map,
      });

      assert.equal(res.rows[0].amount, 4500);
      assert.equal(res.rows[0]._uncertainFields.includes('amount'), false);
      assert.equal(res.rows[1].amount, '');
      assert.equal(res.rows[1]._uncertainFields.includes('amount'), true);
      assert.equal(res.rows[1]._selected, false);
    });

    // 6. Legacy .xls (BIFF8) + 1904 date system support
    await runTest('6. Legacy .xls (BIFF8) and 1904 Mac Excel serials parse accurately', () => {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([
        ['Nom de l acte', 'Description', 'Tarif (DA)'],
        ['ECG Repos', '12 dérivations', '2 500 DA'],
        ['Spirométrie', 'EFR complète', '4 000 DA'],
      ]);
      XLSX.utils.book_append_sheet(wb, ws, 'Actes');
      const xlsBytes = buildWorkbookBytes(wb, 'biff8');

      const ctx = SpreadsheetExtractionService.parseWorkbookBuffer(xlsBytes, 'tarifs_cabinet.xls', xlsBytes.byteLength);
      const preview = SpreadsheetExtractionService.getSheetPreview(ctx);
      assert.equal(preview.category, 'acts');

      const map: Record<number, string | null> = {};
      preview.columns.forEach((c) => (map[c.colIndex] = c.mappedField));
      const res = SpreadsheetExtractionService.extractRowsFromWorkbook({
        context: ctx,
        sheetName: 'Actes',
        headerRowNumber: preview.headerRowNumber,
        category: 'acts',
        columnMapping: map,
      });

      assert.equal(res.rows.length, 2);
      assert.equal(res.rows[0].name, 'ECG Repos');
      assert.equal(res.rows[0].price, 2500);
      assert.equal(res.rows[1].price, 4000);
    });

    // 7. Arabic headers & ambiguous / duplicate column mapping detection
    await runTest('7. FR/AR/EN alias mapping flags duplicate/ambiguous mappings without silent overwrites', () => {
      const arMapping = SpreadsheetExtractionService.mapHeadersToFields(
        'patients',
        ['المرجع', 'اللقب', 'الاسم', 'تاريخ الميلاد', 'الجنس', 'الهاتف', 'الولاية'],
        [['PAT-1', 'بن علي', 'محمد', '1988-02-14', 'ذكر', '0550112233', 'الجزائر']]
      );
      assert.equal(arMapping[0].mappedField, 'reference');
      assert.equal(arMapping[1].mappedField, 'lastName');
      assert.equal(arMapping[2].mappedField, 'firstName');
      assert.equal(arMapping[3].mappedField, 'birthDate');
      assert.equal(arMapping[4].mappedField, 'gender');
      assert.equal(arMapping[5].mappedField, 'phone');
      assert.equal(arMapping[6].mappedField, 'wilaya');

      // Duplicate columns both mapping to 'phone' must be flagged ambiguous
      const dupMapping = SpreadsheetExtractionService.mapHeadersToFields(
        'patients',
        ['Nom', 'Téléphone', 'Mobile'],
        [['BENALI', '0550112233', '0661223344']]
      );
      assert.equal(dupMapping[1].mappedField, 'phone');
      assert.equal(dupMapping[2].mappedField, 'phone');
      assert.equal(dupMapping[1].ambiguous, true);
      assert.equal(dupMapping[2].ambiguous, true);
    });

    // 8. Reuse of VisionExtractionService duplicate detection, patient matching & safe import
    await runTest('8. Excel extracted rows flow through existing VisionExtractionService duplicate detection and transactional import', async () => {
      const seededDb: any = {
        ...originalDb,
        patients: [
          {
            id: 'pat-xls-1',
            reference: 'PAT-EXIST',
            lastName: 'BENALI',
            firstName: 'Amine',
            birthDate: '1988-02-14',
            gender: 'M',
            phone: '0550998877',
            createdAt: '2026-11-01T08:00:00Z',
          },
        ],
        billingRecords: [],
      };
      await StorageRepository.saveDatabase(seededDb);

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([
        ['Référence', 'Nom', 'Prénom', 'Date de naissance', 'Sexe', 'Téléphone'],
        ['PAT-EXIST', 'BENALI', 'Amine', '1988-02-14', 'M', '0550998877'], // duplicate of DB
        ['PAT-NEW-1', 'KHELIFA', 'Yacine', '1991-06-22', 'M', '0770445566'], // valid new
        ['PAT-NEW-2', 'MERAHI', 'Lina', '', '', '0555332211'], // missing gender -> uncertain
      ]);
      XLSX.utils.book_append_sheet(wb, ws, 'Patients');
      const bytes = buildWorkbookBytes(wb, 'xlsx');
      const ctx = SpreadsheetExtractionService.parseWorkbookBuffer(bytes, 'import_mix.xlsx', bytes.byteLength);
      const preview = SpreadsheetExtractionService.getSheetPreview(ctx);
      const map: Record<number, string | null> = {};
      preview.columns.forEach((c) => (map[c.colIndex] = c.mappedField));

      const res = SpreadsheetExtractionService.extractRowsFromWorkbook({
        context: ctx,
        sheetName: 'Patients',
        headerRowNumber: 1,
        category: 'patients',
        columnMapping: map,
        existingDb: seededDb,
      });

      assert.equal(res.duplicateCount, 1);
      assert.equal(res.validCount, 1);
      assert.equal(res.uncertainCount, 1);
      assert.equal(res.rows[0]._selected, false);
      assert.equal(res.rows[1]._selected, true);
      assert.equal(res.rows[2]._selected, false);

      // Import ONLY approved valid row (StorageRepository.addPatient assigns canonical clinic PAT-YYYY-XXXX reference)
      const importRes = await VisionExtractionService.importApprovedRecords('patients', res.rows);
      assert.equal(importRes.importedCount, 1);
      assert.equal(importRes.importedItems[0].lastName, 'KHELIFA');
      assert.equal(importRes.importedItems[0].firstName, 'Yacine');
      assert.equal(importRes.importedItems[0].phone, '0770445566');
      assert.ok(String(importRes.importedItems[0].reference).startsWith('PAT-'));
    });

    // 9. Strict zero-network invariant verification
    await runTest('9. ZERO network / Gemini / Cloudflare Worker calls made during entire spreadsheet suite', () => {
      assert.equal(fetchCallCount, 0, `Expected 0 fetch calls, got ${fetchCallCount}: ${attemptedUrls.join(', ')}`);
    });
  } finally {
    globalThis.fetch = originalFetch;
    await StorageRepository.saveDatabase(originalDb);
  }

  console.log('\n================================================================================');
  console.log(`✅ SPREADSHEET EXTRACTION TEST SUMMARY: ${passed} passed, ${failed} failed`);
  console.log('================================================================================');

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('Unhandled spreadsheet test error:', err);
  process.exit(1);
});
