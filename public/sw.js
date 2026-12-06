// Minimal service worker: makes the app installable and shows a friendly page
// when there is no connection. It caches nothing (no Cache API at all), so private
// data and auth responses never land in a cache and every screen is always fresh.
const OFFLINE_HTML = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sin conexión · Jamgym</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#09090b;color:#e4e4e7;font-family:system-ui,sans-serif;text-align:center;padding:24px}
h1{color:#a3e635;font-size:1.4rem}button{margin-top:16px;padding:12px 20px;border:0;border-radius:12px;background:#a3e635;color:#09090b;font-weight:600;font-size:1rem}</style>
</head><body><div><h1>Sin conexión</h1><p>Jamgym necesita internet para guardar tus entrenamientos y hablar con tu coach.</p>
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
