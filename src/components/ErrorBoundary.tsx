import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Something went wrong while rendering StylerBox.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('StylerBox ErrorBoundary caught:', error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: 24,
          background: 'var(--bg)',
          color: 'var(--ink)',
        }}
      >
        <div
          className="card card-pad stack-md"
          style={{ maxWidth: 420, textAlign: 'center' }}
        >
          <h1 className="page-title" style={{ fontSize: 30 }}>
            Something tripped up
          </h1>
          <p className="text-sm secondary" style={{ margin: 0 }}>
            {this.state.message}
          </p>
          <p className="text-xs muted" style={{ margin: 0 }}>
            Your wardrobe data is still safe on this device.
          </p>
          <button
            className="btn btn-primary"
            style={{ alignSelf: 'center' }}
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={15} /> Reload App
          </button>
        </div>
      </div>
    );
  }
}
