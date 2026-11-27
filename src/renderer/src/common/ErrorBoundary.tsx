import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Props {
  children: ReactNode
  /** What to show while broken. Outputs show black; the control window shows a message. */
  fallback?: (error: Error, retry: () => void) => ReactNode
  /** Try again automatically after this many ms (outputs recover on their own). */
  autoRetryMs?: number
}

/** Keeps one broken part of a window from blanking the whole window during a service. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null }
  private timer: ReturnType<typeof setTimeout> | null = null

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Recovered from error:', error, info.componentStack)
    if (this.props.autoRetryMs) {
      this.timer = setTimeout(this.retry, this.props.autoRetryMs)
    }
  }

  componentWillUnmount(): void {
    if (this.timer) clearTimeout(this.timer)
  }

  retry = (): void => this.setState({ error: null })

  render(): ReactNode {
    const { error } = this.state
    if (!error) return this.props.children
    if (this.props.fallback) return this.props.fallback(error, this.retry)
    return (
      <div className="error-box">
        <strong>Something went wrong here.</strong>
        <span>{error.message}</span>
        <button onClick={this.retry}>Try again</button>
      </div>
    )
  }
}
