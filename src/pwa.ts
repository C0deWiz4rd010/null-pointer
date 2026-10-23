export interface PwaOptions {
  /** Called when a new version finished installing in the background. */
  onUpdateReady?: () => void;
}

/**
 * Registers the offline service worker (production builds only; during `vite dev` a worker would
 * serve stale files). Returns true when registration was attempted.
 */
export function registerServiceWorker(options: PwaOptions = {}): boolean {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;

  const url = `${import.meta.env.BASE_URL}sw.js`;
  const register = () => {
    navigator.serviceWorker
      .register(url)
      .then((registration) => {
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            // "installed" with an existing controller means this is an update, not the first install.
            if (worker.state === 'installed' && navigator.serviceWorker.controller) options.onUpdateReady?.();
          });
        });
      })
      .catch((error: unknown) => console.warn('Service worker registration failed', error));
  };
  // The app may finish booting after the window's load event already fired.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
  return true;
}
