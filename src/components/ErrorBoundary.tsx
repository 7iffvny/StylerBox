import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Bug, RefreshCw } from 'lucide-react';
import { canReportBugs } from '../lib/bugReport';
import { reportCrash } from '../lib/selfReport';
import { ReportBugModal } from './ReportBugModal';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  reporting: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false, message: '', reporting: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      message: error?.message || 'Something went wrong while rendering StylerBox.',
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('StylerBox ErrorBoundary caught:', error, info);
    void reportCrash(error, 'Crash screen');
  }

  override render() {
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
          {canReportBugs() && (
            <button
              className="btn btn-ghost btn-sm"
              style={{ alignSelf: 'center' }}
              onClick={() => this.setState({ reporting: true })}
            >
              <Bug size={15} /> Report this
            </button>
          )}
        </div>
        {this.state.reporting && (
          <ReportBugModal
            screen="Crash screen"
            error={this.state.message}
            onClose={() => this.setState({ reporting: false })}
          />
        )}
      </div>
    );
  }
}
