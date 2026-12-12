import { ClipboardList, Plus, Share2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { TemplateRowActions } from "@/components/trainer/TemplateRowActions";
import { EmptyState } from "@/components/ui/EmptyState";
import { IconTile } from "@/components/ui/IconTile";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { EXPERIENCE_LABELS, GOAL_LABELS } from "@/domain/types";
import { getTrainerContext } from "@/server/trainer/profiles";
import { listTemplates } from "@/server/trainer/templates";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Plantillas" };

/** Trainer templates: own (edit, duplicate, delete) and shared by the sede (view, duplicate). */
export default async function TemplatesPage() {
  const user = await requireUser();
  const trainer = await getTrainerContext(user);
  if (!trainer) {
    return (
      <main>
        <PageHeader title="Plantillas" back={{ fallback: "/perfil", label: "Volver a Perfil" }} />
        <div className="card">
          <EmptyState compact icon={ClipboardList} title="Solo para entrenadores" body="Esta sección es para entrenadores de TNT." />
        </div>
      </main>
    );
  }
  const templates = await listTemplates(trainer);
  const mine = templates.filter((t) => t.mine);
  const shared = templates.filter((t) => !t.mine);

  const list = (items: typeof templates) => (
    <ul className="list-group">
      {items.map((t) => (
        <li key={t.id} className="flex min-h-16 items-center gap-2 py-2 pr-2 pl-4">
          <Link
            href={`/entrenador/plantillas/${t.id}`}
            className="-my-2 flex min-w-0 flex-1 items-center gap-3 rounded-control py-2 transition duration-(--dur-fast) active:opacity-70"
          >
            <IconTile icon={ClipboardList} />
            <span className="min-w-0 flex-1">
              <span className="t-headline flex min-w-0 items-center gap-1.5 text-[15px]">
                <span className="min-w-0 truncate">{t.name}</span>
                {t.shared && <Share2 className="size-3.5 shrink-0 text-muted" aria-label="Compartida con la sede" />}
              </span>
              <span className="t-meta block truncate">
                <span className="num">{t.days}</span> {t.days === 1 ? "día" : "días"} · <span className="num">{t.exercises}</span>{" "}
                ejercicios · {EXPERIENCE_LABELS[t.level]} · {GOAL_LABELS[t.goal]}
                {!t.mine && t.ownerName && <> · de {t.ownerName}</>}
              </span>
            </span>
          </Link>
          <TemplateRowActions id={t.id} name={t.name} mine={t.mine} />
        </li>
      ))}
    </ul>
  );

  return (
    <main>
      <PageHeader
        title="Plantillas"
        back={{ fallback: "/entrenador", label: "Volver a Socios" }}
        action={
          <Link href="/entrenador/plantillas/nueva" className="btn-secondary btn-sm">
            <Plus className="size-4" aria-hidden="true" /> Nueva
          </Link>
        }
      />
      <div className="flex flex-col gap-8">
        <section>
          <SectionHeader title="Mis plantillas" />
          {mine.length ? (
            list(mine)
          ) : (
            <div className="card">
              <EmptyState
                compact
                icon={ClipboardList}
                title="Aún sin plantillas"
                body="Crea tu primera plantilla para asignarla a tus socios en un toque."
                action={
                  <Link href="/entrenador/plantillas/nueva" className="btn-primary">
                    <Plus className="size-5" aria-hidden="true" /> Nueva plantilla
                  </Link>
                }
              />
            </div>
          )}
        </section>

        {shared.length > 0 && (
          <section>
            <SectionHeader title="De tu sede" />
            {list(shared)}
          </section>
        )}
      </div>
    </main>
  );
}
