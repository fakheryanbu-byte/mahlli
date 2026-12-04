import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackMessage?: string;
  reloadLabel?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('UI ErrorBoundary caught an error:', error, info.componentStack);
  }

  private handleReload = () => {
    this.setState({ hasError: false });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isEn =
      typeof document !== 'undefined' && document.documentElement.lang === 'en';
    const title =
      this.props.fallbackTitle ??
      (isEn ? 'Unable to display this screen right now' : 'تعذر عرض الشاشة حالياً');
    const message =
      this.props.fallbackMessage ??
      (isEn
        ? 'Your check-in data is safely saved. Please tap below to reload your card.'
        : 'بياناتك محفوظة بأمان. اضغط على الزر أدناه لإعادة تحميل البطاقة.');
    const reloadLabel =
      this.props.reloadLabel ?? (isEn ? 'Reload Card' : 'إعادة تحميل البطاقة');

    return (
      <div className="mx-auto my-8 max-w-md rounded-3xl border border-[#C58B6D]/40 bg-[#FAF7F2] p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
        <h2 className="m-0 text-lg font-bold text-[#2C2C2C]">{title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-[#685F58]">{message}</p>
        <button
          type="button"
          onClick={this.handleReload}
          className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-2xl bg-[#2C2C2C] px-5 py-2.5 text-sm font-bold text-[#FAF7F2] transition-colors hover:bg-[#2C2C2C]/90"
        >
          {reloadLabel}
        </button>
      </div>
    );
  }
}
