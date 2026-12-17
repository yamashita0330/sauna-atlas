"use strict";

const CACHE = "atlas-shell-v4";
let sessionKey = "";

self.addEventListener("message", (event) => {
  const key = event.data && event.data.type === "key" ? event.data.key : "";
  if (typeof key === "string" && /^[0-9a-f]{32,128}$/.test(key)) sessionKey = key;
});
const SHELL = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./data/places.json",
  "./data/awards.json",
  "./data/prefectures.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.all(SHELL.map(async (path) => {
      const url = new URL(path, self.location);
      const response = await fetch(url, { cache: "reload" });
      if (response.ok) await cache.put(url, response);
    }))).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.endsWith("/manifest.webmanifest") && sessionKey) {
    event.respondWith((async () => {
      const response = await fetch(request, { cache: "reload" });
      const json = await response.json();
      json.start_url = `./#key=${sessionKey}`;
      return new Response(JSON.stringify(json), {
        headers: { "Content-Type": "application/manifest+json", "Cache-Control": "no-store" },
      });
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) cache.put(request, response.clone());
      return response;
    } catch {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === "navigate") {
        return (await caches.match(new URL("./index.html", self.location))) || Response.error();
      }
      return Response.error();
    }
  })());
});
