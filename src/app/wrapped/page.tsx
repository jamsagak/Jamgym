import { CalendarHeart, Dumbbell } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { brand } from "@/brand";
import { WrappedStories } from "@/components/wrapped/WrappedStories";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { buildWrappedSlides, parsePreviewYear, wrappedShareText, wrappedYearFor } from "@/domain/wrapped";
import { today } from "@/server/clock";
import { requireUser } from "@/server/users/currentUser";
import { getWrapped } from "@/server/wrapped/service";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Wrapped" };

/**
 * TNT Wrapped: the member's year as full-screen stories, open from December 1 through
 * January 31 (domain/wrapped.ts). Outside the window it says when it comes back.
 * `?year=YYYY` previews any year, in development only.
 */
export default async function WrappedPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireUser();
  const { year: yearParam } = await searchParams;
  const preview = process.env.NODE_ENV !== "production" ? parsePreviewYear(yearParam) : null;
  const year = preview ?? wrappedYearFor(today());

  if (year === null) {
    return (
      <main>
        <PageHeader title="Wrapped" back={{ fallback: "/" }} />
        <section className="card">
          <EmptyState
            icon={CalendarHeart}
            title="Tu Wrapped llega en diciembre"
            body={`A fin de año te contamos tu año en ${brand.shortName}: visitas, kilos levantados, récords y más. Mientras tanto, a seguir sumando.`}
            action={
              <Link href="/" className="btn-secondary">
                Volver a Hoy
              </Link>
            }
          />
        </section>
      </main>
    );
  }

  const data = await getWrapped(user.id, year);
  const slides = buildWrappedSlides(data, brand.shortName);
  if (slides.length === 0) {
    return (
      <main>
        <PageHeader title={`Wrapped ${year}`} back={{ fallback: "/" }} />
        <section className="card">
          <EmptyState
            icon={Dumbbell}
            title="Aún no hay nada que contar"
            body={`Registra un entrenamiento o escanea tu QR en ${brand.shortName} y tu Wrapped ${year} empieza a tomar forma.`}
            action={
              <Link href="/" className="btn-secondary">
                Volver a Hoy
              </Link>
            }
          />
        </section>
      </main>
    );
  }

  return <WrappedStories year={year} slides={slides} shareText={wrappedShareText(data, brand.shortName)} />;
}
