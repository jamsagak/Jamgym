"use client";

import { TriangleAlert } from "lucide-react";
import { brand, brandCssVariables } from "@/brand";
import { archivo, spaceMono } from "./fonts";
import "./globals.css";

/**
 * Last-resort error screen, used when the root layout itself fails (for example the
 * database or TNT failing while the layout loads). It replaces the whole document, so it
 * brings its own <html> and <body>, the brand variables and the global styles. "Reintentar"
 * reloads the page (the router may be what failed); "Ir a Hoy" is a plain link for the same
 * reason. The server already logged the error with the same id (src/instrumentation.ts).
 */
export default function GlobalError({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="es" className={`${archivo.variable} ${spaceMono.variable}`} style={brandCssVariables() as React.CSSProperties}>
      <head>
        <title>{`Algo falló · ${brand.name}`}</title>
      </head>
      <body>
        <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
          <p className="t-eyebrow">{brand.name}</p>
          <span className="flex size-16 items-center justify-center rounded-full bg-brand-tint text-accent ring-1 ring-brand-line">
            <TriangleAlert className="size-6" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <h1 className="t-headline text-lg">Algo falló</h1>
          <p className="t-meta max-w-[30ch]">No pudimos abrir la app. Revisa tu conexión e inténtalo de nuevo en un momento.</p>
          <div className="mt-1 flex flex-col items-center gap-2">
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
              Reintentar
            </button>
            {/* A plain link: the client router may be what failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/" className="btn-ghost">
              Ir a Hoy
            </a>
          </div>
          {error.digest && <p className="t-meta text-xs">Código del error: {error.digest}</p>}
        </main>
      </body>
    </html>
  );
}
