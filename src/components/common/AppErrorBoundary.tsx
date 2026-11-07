import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  error: Error | null;
}

export class AppErrorBoundary extends React.Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[TechDesk application error]', error);
    console.error('[TechDesk component stack]', info.componentStack);
  }

  override render() {
    if (this.state.error) {
      const isArabic =
        document.documentElement.lang === 'ar';

      return (
        <div
          dir={isArabic ? 'rtl' : 'ltr'}
          style={{
            minHeight: '100vh',
            padding: 32,
            background: '#f8fafc',
            color: '#0f172a',
            fontFamily: 'sans-serif',
          }}
          role="alert"
        >
          <h1 style={{ fontSize: 22, fontWeight: 700 }}>
            {isArabic
              ? 'حدث خطأ في التطبيق'
              : 'Erreur de l’application'}
          </h1>

          <p style={{ marginTop: 12 }}>
            {isArabic
              ? 'تعذر عرض الواجهة. تفاصيل الخطأ أدناه.'
              : "L’interface n’a pas pu être affichée. Voici les détails de l’erreur."}
          </p>

          <pre
            style={{
              marginTop: 20,
              padding: 16,
              background: '#fff',
              border: '1px solid #fecaca',
              borderRadius: 8,
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
            }}
          >
            {this.state.error.message}
          </pre>

          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 20,
              padding: '10px 16px',
              background: '#2563eb',
              color: '#fff',
              borderRadius: 8,
              cursor: 'pointer',
            }}
          >
            {isArabic
              ? 'إعادة تحميل التطبيق'
              : "Recharger l’application"}
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
