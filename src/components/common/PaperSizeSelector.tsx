import React from 'react';
import { Check } from 'lucide-react';
import { PaperSize } from '../../types';
import { useTranslation } from '../../i18n/LanguageContext';
import { PAPER_FORMAT_SPECS } from '../../utils/printLayout';

interface PaperSizeSelectorProps {
  label: string;
  description?: string;
  value: PaperSize;
  recommendedSize?: PaperSize;
  onChange: (size: PaperSize) => void;
  compact?: boolean;
  disabled?: boolean;
  testIdPrefix?: string;
}

export const PaperSizeSelector: React.FC<PaperSizeSelectorProps> = ({
  label,
  description,
  value,
  recommendedSize,
  onChange,
  compact = false,
  disabled = false,
  testIdPrefix,
}) => {
  const { t, dir } = useTranslation();

  const options: PaperSize[] = recommendedSize === 'A4' ? ['A4', 'A5'] : ['A5', 'A4'];

  return (
    <div dir={dir} className="space-y-2">
      <div>
        <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
          {label}
        </span>
        {description && (
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {description}
          </p>
        )}
      </div>

      <div
        role="radiogroup"
        aria-label={label}
        className="grid grid-cols-1 sm:grid-cols-2 gap-3"
      >
        {options.map((size) => {
          const isSelected = value === size;
          const isRecommended = recommendedSize === size;
          const spec = PAPER_FORMAT_SPECS[size];

          return (
            <button
              key={size}
              type="button"
              role="radio"
              aria-checked={isSelected}
              disabled={disabled}
              data-testid={testIdPrefix ? `${testIdPrefix}-${size}` : undefined}
              onClick={() => !disabled && onChange(size)}
              className={`group relative flex items-center gap-3.5 text-start rounded-xl border transition-all ${
                disabled ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
              } ${
                compact ? 'p-3' : 'p-3.5'
              } ${
                isSelected
                  ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35 ring-1 ring-blue-500/30 shadow-xs'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 hover:border-blue-300 dark:hover:border-blue-700 hover:bg-white dark:hover:bg-slate-800'
              }`}
            >
              {/* Proportional visual paper sheet icon */}
              <div className="shrink-0 w-11 h-12 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center">
                <div
                  className={`rounded-[2px] border flex flex-col justify-between p-1 transition-colors ${
                    size === 'A4' ? 'w-6 h-8.5' : 'w-4.5 h-6.5'
                  } ${
                    isSelected
                      ? 'border-blue-600 bg-blue-50/80 dark:bg-blue-900/40'
                      : 'border-slate-400 dark:border-slate-500 bg-slate-50 dark:bg-slate-800'
                  }`}
                >
                  <div
                    className={`h-0.5 w-full rounded-full ${
                      isSelected ? 'bg-blue-600' : 'bg-slate-400 dark:bg-slate-500'
                    }`}
                  />
                  <div className="space-y-0.5">
                    <div className="h-[1.5px] w-full bg-slate-300 dark:bg-slate-600" />
                    <div className="h-[1.5px] w-3/4 bg-slate-300 dark:bg-slate-600" />
                  </div>
                </div>
              </div>

              {/* Format label, dimensions & recommendation badge */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center flex-wrap gap-1.5">
                  <span
                    className={`text-sm font-bold ${
                      isSelected
                        ? 'text-blue-700 dark:text-blue-300'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    {size === 'A4'
                      ? t('printFormat.formatA4Title', 'Format A4')
                      : t('printFormat.formatA5Title', 'Format A5')}
                  </span>
                  {isRecommended && (
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      {t('printFormat.defaultBadge', 'Par défaut')}
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5" dir="ltr">
                  {spec.dimensionsLabel}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {size === 'A4'
                    ? t('printFormat.formatA4Hint', 'Grand format complet (standard bureau)')
                    : t('printFormat.formatA5Hint', 'Demi-feuillet compact médical')}
                </div>
              </div>

              {/* Selection checkmark */}
              <div
                className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center border transition-colors ${
                  isSelected
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                }`}
              >
                {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
