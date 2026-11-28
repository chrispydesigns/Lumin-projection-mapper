const CACHE = "lumen-pages-v1";

function scopeUrl(path) {
  return new URL(path, self.location.href).href;
}

const SHELL = scopeUrl("./");

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll([
          SHELL,
          scopeUrl("./output/"),
          scopeUrl("./sample-house.jpg"),
          scopeUrl("./manifest.webmanifest"),
          scopeUrl("./icons/icon-192.png"),
          scopeUrl("./icons/icon-512.png"),
        ]),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const scopePath = new URL("./", self.location.href).pathname;
  if (url.origin !== self.location.origin || event.request.method !== "GET") return;
  if (!url.pathname.startsWith(scopePath)) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => undefined);
        }
        return response;
      })
      .catch(async () => {
        const hit = await caches.match(event.request);
        if (hit) return hit;
        if (event.request.mode === "navigate") {
          const shell = await caches.match(SHELL);
          if (shell) return shell;
        }
        return Response.error();
      }),
  );
});
