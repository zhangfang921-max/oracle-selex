import React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface ErrorBoundaryProps {
  children: React.ReactNode
  fallback?: React.ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[OligoForge+] Unhandled React error:', error, errorInfo)
  }

  handleRefresh = () => {
    this.setState({ hasError: false, error: null })
    window.location.reload()
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback
      }

      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '60vh',
            padding: '2rem',
            textAlign: 'center',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <AlertTriangle size={48} style={{ color: 'oklch(0.65 0.22 145)', marginBottom: '1rem' }} />
          <h1 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '0.5rem', color: '#1a1a1a' }}>
            Something went wrong
          </h1>
          <p style={{ fontSize: '0.875rem', color: '#666', maxWidth: '400px', marginBottom: '1.5rem', lineHeight: 1.6 }}>
            An unexpected error occurred while rendering this page. This is likely a temporary issue — please try refreshing.
          </p>
          <button
            onClick={this.handleRefresh}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.625rem 1.25rem',
              borderRadius: '0.5rem',
              border: 'none',
              background: 'oklch(0.55 0.20 145)',
              color: '#fff',
              fontSize: '0.875rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={16} />
            Refresh Page
          </button>
          {this.state.error && (
            <details style={{ marginTop: '2rem', maxWidth: '600px', textAlign: 'left' }}>
              <summary style={{ fontSize: '0.75rem', color: '#999', cursor: 'pointer', marginBottom: '0.5rem' }}>
                Technical details
              </summary>
              <pre
                style={{
                  fontSize: '0.7rem',
                  color: '#666',
                  background: '#f5f5f5',
                  padding: '0.75rem',
                  borderRadius: '0.375rem',
                  overflow: 'auto',
                  maxHeight: '200px',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-all',
                }}
              >
                {this.state.error.message}
                {'\n\n'}
                {this.state.error.stack}
              </pre>
            </details>
          )}
        </div>
      )
    }

    return this.props.children
  }
}
