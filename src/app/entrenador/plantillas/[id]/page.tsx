import { Copy } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BackButton } from "@/components/ui/BackButton";
import { RoutineDraftEditor } from "@/components/trainer/RoutineDraftEditor";
import { TemplateRowActions } from "@/components/trainer/TemplateRowActions";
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
      <main className="flex flex-col gap-5">
        <header className="flex items-center gap-3">
          <BackButton fallback="/entrenador/plantillas" />
          <h1 className="text-2xl font-bold">Plantilla</h1>
        </header>
        <p className="card text-sm text-muted">{error.message}</p>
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
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <BackButton fallback="/entrenador/plantillas" />
        <h1 className="min-w-0 flex-1 truncate text-2xl font-bold">{template.name}</h1>
        <TemplateRowActions id={template.id} name={template.name} mine={false} />
      </header>
      <p className="text-sm text-muted">
        {EXPERIENCE_LABELS[template.level]} · {GOAL_LABELS[template.goal]}
        {template.ownerName && <> · de {template.ownerName}</>}
      </p>
      {template.description && <p className="card text-sm text-ink-2">{template.description}</p>}
      {template.days.map((d) => (
        <section key={d.dayOfWeek} className="card flex flex-col gap-1">
          <p className="text-xs text-muted uppercase">{d.dayName}</p>
          <p className="font-semibold">{d.title}</p>
          <ul className="text-sm text-ink-2">
            {d.exercises.map((e) => (
              <li key={e.exerciseId} className="flex justify-between gap-2">
                <span className="truncate">{template.names[e.exerciseId] ?? "Ejercicio"}</span>
                <span className="text-xs text-muted num">
                  {e.sets}×{e.repMin}–{e.repMax}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p className="flex items-center gap-1.5 text-xs text-faint">
        <Copy className="size-3.5" /> Duplícala para tener tu propia copia editable.
      </p>
    </main>
  );
}
