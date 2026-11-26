/*
 * Cross-origin isolation via a service worker.
 *
 * wasm threads need SharedArrayBuffer, which browsers only expose on a cross-origin-isolated page --
 * one served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy:
 * require-corp`. GitHub Pages serves static files and cannot add response headers, so instead a
 * service worker intercepts every request from this scope and re-emits the response with those
 * headers attached. The first page load registers the worker and reloads once; from then on the page
 * is isolated and `crossOriginIsolated` is true.
 *
 * This file is loaded in two different contexts and branches on which one it is in:
 *   - as a classic <script> in index.html  (self.document is defined)
 *   - as the service worker itself         (self.document is undefined)
 *
 * When isolation cannot be achieved -- no service worker support, a private window that disables
 * them, or the page running inside an iframe on a parent that does not send COEP -- nothing here
 * throws. `window.__COI__.isolated` stays false and the app loads the single-threaded wasm build.
 */

if (typeof self.document === 'undefined') {
  // ── service worker context ────────────────────────────────────────────────
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

  self.addEventListener('fetch', (event) => {
    const req = event.request;

    // Range requests must pass through untouched; rebuilding the response would drop the 206 status
    // and break media seeking.
    if (req.cache === 'only-if-cached' && req.mode !== 'same-origin') return;

    event.respondWith(
      fetch(
        // A no-cors request yields an opaque response whose headers cannot be read or replaced, so
        // upgrade same-origin-destined requests to cors where we can.
        req.mode === 'no-cors' ? new Request(req, { mode: 'same-origin' }) : req
      )
        .then((res) => {
          if (res.status === 0) return res; // opaque; nothing we can do

          const headers = new Headers(res.headers);
          headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
          headers.set('Cross-Origin-Opener-Policy', 'same-origin');
          headers.set('Cross-Origin-Resource-Policy', 'cross-origin');

          return new Response(res.body, {
            status: res.status,
            statusText: res.statusText,
            headers,
          });
        })
        .catch((err) => {
          console.error('[coi] fetch failed:', err);
          return new Response('Network error', { status: 502 });
        })
    );
  });
} else {
  // ── page context ──────────────────────────────────────────────────────────
  const state = {
    isolated: self.crossOriginIsolated === true,
    // Set to a short explanation when isolation is impossible, for the UI to display.
    reason: null,
  };
  self.__COI__ = state;

  /*
   * The one-reload guard is keyed per PATH, because a worker's scope is its directory. Two apps
   * deployed under one origin -- two project pages on the same github.io account, say -- each need
   * their own reload, and a single shared key would let whichever was visited first starve the
   * second for the rest of the browsing session.
   */
  const RELOAD_KEY = `coi-reloaded:${self.location.pathname}`;

  const readFlag = () => {
    try {
      return sessionStorage.getItem(RELOAD_KEY);
    } catch {
      return null;
    }
  };

  const reloadOnce = () => {
    if (readFlag()) {
      state.reason = 'A service worker was registered, but this page is still not cross-origin isolated.';
      return;
    }
    try {
      sessionStorage.setItem(RELOAD_KEY, '1');
    } catch {
      // A private window with storage disabled would otherwise reload forever, so stop here and let
      // the app fall back to the single-threaded build.
      state.reason = 'Session storage is unavailable, so the isolating reload was skipped.';
      return;
    }
    self.location.reload();
  };

  if (state.isolated) {
    // Already isolated. Clear the guard so a later regression on this path can retry rather than
    // being permanently written off for the session.
    try {
      sessionStorage.removeItem(RELOAD_KEY);
    } catch {
      /* storage unavailable; nothing to clean up */
    }
  } else if (!('serviceWorker' in navigator)) {
    state.reason = 'This browser does not support service workers.';
  } else if (self.top !== self.self) {
    // Inside an iframe. A service worker in this scope cannot make the frame isolated unless the
    // TOP-LEVEL page also sends COOP/COEP, which we do not control.
    state.reason = 'Embedded in another page that does not send cross-origin isolation headers.';
  } else {
    /*
     * This document was fetched before the worker could add the headers, so it cannot be isolated as
     * it stands: exactly one reload is required, after which the worker serves the navigation.
     *
     * The trigger has to be "not isolated", not "not controlled". clients.claim() can make this
     * document controlled even though it never went through the worker, so a controller may already
     * exist while the page is still un-isolated -- and keying off the controller alone would skip
     * the reload and silently leave the app single-threaded with no explanation.
     */
    navigator.serviceWorker
      .register(new URL('coi-serviceworker.js', self.location.href))
      .then(() => {
        if (navigator.serviceWorker.controller) {
          reloadOnce(); // controlled already, but this document predates the worker
          return;
        }
        // Not yet claimed: reload as soon as the worker takes control.
        navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true });
      })
      .catch((err) => {
        state.reason = `Could not register the service worker (${err.message}).`;
      });
  }
}
