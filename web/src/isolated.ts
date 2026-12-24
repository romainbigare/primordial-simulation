// Cross-origin isolation: a browser lets a page share the core's memory between workers (pool.ts) only where the page came
// with two headers, which a static host like GitHub Pages does not send. The page's service worker (service-worker.ts)
// adds them to each load of the page from the second on. So a first visit installs it and loads the page once more, before
// the world starts; where that cannot be done, or did not help, the page starts all the same and its world runs on one
// thread.

/** Kept for the tab from the reload till the page is isolated: a page that comes back without it never loads again. */
const LOADED_AGAIN = 'loaded again to isolate';
/** The longest the page waits for its service worker, ms; it is then there at the next visit. */
const INSTALL_MOST_MS = 5000;

let why = '';
/** Why the page is not isolated, in plain words; nothing where it is. */
export const whyNotIsolated = (): string => why;

/** Ends once the page may start: at once where it is isolated or cannot be, and never where it loads again. */
export async function isolate(): Promise<void> {
  try {
    if (self.crossOriginIsolated) return sessionStorage.removeItem(LOADED_AGAIN);
    why = await loadAgain();
  } catch (e) {
    why = `no service worker (${e instanceof Error ? e.message : String(e)})`;
  }
}

/** Install the service worker and load the page again, or say why not. */
async function loadAgain(): Promise<string> {
  const workers = (navigator as Partial<Navigator>).serviceWorker;
  if (!workers) return 'no service worker in this browser or at this address';
  if (workers.controller || sessionStorage.getItem(LOADED_AGAIN)) return 'the browser does not isolate the page';
  await workers.register('service-worker.js', { updateViaCache: 'none' });
  const late = new Promise<null>(done => setTimeout(() => done(null), INSTALL_MOST_MS));
  if (!await Promise.race([workers.ready, late])) return 'the service worker is not ready yet';
  sessionStorage.setItem(LOADED_AGAIN, 'yes');
  location.reload();
  return new Promise(() => {});
}
