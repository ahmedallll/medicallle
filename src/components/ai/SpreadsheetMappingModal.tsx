import React, { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  X,
  AlertTriangle,
  ShieldCheck,
  Check,
  EyeOff,
  Table as TableIcon,
} from 'lucide-react';
import {
  CATEGORY_DEFINITIONS,
  ListCategory,
} from '../../services/visionExtractionService';
import {
  ParsedWorkbookContext,
  SpreadsheetExtractionService,
} from '../../services/spreadsheetExtractionService';

interface SpreadsheetMappingModalProps {
  context: ParsedWorkbookContext;
  language: string;
  onCancel: () => void;
  onConfirm: (params: {
    sheetName: string;
    headerRowNumber: number;
    category: ListCategory;
    columnMapping: Record<number, string | null>;
  }) => void;
}

const UI_COPY = {
  fr: {
    title: 'Configuration de l’import Excel (100 % Local)',
    localBadge: 'Local uniquement — aucune donnée envoyée vers l’IA ou le cloud',
    sheetLabel: 'Feuille',
    hiddenTag: 'masquée',
    headerRowLabel: 'Ligne d’en-tête',
    categoryLabel: 'Catégorie MediFlow',
    ambiguousCategoryWarn: 'Plusieurs catégories possibles pour cette feuille. Veuillez confirmer la bonne catégorie.',
    ambiguousColWarn: 'Certaines colonnes sont ambiguës ou mappées en double. Vérifiez les sélections surlignées.',
    formulaWarn: (n: number) => `${n} cellule(s) de formule sans valeur en cache seront signalées à vérifier.`,
    hiddenSheetsWarn: (names: string) => `Feuille(s) masquée(s) ignorée(s) automatiquement : ${names}.`,
    colHeader: 'Colonne source',
    samplesHeader: 'Exemples',
    targetHeader: 'Champ MediFlow',
    ignoreOpt: '— Ignorer (conserver comme preuve) —',
    nonEmptyInfo: (n: number, empty: number) =>
      `${n} ligne(s) de données non vides détectées • ${empty} ligne(s) vide(s) ignorée(s)`,
    cancel: 'Annuler',
    extract: 'Analyser localement et vérifier',
    duplicateMappingError: 'Un même champ MediFlow est attribué à plusieurs colonnes. Corrigez les doublons avant de continuer.',
  },
  ar: {
    title: 'إعداد استيراد Excel (محلي 100%)',
    localBadge: 'محلي فقط — لا يتم إرسال أي بيانات إلى الذكاء الاصطناعي أو السحابة',
    sheetLabel: 'ورقة العمل',
    hiddenTag: 'مخفية',
    headerRowLabel: 'صف العناوين',
    categoryLabel: 'فئة MediFlow',
    ambiguousCategoryWarn: 'تتوافق هذه الورقة مع عدة فئات محتملة. يرجى تأكيد الفئة الصحيحة.',
    ambiguousColWarn: 'بعض الأعمدة ملتبسة أو مربوطة مرتين. يرجى مراجعة الاختيارات المحددة.',
    formulaWarn: (n: number) => `${n} خلية معادلة بدون قيمة مخبأة سيتم تمييزها للمراجعة.`,
    hiddenSheetsWarn: (names: string) => `تم تجاهل الأوراق المخفية تلقائياً: ${names}.`,
    colHeader: 'العمود المصدر',
    samplesHeader: 'أمثلة',
    targetHeader: 'حقل MediFlow',
    ignoreOpt: '— تجاهل (مع حفظ القيمة الأصلية) —',
    nonEmptyInfo: (n: number, empty: number) =>
      `${n} صف بيانات غير فارغ • تم تجاهل ${empty} صف فارغ`,
    cancel: 'إلغاء',
    extract: 'تحليل محلي ومراجعة الصفوف',
    duplicateMappingError: 'تم ربط نفس الحقل بأكثر من عمود. يرجى تصحيح التكرار قبل المتابعة.',
  },
  en: {
    title: 'Excel Import Mapping (100% Local)',
    localBadge: 'Local only — zero data sent to AI or cloud',
    sheetLabel: 'Worksheet',
    hiddenTag: 'hidden',
    headerRowLabel: 'Header row',
    categoryLabel: 'MediFlow category',
    ambiguousCategoryWarn: 'Multiple categories match this sheet. Please confirm the exact category.',
    ambiguousColWarn: 'Some columns are ambiguous or mapped twice. Please review highlighted dropdowns.',
    formulaWarn: (n: number) => `${n} formula cell(s) without cached values will be flagged for review.`,
    hiddenSheetsWarn: (names: string) => `Hidden sheet(s) skipped automatically: ${names}.`,
    colHeader: 'Source column',
    samplesHeader: 'Sample values',
    targetHeader: 'MediFlow field',
    ignoreOpt: '— Ignore (keep as evidence) —',
    nonEmptyInfo: (n: number, empty: number) =>
      `${n} non-empty data row(s) detected • ${empty} empty row(s) skipped`,
    cancel: 'Cancel',
    extract: 'Parse locally & review rows',
    duplicateMappingError: 'The same MediFlow field is mapped to multiple columns. Fix duplicates before continuing.',
  },
};

