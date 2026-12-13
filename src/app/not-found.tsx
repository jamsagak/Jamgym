import { SearchX } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui/EmptyState";

export default function NotFound() {
  return (
    <main className="flex min-h-[60dvh] flex-col justify-center">
      <EmptyState
        icon={SearchX}
        titleAs="h1"
        title="No encontramos esta página"
        body="Puede que el enlace haya cambiado o ya no exista."
        action={
          <Link href="/" className="btn-primary">
            Volver a Hoy
          </Link>
        }
      />
    </main>
  );
}
