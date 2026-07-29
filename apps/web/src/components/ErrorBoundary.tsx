/**
 * Error boundary.
 *
 * Failures are shown, never swallowed. The user gets a clear explanation and
 * a way forward; the console keeps the full technical detail.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@manifesto/ui';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    // Structured logging: keep the component stack for debugging.
    console.error('[ErrorBoundary]', {
      message: error.message,
      stack: error.stack,
      componentStack: info.componentStack,
    });
  }

  private reset = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <div className="surface-card max-w-lg p-6 text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400">
            <AlertTriangle className="size-6" />
          </div>
          <h1 className="text-base font-semibold">
            {this.props.fallbackTitle ?? 'Algo correu mal nesta página'}
          </h1>
          <p className="mt-2 text-sm text-muted">
            O erro foi registado e nenhuma alteração foi perdida. Pode tentar novamente ou voltar ao painel.
          </p>
          <pre className="mt-4 max-h-32 overflow-auto rounded-lg bg-surface-sunken p-3 text-left text-xs text-secondary">
            {error.message}
          </pre>
          <div className="mt-5 flex justify-center gap-2">
            <Button variant="secondary" onClick={this.reset}>
              Tentar novamente
            </Button>
            <Button variant="primary" onClick={() => (window.location.href = '/')}>
              Voltar ao painel
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
