import React from 'react';
import { useTranslation } from '../../i18n/LanguageContext';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

function WorkspaceErrorFallback({
  error,
}: {
  error: Error;
}) {
  // Use a context-independent approach for the error fallback to prevent cascading failures
  const lang = document.documentElement.lang || 'fr';
  const isAr = lang === 'ar';
  const dir = isAr ? 'rtl' : 'ltr';

  const labels = {
    title: isAr ? 'خطأ' : 'Erreur',
    message: isAr 
      ? 'تعذر عرض هذا القسم. يرجى إعادة تحميل التطبيق.' 
      : "Cette section n'a pas pu être affichée. Rechargez l'application.",
    details: isAr ? 'التفاصيل التقنية' : 'Détails techniques',
    reload: isAr ? 'إعادة تحميل التطبيق' : "Recharger l'application"
  };

  return (
    <div
      dir={dir}
      role="alert"
      className="m-6 min-h-0 flex-1 overflow-auto rounded-xl border border-rose-200 bg-white p-6 text-slate-900 shadow-lg"
    >
      <h2 className="text-lg font-bold text-rose-700">
        {labels.title}
      </h2>

      <p className="mt-2 text-sm">
        {labels.message}
      </p>

      <details className="mt-4 text-xs">
        <summary className="cursor-pointer font-semibold opacity-70 hover:opacity-100">
          {labels.details}
        </summary>
        <pre className="mt-2 whitespace-pre-wrap break-words text-rose-700 font-mono bg-rose-50/50 p-3 rounded-lg border border-rose-100">
          {error.message}
        </pre>
      </details>

      <button
        type="button"
        onClick={() => window.location.reload()}
        className="mt-6 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-500/20 transition-all active:scale-95 cursor-pointer"
      >
        {labels.reload}
      </button>
    </div>
  );
}

export class WorkspaceErrorBoundary extends React.Component<Props, State> {
  override state: State = { error: null };

  // @ts-ignore
  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(
      '[TechDesk workspace render error]',
      error,
      info.componentStack
    );
  }

  override render() {
    if (this.state.error) {
      return <WorkspaceErrorFallback error={this.state.error} />;
    }

    return this.props.children;
  }
}
