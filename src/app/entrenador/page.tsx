import { ChevronRight, ClipboardList, Link2, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { BackButton } from "@/components/ui/BackButton";
import { MemberSearch } from "@/components/trainer/MemberSearch";
import { listTrainerMembers } from "@/server/trainer/members";
import { getTrainerContext } from "@/server/trainer/profiles";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrenador" };

/** Trainer workspace: search members by code, recent members, templates. Reached from Perfil (no bottom tab). */
export default async function TrainerPage() {
  const user = await requireUser();
  const trainer = await getTrainerContext(user);
  if (!trainer) {
    return (
      <main className="flex flex-col gap-5">
        <header className="flex items-center gap-3">
          <BackButton fallback="/perfil" />
          <h1 className="text-2xl font-bold">Entrenador</h1>
        </header>
        <p className="card text-sm text-muted">
          Esta sección es para el equipo de entrenadores de TNT. Si eres entrenador, entra con el email que tienes registrado en el gimnasio.
        </p>
      </main>
    );
  }
  const members = await listTrainerMembers(trainer);

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <BackButton fallback="/perfil" />
        <div>
          <h1 className="text-2xl font-bold">Socios</h1>
          <p className="text-sm text-muted">{trainer.displayName}</p>
        </div>
      </header>

      <MemberSearch />

      <Link href="/entrenador/plantillas" className="card flex items-center gap-3 hover:border-line-strong">
        <ClipboardList className="size-5 text-accent" />
        <span className="flex-1">
          <span className="block font-medium">Plantillas</span>
          <span className="block text-sm text-muted">Rutinas reutilizables para asignar en un toque</span>
        </span>
        <ChevronRight className="size-4 text-faint" />
      </Link>

      <section>
        <h2 className="section-title">
          <Users className="size-4 text-accent" /> Socios recientes
        </h2>
        {members.length ? (
          <ul className="card flex flex-col divide-y divide-line p-0">
            {members.map((m) => (
              <li key={m.tntMemberId}>
                <Link href={`/entrenador/socios/${encodeURIComponent(m.tntMemberId)}`} className="flex items-center gap-3 px-4 py-3 hover:bg-raised/40">
                  <UserRound className="size-5 shrink-0 text-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{m.displayName}</span>
                    <span className="block text-xs text-muted">
                      <span className="num">{m.memberCode}</span>
                      {m.homeGymName && <> · {m.homeGymName}</>}
                    </span>
                  </span>
                  {m.linked ? (
                    <span className="chip bg-success/15 text-success">
                      <Link2 className="size-3" /> App
                    </span>
                  ) : (
                    <span className="chip text-faint">Sin app</span>
                  )}
                  <ChevronRight className="size-4 text-faint" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="card text-sm text-muted">Busca a un socio por su código para ver su ficha y prepararle una rutina.</p>
        )}
      </section>
    </main>
  );
}
