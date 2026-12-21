import { useEffect, useState } from 'react';

/**
 * Tracks browser connectivity via navigator.onLine + online/offline events.
 * Note: onLine only means a network interface is up, not that the internet
 * is reachable — good enough for a "please don't save" reminder.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(
    () => typeof navigator === 'undefined' || navigator.onLine,
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    // Re-sync in case connectivity changed between render and effect.
    setOnline(navigator.onLine);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return online;
}
