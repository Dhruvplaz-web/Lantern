import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, PhoneCall, RefreshCw, X } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  emergencyFallback?: boolean;
  onClose?: () => void;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[SurakshitPath] ErrorBoundary caught error:', error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: undefined });
  };

  private handleDismiss = () => {
    this.setState({ hasError: false, error: undefined });
    this.props.onClose?.();
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.emergencyFallback) {
        return (
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="sos-error-title"
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              backgroundColor: 'rgba(10, 5, 5, 0.88)',
              backdropFilter: 'blur(10px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px'
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: '440px',
                backgroundColor: 'var(--surface-elevated, #16181f)',
                border: '2px solid var(--danger-crimson, #ef4444)',
                borderRadius: '14px',
                padding: '20px',
                color: '#f8fafc',
                boxShadow: '0 24px 64px rgba(239, 68, 68, 0.35)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#ef4444' }}>
                  <AlertTriangle size={20} />
                  <h2 id="sos-error-title" style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                    {this.props.fallbackTitle || 'Emergency SOS Error'}
                  </h2>
                </div>
                {this.props.onClose && (
                  <button
                    type="button"
                    onClick={this.handleDismiss}
                    aria-label="Close Emergency Fallback"
                    style={{
                      background: 'rgba(255, 255, 255, 0.08)',
                      border: 'none',
                      borderRadius: '50%',
                      width: '30px',
                      height: '30px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#cbd5e1',
                      cursor: 'pointer'
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              <p style={{ fontSize: '12px', color: '#cbd5e1', margin: '0 0 14px 0', lineHeight: 1.5 }}>
                {this.state.error?.message || 'Unable to load the full SOS interface. Use the direct emergency line below immediately.'}
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '14px' }}>
                <a
                  href="tel:112"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    padding: '12px 16px',
                    backgroundColor: '#ef4444',
                    color: '#ffffff',
                    borderRadius: '10px',
                    textDecoration: 'none',
                    fontWeight: 900,
                    fontSize: '14px'
                  }}
                >
                  <PhoneCall size={18} />
                  <span>Call 112 (Emergency Police)</span>
                </a>
                <a
                  href="tel:1091"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    padding: '10px 14px',
                    backgroundColor: '#7c3aed',
                    color: '#ffffff',
                    borderRadius: '10px',
                    textDecoration: 'none',
                    fontWeight: 800,
                    fontSize: '13px'
                  }}
                >
                  <PhoneCall size={16} />
                  <span>Call 1091 (Women Helpline)</span>
                </a>
              </div>

              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  onClick={this.handleRetry}
                  className="btn-civic"
                  style={{ flex: 1, fontSize: '12px', padding: '8px 12px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}
                >
                  <RefreshCw size={12} /> Retry SOS Cockpit
                </button>
                {this.props.onClose && (
                  <button
                    type="button"
                    onClick={this.handleDismiss}
                    className="btn-civic"
                    style={{ fontSize: '12px', padding: '8px 12px' }}
                  >
                    Close
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      }

      return (
        <div style={{
          padding: '24px',
          backgroundColor: 'rgba(239, 68, 68, 0.08)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: '8px',
          margin: '12px 0',
          color: '#f3f4f6'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px', color: '#ef4444' }}>
            <AlertTriangle size={18} />
            <h4 style={{ margin: 0, fontSize: '14px', fontWeight: 600 }}>
              {this.props.fallbackTitle || 'Component Error'}
            </h4>
          </div>
          <p style={{ fontSize: '12px', color: '#9ca3af', marginBottom: '16px' }}>
            {this.state.error?.message || 'An unexpected error occurred while rendering this module.'}
          </p>
          <button
            onClick={this.handleRetry}
            className="btn-civic"
            style={{ fontSize: '12px', padding: '4px 12px' }}
          >
            <RefreshCw size={12} /> Retry Component
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
