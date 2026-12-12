// Each app (elder / family) installs as its own home-screen app with its own
// name and start page: point the page at the right manifest.
export function setManifest(href, themeColor) {
  if (typeof document === 'undefined') return;
  let link = document.querySelector('link[rel="manifest"]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'manifest';
    document.head.appendChild(link);
  }
  if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta && themeColor) meta.setAttribute('content', themeColor);
}

export function registerSW() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// ---- "Add to Home Screen" ----------------------------------------------------
// Chrome (Android, desktop) offers to install once the page qualifies, through a
// `beforeinstallprompt` event, and only shows its dialog after a tap on our own
// button. Catch the offer as early as possible and keep it for that button.
// Safari (iPhone) has no such event: the person adds it from the Share menu.
let offer = null;
const listeners = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // no mini-infobar: our button asks at the right moment
    offer = e;
    listeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    listeners.forEach((f) => f());
  });
}

/** Already opened from the home-screen icon. */
export const isInstalled = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);

/** iPhone or iPad: install by Share -> Add to Home Screen. */
export const isIos = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);

export const canPromptInstall = () => offer !== null;

/** Called when the install offer arrives or goes; returns an unsubscribe. */
export function onInstallChange(f) {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** Show the browser's install dialog. Resolves 'accepted', 'dismissed' or 'unavailable'. */
export async function promptInstall() {
  const e = offer;
  if (!e) return 'unavailable';
  offer = null; // each offer can be shown once
  listeners.forEach((f) => f());
  try {
    await e.prompt();
    const choice = await e.userChoice;
    return choice?.outcome === 'accepted' ? 'accepted' : 'dismissed';
  } catch {
    return 'unavailable';
  }
}
