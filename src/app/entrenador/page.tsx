import { ClipboardList, Link2, Users } from "lucide-react";
import { Avatar } from "@/components/social/Avatar";
import { MemberSearch } from "@/components/trainer/MemberSearch";
import { EmptyState } from "@/components/ui/EmptyState";
import { ListRow } from "@/components/ui/ListRow";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { listTrainerMembers } from "@/server/trainer/members";
import { getTrainerContext } from "@/server/trainer/profiles";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrenador" };

/** Trainer workspace: search members by code, recent members, templates. Reached from the top bar's "Socios" shortcut and Perfil (no bottom tab). */
export default async function TrainerPage() {
  const user = await requireUser();
  const trainer = await getTrainerContext(user);
  if (!trainer) {
    return (
      <main>
        <PageHeader title="Entrenador" back={{ fallback: "/perfil", label: "Volver a Perfil" }} />
        <div className="card">
          <EmptyState
            icon={ClipboardList}
            title="Solo para entrenadores"
            body="Esta sección es para el equipo de entrenadores de TNT. Si eres entrenador, entra con el email que tienes registrado en el gimnasio."
          />
        </div>
      </main>
    );
  }
  const members = await listTrainerMembers(trainer);

  return (
    <main>
      {/* Reached from any tab's top bar too: the back button returns there ("Volver"), Perfil when opened directly. */}
      <PageHeader title="Socios" back={{ fallback: "/perfil" }} subtitle={trainer.displayName} />
      <div className="flex flex-col gap-8">
        <MemberSearch />

        <div className="list-group">
          <ListRow
            href="/entrenador/plantillas"
            icon={ClipboardList}
            title="Plantillas"
            subtitle="Rutinas reutilizables para asignar en un toque"
            chevron
          />
        </div>

        <section>
          <SectionHeader title="Socios recientes" />
          {members.length ? (
            <ul className="list-group">
              {members.map((m) => (
                <li key={m.tntMemberId}>
                  <ListRow
                    href={`/entrenador/socios/${encodeURIComponent(m.tntMemberId)}`}
                    leading={<Avatar name={m.displayName} username={m.memberCode} image={m.image} />}
                    title={<span className="block truncate">{m.displayName}</span>}
                    subtitle={
                      <>
                        <span className="num">{m.memberCode}</span>
                        {m.homeGymName && <> · {m.homeGymName}</>}
                      </>
                    }
                    trailing={
                      m.linked ? (
                        <span className="chip-success shrink-0">
                          <Link2 className="size-3" aria-hidden="true" /> App
                        </span>
                      ) : (
                        <span className="chip shrink-0 text-muted">Sin app</span>
                      )
                    }
                    chevron
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="card">
              <EmptyState
                compact
                icon={Users}
                title="Sin socios recientes"
                body="Busca a un socio por su código para ver su ficha y prepararle una rutina."
              />
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
