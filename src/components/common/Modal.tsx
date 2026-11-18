import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { shortcutRegistry } from '../../services/shortcutRegistry';
import { useTranslation } from '../../i18n/LanguageContext';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = '2xl',
}) => {
  const { t, dir } = useTranslation();

  useEffect(() => {
    if (!isOpen) return;

    // Push modal context into shortcut registry to isolate keyboard actions
    const unregisterModal = shortcutRegistry.pushModalContext();

    // Register Escape key specifically for modal context
    const unregisterEscape = shortcutRegistry.register({
      id: `modal-escape-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      key: 'Escape',
      label: t('common.closeDialog'),
      category: 'general',
      context: 'modal',
      allowInInput: true,
      action: () => onClose(),
    });

    return () => {
      unregisterEscape();
      unregisterModal();
    };
  }, [isOpen, onClose, t]);

  if (!isOpen) return null;

  const maxWidthClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '3xl': 'max-w-3xl',
    '4xl': 'max-w-4xl',
  }[maxWidth];

  return (
    <div dir={dir} className="fixed inset-0 z-[100] flex items-center justify-center pt-16 pb-6 px-4 bg-slate-900/60 dark:bg-black/80 backdrop-blur-xs overflow-y-auto animate-fade-in">
      <div
        className={`w-full ${maxWidthClasses} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col max-h-[90vh] my-auto`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-slate-50/90 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {subtitle}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            title={t('common.close')}
            aria-label={t('common.close')}
            className="p-1 rounded text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};
