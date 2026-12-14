import React from 'react';

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches a render crash so the user never sees a blank screen.
 * Offers a reload without losing the project in localStorage.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error) {
    // Keep the message in the session log for support.
    try {
      sessionStorage.setItem('motionstudio_last_error', `${error.name}: ${error.message}`);
    } catch {
      // Ignore unreadable storage
    }
  }

  private reload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        style={{
          minHeight: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          padding: '24px',
          textAlign: 'center',
          background: '#0b0d12',
          color: '#edf1fa',
          fontFamily: 'Inter, system-ui, sans-serif',
        }}
      >
        <strong style={{ fontSize: 16 }}>Something went wrong</strong>
        <p style={{ fontSize: 13, color: '#a3aec1', maxWidth: 320, margin: 0 }}>
          The workspace hit an unexpected error. Your saved projects are safe.
        </p>
        <button
          type="button"
          onClick={this.reload}
          style={{
            minHeight: 40,
            padding: '0 18px',
            borderRadius: 10,
            border: '1px solid #8e7cf2',
            background: '#8e7cf2',
            color: '#11101b',
            fontWeight: 600,
            fontSize: 13,
            cursor: 'pointer',
          }}
        >
          Reload app
        </button>
        <code
          style={{
            fontSize: 10,
            color: '#6d7a90',
            maxWidth: 320,
            overflowWrap: 'anywhere',
          }}
        >
          {this.state.error.message}
        </code>
      </div>
    );
  }
}
