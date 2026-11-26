// The installable app window. When the local bridge serves the built app it marks the page, and only then is the
// app offered for install (the manifest) and kept for offline use (the service worker): the installed window then
// opens even when nothing is running. On the dev server neither is added, so development never runs from a saved copy.

/** True when bridge/server.ts served this page (it adds data-served-by to <html>). */
export const servedByBridge = () => typeof document !== 'undefined' && document.documentElement.dataset.servedBy === 'ea75-bridge';

export function setUpAppShell() {
  if (!servedByBridge()) return;
  if (!document.querySelector('link[rel="manifest"]')) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = '/manifest.webmanifest';
    document.head.append(link);
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* the app still works, just not offline */ });
  }
}
