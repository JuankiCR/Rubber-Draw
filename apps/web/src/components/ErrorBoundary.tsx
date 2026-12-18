import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Rubber-Draw] Unhandled UI error:', error, info);
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="center-screen">
        <div className="card auth-card stack" style={{ textAlign: 'center', alignItems: 'center' }}>
          <h1 style={{ margin: 0, fontSize: 19 }}>Algo salió mal al renderizar la vista</h1>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            {this.state.error.message || 'Error inesperado en la interfaz.'}
          </p>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => window.location.reload()}
          >
            <RefreshCw size={14} strokeWidth={1.75} /> Recargar página
          </button>
        </div>
      </div>
    );
  }
}
