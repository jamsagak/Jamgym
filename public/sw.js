// Minimal service worker: makes the app installable, shows a friendly page
// when there is no connection and shows Web Push notifications (src/server/push). It caches nothing (no Cache API at all), so private
// data and auth responses never land in a cache and every screen is always fresh.
// Offline, the page can show the access QR that /acceso saved on this device
// (localStorage "jamgym.access.v1", see src/components/tnt/accessStore.ts); it is
// cleared on sign-out and unlink.
// Bump the version line when this file must reach installed apps (any byte change triggers an update).
// Brand values below mirror src/brand/index.ts (this file is static and cannot import it).
// Version: 2026-12 web push (reminders and notifications).
const OFFLINE_HTML = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sin conexión · TNT Deluxe Gym</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08090a;color:#f5f4f2;font-family:system-ui,sans-serif;text-align:center;padding:24px}
h1{color:#ff5a4f;font-size:1.4rem;font-weight:800}p{color:#a8a49d}button{margin-top:16px;padding:12px 20px;border:0;border-radius:12px;background:#cc0107;color:#fff;font-weight:600;font-size:1rem}
#qr{display:none}body.qr{background:#fff;color:#000;place-items:start center}body.qr #msg{display:none}body.qr #qr{display:flex;flex-direction:column;align-items:center;gap:14px;max-width:24rem;width:100%}
#qr img{width:100%;max-width:22rem;aspect-ratio:1}#qr .code{font:700 1.9rem ui-monospace,monospace;letter-spacing:.15em}#qr .name{font-size:1.5rem;font-weight:700}#qr p{color:#525252;font-size:.9rem}
#qr button{background:#e5e5e5;color:#000}</style>
</head><body><div id="msg"><h1>Sin conexión</h1><p>La app de TNT Deluxe Gym necesita internet para guardar tus entrenamientos y hablar con tu coach.</p>
<button onclick="location.reload()">Reintentar</button><div><button id="showqr" style="display:none">Mostrar mi QR de acceso</button></div></div>
<div id="qr"><p class="name" id="qrname"></p><img id="qrimg" alt="Código QR de acceso"><p class="code" id="qrcode"></p><p id="qrstatus"></p>
<p>Sin conexión: es el QR guardado en este teléfono. Sube el brillo de la pantalla.</p><button onclick="location.reload()">Reintentar conexión</button></div>
<script>
(function(){
  var pass=null;
  try{pass=JSON.parse(localStorage.getItem("jamgym.access.v1")||"null")}catch(e){}
  if(!pass||typeof pass.svg!=="string"||pass.svg.indexOf("<svg")!==0)return;
  function show(){
    document.body.className="qr";
    document.getElementById("qrname").textContent=pass.memberName||"";
    document.getElementById("qrcode").textContent=pass.memberCode||"";
    document.getElementById("qrstatus").textContent=pass.statusLabel?("Membresía: "+pass.statusLabel+" (último dato de TNT)"):"";
    document.getElementById("qrimg").src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(pass.svg);
    try{navigator.wakeLock&&navigator.wakeLock.request("screen").catch(function(){})}catch(e){}
  }
  var b=document.getElementById("showqr");b.style.display="inline-block";b.onclick=show;
  if(location.pathname.indexOf("/acceso")===0)show();
})();
</script></body></html>`;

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

// ---------------------------------------------------------------------------
// Web Push. The server sends {title, body, url, tag} (src/domain/push.ts pushPayload): only
// names, counts and app paths, never the access QR, member code or anything private.
// ---------------------------------------------------------------------------

const PUSH_ICON = "/icons/icon-192.png";
const PUSH_BADGE = "/icons/badge-96.png";

/** Only paths inside the app ("/juntos"), never another site. */
function appPath(url) {
  return typeof url === "string" && url.charAt(0) === "/" && url.charAt(1) !== "/" && url.indexOf("\\") === -1 ? url : "/";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "TNT Deluxe Gym";
  const options = {
    body: typeof data.body === "string" ? data.body : "",
    icon: PUSH_ICON,
    badge: PUSH_BADGE,
    lang: "es",
    data: { url: appPath(data.url) },
  };
  if (typeof data.tag === "string" && data.tag) options.tag = data.tag;
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(appPath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      // Reuse an open window of the app: bring it forward and take it to the page.
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        // navigate() rejects for a window this worker does not control yet: open the page instead.
        return client
          .focus()
          .then((focused) => (focused && "navigate" in focused ? focused.navigate(target) : focused))
          .catch(() => self.clients.openWindow(target));
      }
      return self.clients.openWindow(target);
    }),
  );
});

// The browser rotated the subscription: subscribe again with the same key and tell the server
// (best effort; the cookie session authenticates the request, the old endpoint is replaced).
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription || null;
      let next = event.newSubscription || null;
      const key = old && old.options ? old.options.applicationServerKey : null;
      if (!next && key) next = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      if (!next) return;
      await fetch("/api/push/subscription", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: next.toJSON(), previousEndpoint: old ? old.endpoint : null }),
      });
    })().catch(() => {}),
  );
});
