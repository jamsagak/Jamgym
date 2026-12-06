import type { Metadata, Viewport } from "next";
import { BottomNav } from "@/components/nav/BottomNav";
import { ToastProvider } from "@/components/ui/Toast";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jamgym · Tu coach de gimnasio",
  description: "Registra tus entrenamientos, sube de nivel y entrena con tu coach con IA.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#09090b",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <ToastProvider>
          <div className="mx-auto min-h-dvh max-w-xl px-4 pt-4 pb-28">{children}</div>
          <BottomNav />
        </ToastProvider>
      </body>
    </html>
  );
}
