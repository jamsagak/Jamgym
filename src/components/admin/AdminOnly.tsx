import { ShieldCheck } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";

/** What an admin page shows to anyone else (the services refuse them too). */
export function AdminOnly({ title }: { title: string }) {
  return (
    <main>
      <PageHeader title={title} back={{ fallback: "/perfil", label: "Volver a Perfil" }} />
      <div className="card">
        <EmptyState icon={ShieldCheck} title="Solo para administradores" body="Esta sección es para el equipo que administra la app del gimnasio." />
      </div>
    </main>
  );
}
