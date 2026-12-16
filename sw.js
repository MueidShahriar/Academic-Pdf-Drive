const CACHE_PREFIX = "cse-hub-offline-";
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const OFFLINE_URL = new URL("offline.html", self.registration.scope);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const response = await fetch(OFFLINE_URL, { cache: "reload" });
    if (!response.ok) throw new Error("Could not cache the offline page.");
    const cache = await caches.open(CACHE_NAME);
    // Clean-URL hosts may redirect offline.html. Cache a plain navigation response.
    const fallback = response.redirected ? new Response(response.body, { headers: response.headers }) : response;
    await cache.put(OFFLINE_URL, fallback);
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.registration.navigationPreload?.enable().catch(() => {});
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate" || event.request.method !== "GET") return;

  event.respondWith((async () => {
    try {
      const preloaded = await event.preloadResponse;
      return preloaded || await fetch(event.request);
    } catch {
      return await caches.match(OFFLINE_URL, { cacheName: CACHE_NAME }) || Response.error();
    }
  })());
});
