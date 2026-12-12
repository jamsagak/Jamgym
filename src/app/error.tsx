"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";

export default function RouteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-[60dvh] flex-col justify-center">
      <EmptyState
        icon={TriangleAlert}
        title="Algo falló"
        body="No pudimos cargar esta pantalla."
        action={
          <>
            <button type="button" className="btn-primary" onClick={reset}>
              Reintentar
            </button>
            <Link href="/" className="btn-ghost">
              Volver a Hoy
            </Link>
          </>
        }
      />
    </main>
  );
}
