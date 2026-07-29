/**
 * Application entry point.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@manifesto/ui';
import { AppError } from '@manifesto/domain';
import { I18nProvider } from './i18n';
import { SessionProvider } from './app/session';
import { ThemeProvider } from './app/theme';
import { router } from './app/routes';
import { ErrorBoundary } from './components/ErrorBoundary';
import { config } from './lib/backend';
import './styles/index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Never retry a rejection the server meant: it will fail identically.
        if (error instanceof AppError) {
          if (['forbidden', 'unauthenticated', 'validation_failed', 'not_found'].includes(error.code)) {
            return false;
          }
        }
        return failureCount < 2;
      },
    },
    mutations: {
      retry: false,
    },
  },
});

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element #root not found');

createRoot(rootElement).render(
  <StrictMode>
    <ErrorBoundary fallbackTitle="A aplicação não conseguiu arrancar">
      <I18nProvider defaultLocale={config.defaultLocale}>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <SessionProvider>
                <RouterProvider router={router} />
              </SessionProvider>
            </ToastProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </I18nProvider>
    </ErrorBoundary>
  </StrictMode>,
);
