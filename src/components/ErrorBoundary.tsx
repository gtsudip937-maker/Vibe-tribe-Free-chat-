import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('VIBE TRIBE ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0A1A] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl bg-[#141028] border border-white/10 p-6 text-center space-y-4">
            <img
              src="/app-icon.png"
              alt="VIBE TRIBE"
              className="w-14 h-14 rounded-2xl mx-auto object-cover ring-1 ring-white/15"
            />
            <h1 className="font-display text-xl font-bold">Something went wrong</h1>
            <p className="text-xs text-slate-300 break-words leading-relaxed">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] text-sm font-semibold text-white"
            >
              Reload VIBE TRIBE
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
