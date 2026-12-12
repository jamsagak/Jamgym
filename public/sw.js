// Minimal service worker: makes the app installable and shows a friendly page
// when there is no connection. It caches nothing (no Cache API at all), so private
// data and auth responses never land in a cache and every screen is always fresh.
// Bump the version line when this file must reach installed apps (any byte change triggers an update).
// Brand values below mirror src/brand/index.ts (this file is static and cannot import it).
// Version: 2026-12 TNT Deluxe Gym rebrand.
const OFFLINE_HTML = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sin conexión · TNT Deluxe Gym</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08090a;color:#f5f4f2;font-family:system-ui,sans-serif;text-align:center;padding:24px}
h1{color:#ff5a4f;font-size:1.4rem;font-weight:800}p{color:#a8a49d}button{margin-top:16px;padding:12px 20px;border:0;border-radius:12px;background:#cc0107;color:#fff;font-weight:600;font-size:1rem}</style>
</head><body><div><h1>Sin conexión</h1><p>La app de TNT Deluxe Gym necesita internet para guardar tus entrenamientos y hablar con tu coach.</p>
<button onclick="location.reload()">Reintentar</button></div></body></html>`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Never touch sign-in traffic: OAuth redirects, callbacks and session cookies go
// straight to the network (and nothing here is ever cached anyway).
const BYPASS = ["/api/auth/", "/login", "/sin-invitacion"];

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  const { pathname } = new URL(event.request.url);
  if (BYPASS.some((p) => pathname === p || pathname.startsWith(p))) return;
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
    ),
  );
});
