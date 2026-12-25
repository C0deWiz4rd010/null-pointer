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

/** How this browser lets the player install the game: with a dialog, by hand (iPhone and iPad), or not (now). */
export type InstallWay = 'dialog' | 'by-hand' | null;

interface InstallPromptEvent extends Event { prompt: () => Promise<unknown> }

/** Keeps the browser's offer to install the game until the player wants it. */
export class Installer {
  private offer: InstallPromptEvent | null = null;

  constructor(private readonly onChange: () => void, private readonly win: Window = window) {
    win.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.offer = e as InstallPromptEvent;
      this.onChange();
    });
    win.addEventListener('appinstalled', () => { this.offer = null; this.onChange(); });
  }

  get way(): InstallWay {
    if (this.offer) return 'dialog';
    const { navigator } = this.win;
    const installed = (navigator as { standalone?: boolean }).standalone === true || this.win.matchMedia?.('(display-mode: standalone)').matches;
    // iPads call themselves Macs, but Macs have no touch screen.
    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    return apple && !installed ? 'by-hand' : null;
  }

  /** Opens the browser's dialog. An offer can be used once; the browser makes a new one if the player says no. */
  async install(): Promise<void> {
    const { offer } = this;
    this.offer = null;
    await offer?.prompt();
    this.onChange();
  }
}
