/**
 * Registers the app-shell service worker (public/sw.js).
 * Production only: in dev a worker would cache stale modules and
 * fight Vite HMR. Registration failures are non-fatal — the app
 * must work exactly as before if the worker cannot install.
 */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD) return;
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        /* Check for a newer worker when the app returns to the
         * foreground; it still only activates on next launch
         * (see update policy in sw.js). */
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            registration.update().catch(() => undefined);
          }
        });
      })
      .catch(() => undefined);
  });
}
