/**
 * What the middleware answers while auth is misconfigured (no auth env vars outside
 * development): a 503 maintenance page for pages and a JSON error for API routes.
 * Edge-safe (no Node or DB imports). Never a page of the app: without auth configured
 * every request would act as the owner, so nothing is served until auth is fixed.
 */
import { brand } from "@/brand";

const escapeHtml = (value: string): string =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Plain HTML (no app styles load behind this response), readable in light and dark. */
function maintenancePage(): string {
  const name = escapeHtml(brand.name);
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${name} · En mantenimiento</title>
</head>
<body style="font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;box-sizing:border-box">
<main style="max-width:360px">
<h1 style="font-size:1.4rem;margin:0 0 12px">Estamos en mantenimiento</h1>
<p style="margin:0;line-height:1.5">La app de ${name} no está disponible en este momento. Vuelve a intentarlo en unos minutos.</p>
</main>
</body>
</html>`;
}

const HEADERS = { "Cache-Control": "no-store", "Retry-After": "300" };

export function authUnavailableResponse(pathname: string): Response {
  if (pathname.startsWith("/api/")) {
    return Response.json({ error: "service_unavailable" }, { status: 503, headers: HEADERS });
  }
  return new Response(maintenancePage(), {
    status: 503,
    headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" },
  });
}
