import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { brand, brandCssVariables } from "@/brand";
import { HealthAutoSync } from "@/components/health/HealthAutoSync";
import { isHealthEnabled } from "@/server/health/config";
import { BottomNav } from "@/components/nav/BottomNav";
import { CoachFab } from "@/components/nav/CoachFab";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { PendingSessionSync } from "@/components/training/PendingSessionSync";
import { ToastProvider } from "@/components/ui/Toast";
import { archivo, spaceMono } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: `${brand.name} · ${brand.tagline}`, template: `%s · ${brand.name}` },
  description: brand.description,
  applicationName: brand.name,
  // iOS "Add to Home Screen": full-screen app with its own icon.
  appleWebApp: { capable: true, title: brand.shortName, statusBarStyle: "black" },
  // Browser tab icon (CC-12): declaring `icons` replaces the file-based app/icon.svg link, so list it here.
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "48x48" },
      { url: "/icon.svg", type: "image/svg+xml" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: brand.themeColor,
  // Lets the bottom nav use env(safe-area-inset-bottom) on notched phones.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${archivo.variable} ${spaceMono.variable}`} style={brandCssVariables() as React.CSSProperties}>
      <body>
        {/* Skip link (first focusable element): keyboard and screen-reader users jump straight to the page content. */}
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[90] focus:rounded-control focus:bg-overlay focus:px-4 focus:py-3 focus:text-ink focus:shadow-card"
        >
          Saltar al contenido
        </a>
        <ToastProvider>
          {/* Bottom padding clears the tab bar, the install bar (while shown) and the coach button. */}
          <div id="contenido" tabIndex={-1} className="mx-auto min-h-dvh outline-none max-w-xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(var(--nav-h)+var(--install-h)+env(safe-area-inset-bottom)+5.5rem)]">
            {children}
          </div>
          <BottomNav />
          {/* The coach button resolves the user; streaming keeps it from delaying the page. */}
          <Suspense fallback={null}>
            <CoachFab />
          </Suspense>
          {/* Saves guided sessions that ended offline once the connection is back. */}
          <PendingSessionSync />
        </ToastProvider>
        <ServiceWorkerRegister />
        <InstallPrompt />
        {/* Google Health is turned off by the gym: no automatic sync request then. */}
        {isHealthEnabled() && <HealthAutoSync />}
      </body>
    </html>
  );
}