export const SpreadsheetMappingModal: React.FC<SpreadsheetMappingModalProps> = ({
  context,
  language,
  onCancel,
  onConfirm,
}) => {
  const langKey = language === 'ar' ? 'ar' : language === 'en' ? 'en' : 'fr';
  const copy = UI_COPY[langKey];

  const initialVisibleSheet = useMemo(
    () => context.sheets.find((s) => !s.hidden) || context.sheets[0],
    [context.sheets]
  );

  const [sheetName, setSheetName] = useState<string>(initialVisibleSheet.name);
  const [headerRowNumber, setHeaderRowNumber] = useState<number>(initialVisibleSheet.suggestedHeaderRow || 1);
  const [categoryOverride, setCategoryOverride] = useState<ListCategory | undefined>(
    initialVisibleSheet.suggestedCategory || undefined
  );
  const [manualMap, setManualMap] = useState<Record<number, string | null> | null>(null);

  const preview = useMemo(
    () => SpreadsheetExtractionService.getSheetPreview(context, sheetName, headerRowNumber, categoryOverride),
    [context, sheetName, headerRowNumber, categoryOverride]
  );

  const effectiveMapping: Record<number, string | null> = useMemo(() => {
    if (manualMap) return manualMap;
    const auto: Record<number, string | null> = {};
    preview.columns.forEach((col) => {
      auto[col.colIndex] = col.mappedField;
    });
    return auto;
  }, [manualMap, preview.columns]);

  const duplicateFields = useMemo(() => {
    const counts = new Map<string, number>();
    Object.values(effectiveMapping).forEach((val) => {
      if (val) counts.set(val, (counts.get(val) || 0) + 1);
    });
    return new Set(Array.from(counts.entries()).filter(([, c]) => c > 1).map(([k]) => k));
  }, [effectiveMapping]);

  const hasAmbiguity = preview.columns.some((c) => c.ambiguous && !manualMap);
  const schemaFields = CATEGORY_DEFINITIONS[preview.category].fields;

  const handleSheetChange = (nextSheet: string) => {
    const info = context.sheets.find((s) => s.name === nextSheet);
    setSheetName(nextSheet);
    setHeaderRowNumber(info?.suggestedHeaderRow || 1);
    setCategoryOverride(info?.suggestedCategory || undefined);
    setManualMap(null);
  };

  const handleHeaderRowChange = (nextRow: number) => {
    setHeaderRowNumber(Math.max(1, nextRow));
    setManualMap(null);
  };

  const handleCategoryChange = (nextCat: ListCategory) => {
    setCategoryOverride(nextCat);
    setManualMap(null);
  };

  const handleColumnChange = (colIndex: number, targetKey: string) => {
    setManualMap((prev) => {
      const base = prev ? { ...prev } : { ...effectiveMapping };
      base[colIndex] = targetKey || null;
      return base;
    });
  };

  return (
    <div className="absolute inset-0 z-50 bg-slate-900/60 backdrop-blur-xs p-3 sm:p-6 flex items-center justify-center animate-in fade-in duration-150">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-emerald-50/70 dark:bg-emerald-950/30">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                {copy.title}
              </h3>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 truncate">
                  {context.fileName}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200 text-[10px] font-bold">
                  <ShieldCheck className="w-3 h-3" />
                  {copy.localBadge}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Controls */}
        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{copy.sheetLabel}</span>
              <select
                value={sheetName}
                onChange={(e) => handleSheetChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
              >
                {context.sheets.map((s) => (
                  <option key={s.name} value={s.name}>
                    {s.name} {s.hidden ? `(${copy.hiddenTag})` : ''} — {s.nonEmptyRowCount}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{copy.headerRowLabel}</span>
              <input
                type="number"
                min={1}
                max={Math.max(1, context.sheets.find((s) => s.name === sheetName)?.rowCount || 50)}
                value={headerRowNumber}
                onChange={(e) => handleHeaderRowChange(parseInt(e.target.value || '1', 10))}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{copy.categoryLabel}</span>
              <select
                value={preview.category}
                onChange={(e) => handleCategoryChange(e.target.value as ListCategory)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold"
              >
                {(Object.keys(CATEGORY_DEFINITIONS) as ListCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {langKey === 'ar' ? CATEGORY_DEFINITIONS[cat].labelAr : CATEGORY_DEFINITIONS[cat].labelFr}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Warnings */}
          {context.hiddenSheets.length > 0 && (
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 text-xs flex items-center gap-2">
              <EyeOff className="w-4 h-4 shrink-0 text-slate-500" />
              <span>{copy.hiddenSheetsWarn(context.hiddenSheets.join(', '))}</span>
            </div>
          )}
          {preview.categoryAmbiguous && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>{copy.ambiguousCategoryWarn}</span>
            </div>
          )}
          {preview.formulaMissingCacheCount > 0 && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
              <span>{copy.formulaWarn(preview.formulaMissingCacheCount)}</span>
            </div>
          )}
          {(hasAmbiguity || duplicateFields.size > 0) && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{duplicateFields.size > 0 ? copy.duplicateMappingError : copy.ambiguousColWarn}</span>
            </div>
          )}

          {/* Column mapping table */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <table className="w-full text-start text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="p-2.5 text-start w-1/4">{copy.colHeader}</th>
                  <th className="p-2.5 text-start w-5/12">{copy.samplesHeader}</th>
                  <th className="p-2.5 text-start w-1/3">{copy.targetHeader}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {preview.columns.map((col) => {
                  const assigned = effectiveMapping[col.colIndex] || '';
                  const isDup = Boolean(assigned && duplicateFields.has(assigned));
                  const isWarn = isDup || (col.ambiguous && !manualMap);
                  return (
                    <tr key={col.colIndex} className={isWarn ? 'bg-amber-50/50 dark:bg-amber-950/20' : ''}>
                      <td className="p-2.5 align-top">
                        <div className="flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-mono font-bold">
                            {col.excelColLetter}
                          </span>
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {col.headerText || '—'}
                          </span>
                        </div>
                      </td>
                      <td className="p-2.5 align-top">
                        <div className="flex flex-wrap gap-1">
                          {col.sampleValues.length > 0 ? (
                            col.sampleValues.map((sv, i) => (
                              <span
                                key={i}
                                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-mono truncate max-w-[180px]"
                              >
                                {sv}
                              </span>
                            ))
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">—</span>
                          )}
                        </div>
                      </td>
                      <td className="p-2.5 align-top">
                        <select
                          value={assigned}
                          onChange={(e) => handleColumnChange(col.colIndex, e.target.value)}
                          className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
                            isWarn
                              ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                              : assigned
                              ? 'border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          <option value="">{copy.ignoreOpt}</option>
                          {schemaFields.map((f) => (
                            <option key={f.key} value={f.key}>
                              {langKey === 'ar' ? f.labelAr : f.labelFr}
                              {f.required ? ' *' : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <TableIcon className="w-3.5 h-3.5" />
            <span>{copy.nonEmptyInfo(preview.totalNonEmptyRows, preview.skippedEmptyRows)}</span>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50 dark:bg-slate-950">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
          >
            {copy.cancel}
          </button>
          <button
            type="button"
            disabled={duplicateFields.size > 0 || preview.totalNonEmptyRows === 0}
            onClick={() =>
              onConfirm({
                sheetName: preview.sheetName,
                headerRowNumber: preview.headerRowNumber,
                category: preview.category,
                columnMapping: effectiveMapping,
              })
            }
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold shadow-md flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>{copy.extract}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
