/* Notice2Cal Service Worker — Offline app-shell caching & Web Share Target handler */
const CACHE_NAME = 'notice2cal-shell-v5';
const SHARE_CACHE_NAME = 'notice2cal-share-v1';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './assets/icon.svg',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './css/styles.css',
  './js/app.js',
  './js/state.js',
  './js/schema.js',
  './js/eventParser.js',
  './js/ocrLocal.js',
  './js/docLoader.js',
  './js/ocrApi.js',
  './js/calendarExport.js',
  './js/ui.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== SHARE_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

/**
 * Store incoming Web Share Target POST payload (files + text/title/url) in SHARE_CACHE_NAME
 * and redirect to ./?share-target=1 so the app UI consumes it safely.
 *
 * @param {Request} request
 * @returns {Promise<Response>}
 */
async function handleShareTarget(request) {
  const scope = self.registration.scope;
  const successRedirectUrl = new URL('./?share-target=1', scope).href;
  const errorRedirectUrl = new URL('./?share-target=error', scope).href;

  try {
    const shareCache = await caches.open(SHARE_CACHE_NAME);

    // Clear any stale previous share before storing the new payload
    const staleKeys = await shareCache.keys();
    await Promise.all(staleKeys.map((req) => shareCache.delete(req)));

    const formData = await request.formData();
    const title = String(formData.get('title') || '').trim();
    const text = String(formData.get('text') || '').trim();
    const sharedUrl = String(formData.get('url') || '').trim();

    const rawFiles = formData.getAll('files');
    const fileMetaList = [];

    for (let i = 0; i < rawFiles.length; i += 1) {
      const item = rawFiles[i];
      if (!item || typeof item.arrayBuffer !== 'function' || item.size === 0) {
        continue;
      }

      const fileKey = new URL(`__share-file-${i}`, scope).href;
      const mimeType = item.type || 'application/octet-stream';
      const fileName = item.name || `shared-file-${i + 1}`;
      const buffer = await item.arrayBuffer();

      await shareCache.put(
        fileKey,
        new Response(buffer, {
          headers: {
            'Content-Type': mimeType,
            'X-Notice2Cal-Filename': encodeURIComponent(fileName)
          }
        })
      );

      fileMetaList.push({
        cacheKey: fileKey,
        name: fileName,
        type: item.type || '',
        size: item.size
      });
    }

    const metaKey = new URL('__share-meta', scope).href;
    await shareCache.put(
      metaKey,
      new Response(
        JSON.stringify({
          title,
          text,
          url: sharedUrl,
          files: fileMetaList,
          timestamp: Date.now()
        }),
        {
          headers: { 'Content-Type': 'application/json' }
        }
      )
    );

    return Response.redirect(successRedirectUrl, 303);
  } catch {
    return Response.redirect(errorRedirectUrl, 303);
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Handle Web Share Target POST only for this SW scope's share-target path
  if (request.method === 'POST') {
    const shareTargetPath = new URL('share-target', self.registration.scope).pathname;
    if (url.origin === self.location.origin && url.pathname === shareTargetPath) {
      event.respondWith(handleShareTarget(request));
    }
    // Keep ignoring all other POST requests (AI API, proxy, etc.)
    return;
  }

  // Never cache non-GET requests
  if (request.method !== 'GET') {
    return;
  }

  // Only handle same-origin app-shell assets; never cache external APIs or /api/ routes
  if (url.origin !== self.location.origin) {
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.includes('/api/extract')) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
