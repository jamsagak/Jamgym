import type { Metadata, Viewport } from "next";
import { HealthAutoSync } from "@/components/health/HealthAutoSync";
import { BottomNav } from "@/components/nav/BottomNav";
import { InstallPrompt } from "@/components/pwa/InstallPrompt";
import { ServiceWorkerRegister } from "@/components/pwa/ServiceWorkerRegister";
import { ToastProvider } from "@/components/ui/Toast";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jamgym · Tu coach de gimnasio",
  description: "Registra tus entrenamientos, sube de nivel y entrena con tu coach con IA.",
  applicationName: "Jamgym",
  // iOS "Add to Home Screen": full-screen app with its own icon.
  appleWebApp: { capable: true, title: "Jamgym", statusBarStyle: "black" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#09090b",
  // Lets the bottom nav use env(safe-area-inset-bottom) on notched phones.
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <ToastProvider>
          <div className="mx-auto min-h-dvh max-w-xl px-4 pt-4 pb-28">{children}</div>
          <BottomNav />
        </ToastProvider>
        <ServiceWorkerRegister />
        <InstallPrompt />
        <HealthAutoSync />
      </body>
    </html>
  );
}
