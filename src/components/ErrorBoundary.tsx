import React from 'react';
import { RLAND_LOGO } from '../constants/logo';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    const raw = error.message || 'An unexpected error occurred.';
    let msg = raw;
    try {
      const parsed = JSON.parse(raw) as { error?: unknown; operationType?: unknown };
      if (parsed && typeof parsed.error === 'string') {
        msg = `Database access error (${typeof parsed.operationType === 'string' ? parsed.operationType : 'operation'}): ${parsed.error}`;
      }
    } catch {
      if (raw.includes('authInfo') || raw.includes('providerInfo')) {
        msg = 'Database access error. Please reload and sign in again.';
      }
    }
    return { hasError: true, message: msg };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('R.LAND ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[var(--rl-bg)] text-[var(--rl-ink)]">
          <div className="rl-card max-w-md w-full p-6 text-center space-y-4">
            <img
              src={RLAND_LOGO}
              alt="R.LAND logo"
              className="w-14 h-14 mx-auto object-contain"
            />
            <h1 className="text-xl font-extrabold">Something went wrong</h1>
            <p className="text-sm text-[var(--rl-mut)] break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-[10px] bg-[var(--rl-steel)] text-white font-semibold text-sm hover:bg-[var(--rl-navy)] transition-colors cursor-pointer"
            >
              Reload R.LAND
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
