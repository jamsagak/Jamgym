import { ClipboardList, Copy } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RoutineDraftEditor } from "@/components/trainer/RoutineDraftEditor";
import { TemplateRowActions } from "@/components/trainer/TemplateRowActions";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { EXPERIENCE_LABELS, GOAL_LABELS } from "@/domain/types";
import { UserFacingError } from "@/server/errors";
import { getLibraryPickerCatalog } from "@/server/routines/editor";
import { getTrainerContext } from "@/server/trainer/profiles";
import { getTemplate, type TemplateDetail } from "@/server/trainer/templates";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Plantilla" };

/** Own template → editor; a template shared by the sede → read-only with "Duplicar". */
export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const trainer = await getTrainerContext(user);
  if (!trainer) redirect("/entrenador");
  let template: TemplateDetail;
  try {
    template = await getTemplate(trainer, (await params).id);
  } catch (error) {
    if (!(error instanceof UserFacingError)) throw error;
    return (
      <main>
        <PageHeader title="Plantilla" back={{ fallback: "/entrenador/plantillas", label: "Volver a Plantillas" }} />
        <div className="card">
          <EmptyState compact icon={ClipboardList} title="Plantilla no disponible" body={error.message} />
        </div>
      </main>
    );
  }

  if (template.canEdit) {
    const catalog = await getLibraryPickerCatalog();
    return (
      <RoutineDraftEditor
        target={{ kind: "template", templateId: template.id, canShare: trainer.gymIds.length > 0 }}
        initial={{
          name: template.name,
          description: template.description,
          level: template.level,
          goal: template.goal,
          shared: template.shared,
          days: template.days.map(({ dayOfWeek, title, exercises }) => ({ dayOfWeek, title, exercises })),
        }}
        catalog={catalog}
        names={template.names}
        backHref="/entrenador/plantillas"
      />
    );
  }

  return (
    <main>
      <PageHeader
        title={template.name}
        back={{ fallback: "/entrenador/plantillas", label: "Volver a Plantillas" }}
        action={<TemplateRowActions id={template.id} name={template.name} mine={false} />}
        subtitle={
          <>
            {EXPERIENCE_LABELS[template.level]} · {GOAL_LABELS[template.goal]}
            {template.ownerName && <> · de {template.ownerName}</>}
          </>
        }
      />
      <div className="flex flex-col gap-3">
        {template.description && <p className="card t-body">{template.description}</p>}
        {template.days.map((d) => (
          <section key={d.dayOfWeek} className="card p-0">
            <div className="px-4 pt-4 pb-2">
              <p className="t-eyebrow">{d.dayName}</p>
              <p className="t-headline mt-0.5">{d.title}</p>
            </div>
            <ul className="divide-y divide-hairline">
              {d.exercises.map((e) => (
                <li key={e.exerciseId} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5">
                  <span className="truncate text-body text-ink">{template.names[e.exerciseId] ?? "Ejercicio"}</span>
                  <span className="num shrink-0 font-semibold text-ink">
                    {e.sets} × {e.repMin}–{e.repMax}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="t-meta flex items-center gap-1.5 pt-2">
          <Copy className="size-4" aria-hidden="true" /> Duplícala para tener tu propia copia editable.
        </p>
      </div>
    </main>
  );
}
