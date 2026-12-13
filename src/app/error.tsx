"use client";

import { TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { EmptyState } from "@/components/ui/EmptyState";

/**
 * Error inside a page. "Reintentar" asks the server for the page again (router.refresh)
 * and then re-renders it (reset): reset alone would replay the failed server render.
 * The server already logged the error with the same id (src/instrumentation.ts), shown
 * here so a member can quote it to the gym.
 */
export default function RouteError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });

  return (
    <main className="flex min-h-[60dvh] flex-col justify-center">
      <EmptyState
        icon={TriangleAlert}
        titleAs="h1"
        title="Algo falló"
        body="No pudimos cargar esta pantalla. Inténtalo de nuevo en un momento."
        action={
          <>
            <button type="button" className="btn-primary" onClick={retry} disabled={pending}>
              Reintentar
            </button>
            <Link href="/" className="btn-ghost">
              Ir a Hoy
            </Link>
            {error.digest && <p className="t-meta mt-2 text-xs">Código del error: {error.digest}</p>}
          </>
        }
      />
    </main>
  );
}
