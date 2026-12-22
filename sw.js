const CACHE_NAME = "elvano-billing-v4-supabase";

const APP_FILES = [
    "./",
    "./index.html",
    "./style.css",
    "./app.js",
    "./supabase-config.js",
    "./manifest.json"
];

self.addEventListener("install", event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_FILES))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener("activate", event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
            .then(() => self.clients.claim())
    );
});

// File HTML dan JavaScript utama selalu dicek ke server agar aplikasi tidak tertahan versi cache.
self.addEventListener("fetch", event => {
    if (event.request.method !== "GET") return;
    const url = new URL(event.request.url);
    const liveFiles = ["/", "/index.html", "/app.js", "/supabase-config.js", "/member.js"];
    if (url.origin === self.location.origin && liveFiles.some(path => url.pathname.endsWith(path))) {
        event.respondWith(
            fetch(event.request).then(response => {
                if (response && response.ok) {
                    const copy = response.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
                }
                return response;
            }).catch(() => caches.match(event.request))
        );
        return;
    }
    event.respondWith(
        caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
            if (response && response.status === 200 && response.type === "basic") {
                const copy = response.clone();
                caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
            }
            return response;
        }))
    );
});
