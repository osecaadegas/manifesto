/**
 * Offline status.
 *
 * The platform must never claim that evidence was submitted before the
 * server confirms it. This banner makes the connection state explicit and
 * reports how many drafts are still waiting locally.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { useI18n } from '../i18n';
import { countPendingDrafts } from '../lib/offline-drafts';

export function OfflineIndicator(): ReactNode {
  const { t } = useI18n();
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  useEffect(() => {
    const refresh = () => {
      void countPendingDrafts().then(setPending);
    };
    refresh();
    const interval = window.setInterval(refresh, 15_000);
    window.addEventListener('manifesto:drafts-changed', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('manifesto:drafts-changed', refresh);
    };
  }, []);

  if (isOnline && pending === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-center gap-2 border-t border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
    >
      {!isOnline ? (
        <>
          <CloudOff className="size-4 shrink-0" aria-hidden="true" />
          <span className="font-medium">{t('offline.title')}</span>
          <span className="hidden sm:inline">— {t('offline.message')}</span>
        </>
      ) : (
        <>
          <RefreshCw className="size-4 shrink-0" aria-hidden="true" />
          <span>{t('offline.syncPending', { count: pending })}</span>
        </>
      )}
    </div>
  );
}
