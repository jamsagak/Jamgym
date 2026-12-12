import { ClipboardList, Plus, Share2 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { BackButton } from "@/components/ui/BackButton";
import { TemplateRowActions } from "@/components/trainer/TemplateRowActions";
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
      <main className="flex flex-col gap-5">
        <header className="flex items-center gap-3">
          <BackButton fallback="/perfil" />
          <h1 className="text-2xl font-bold">Plantillas</h1>
        </header>
        <p className="card text-sm text-muted">Esta sección es para entrenadores de TNT.</p>
      </main>
    );
  }
  const templates = await listTemplates(trainer);
  const mine = templates.filter((t) => t.mine);
  const shared = templates.filter((t) => !t.mine);

  const list = (items: typeof templates) => (
    <ul className="card flex flex-col divide-y divide-line p-0">
      {items.map((t) => (
        <li key={t.id} className="flex items-center gap-2 px-4 py-3">
          <Link href={`/entrenador/plantillas/${t.id}`} className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-1.5 font-medium">
              <span className="min-w-0 truncate">{t.name}</span>
              {t.shared && <Share2 className="size-3.5 shrink-0 text-muted" aria-label="Compartida con la sede" />}
            </span>
            <span className="block text-xs text-muted">
              {t.days} {t.days === 1 ? "día" : "días"} · {t.exercises} ejercicios · {EXPERIENCE_LABELS[t.level]} · {GOAL_LABELS[t.goal]}
              {!t.mine && t.ownerName && <> · de {t.ownerName}</>}
            </span>
          </Link>
          <TemplateRowActions id={t.id} name={t.name} mine={t.mine} />
        </li>
      ))}
    </ul>
  );

  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center gap-3">
        <BackButton fallback="/entrenador" />
        <h1 className="flex-1 text-2xl font-bold">Plantillas</h1>
        <Link href="/entrenador/plantillas/nueva" className="btn-primary px-3 py-2 text-sm">
          <Plus className="size-4" /> Nueva
        </Link>
      </header>

      <section>
        <h2 className="section-title">
          <ClipboardList className="size-4 text-accent" /> Mis plantillas
        </h2>
        {mine.length ? list(mine) : <p className="card text-sm text-muted">Crea tu primera plantilla para asignarla a tus socios en un toque.</p>}
      </section>

      {shared.length > 0 && (
        <section>
          <h2 className="section-title">
            <Share2 className="size-4 text-accent" /> De tu sede
          </h2>
          {list(shared)}
        </section>
      )}
    </main>
  );
}
