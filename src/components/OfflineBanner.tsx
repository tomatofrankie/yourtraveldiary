import { useEffect, useRef, useState } from 'react';
import { WifiOff, Wifi } from 'lucide-react';
import { useOnlineStatus } from '../utils/useOnlineStatus';
import { useTranslation } from '../utils/i18n';

/**
 * Persistent reminder while offline: trip data is viewable from the local
 * cache, but saves cannot reach Firestore, so users should not edit until
 * reconnected. Reminder only — viewing is never blocked. Stays visible for
 * the whole offline period (not dismissible), auto-hides on reconnect with
 * a brief "Back online" confirmation.
 */
export function OfflineBanner() {
  const online = useOnlineStatus();
  const { t } = useTranslation();
  const [showBackOnline, setShowBackOnline] = useState(false);
  const wasOffline = useRef(false);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setShowBackOnline(false);
      return;
    }
    if (wasOffline.current) {
      wasOffline.current = false;
      setShowBackOnline(true);
      const timer = setTimeout(() => setShowBackOnline(false), 3000);
      return () => clearTimeout(timer);
    }
  }, [online]);

  if (online && !showBackOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-xl z-[60] pointer-events-none bottom-[calc(env(safe-area-inset-bottom)+0.75rem)]"
    >
      {online ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-green-300 bg-green-50 px-4 py-2.5 shadow-lg dark:border-green-400/40 dark:bg-[#14301f]">
          <Wifi className="h-4 w-4 flex-shrink-0 text-green-700 dark:text-green-300" />
          <p className="min-w-0 text-center text-sm font-medium text-green-900 dark:text-green-200">
            {t('Back online')}
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 shadow-lg dark:border-amber-400/40 dark:bg-[#33270e]">
          <WifiOff className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-700 dark:text-amber-300" />
          <p className="min-w-0 text-sm font-medium leading-snug text-amber-900 dark:text-amber-200">
            {t("You are offline — viewing only, please don't save changes until reconnected")}
          </p>
        </div>
      )}
    </div>
  );
}
