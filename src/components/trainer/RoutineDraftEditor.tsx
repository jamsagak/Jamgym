"use client";

import { ArrowLeft, Pencil, Plus, Send, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { saveTemplateAction, sendRoutineAction, updateProposalAction } from "@/app/entrenador/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { DayEditorCore } from "@/components/routine/DayEditor";
import { FormError } from "@/components/ui/FormError";
import { useToast } from "@/components/ui/Toast";
import { DAY_NAMES_ES } from "@/domain/dates";
import type { EditableDay } from "@/domain/routineEdit";
import { EXPERIENCE_LABELS, EXPERIENCE_LEVELS, GOAL_LABELS, GOALS, type Experience, type Goal } from "@/domain/types";
import type { PickerExercise } from "@/server/routines/editor";

export interface RoutineDraft {
  name: string;
  description: string;
  level: Experience;
  goal: Goal;
  shared: boolean;
  days: EditableDay[];
}

type Target =
  | { kind: "template"; templateId: string | null; canShare: boolean }
  | {
      kind: "member";
      tntMemberId: string;
      memberName: string;
      templateId: string | null;
      /** An unanswered proposal of this trainer being edited. */
      proposalId: string | null;
      /** "Editar rutina": the member's active routine this draft adjusts (prefilled with it). */
      adjustsRoutineId?: string | null;
      /** The proposal being edited adjusts the member's routine. */
      proposalAdjusts?: boolean;
      /** Opened from "Editar rutina", but an unanswered proposal existed: that one is edited. */
      reusedProposal?: boolean;
    };

const SHORT_DAYS = ["", "L", "M", "X", "J", "V", "S", "D"] as const;

/** Comparable form of a draft (day order does not matter). */
const snapshot = (d: RoutineDraft) => JSON.stringify({ ...d, days: [...d.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek) });

/**
 * Trainer editor for a whole routine: a template ("Plantillas") or a routine for a
 * member (from scratch or a template, tweaked before sending, or the member's current
 * routine adjusted and sent as a proposal). Days are edited with
 * the same day editor and exercise picker as the member's routine. Sets and rep
 * ranges only: weights come from each member's own history.
 */
export function RoutineDraftEditor({
  target,
  initial,
  catalog,
  names,
  backHref,
}: {
  target: Target;
  initial: RoutineDraft;
  catalog: PickerExercise[];
  names: Record<string, string>;
  backHref: string;
}) {
  const router = useRouter();
  const { show } = useToast();
  const [draft, setDraft] = useState<RoutineDraft>(initial);
  const [editing, setEditing] = useState<{ dayOfWeek: number; isNew: boolean } | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [pending, startTransition] = useTransition();
  const dirty = snapshot(draft) !== snapshot(initial);

  // Closing or reloading the tab with unsaved work asks the browser to confirm.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const goBack = () => (dirty ? setDiscarding(true) : router.push(backHref));

  const days = [...draft.days].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
  const used = new Set(days.map((d) => d.dayOfWeek));
  const nameOf = (id: string) => catalog.find((c) => c.id === id)?.name ?? names[id] ?? "Ejercicio";
  const set = <K extends keyof RoutineDraft>(key: K, value: RoutineDraft[K]) => setDraft((d) => ({ ...d, [key]: value }));

  if (editing) {
    const current = draft.days.find((d) => d.dayOfWeek === editing.dayOfWeek) ?? { dayOfWeek: editing.dayOfWeek, title: "", exercises: [] };
    const close = () => {
      // Cancelling a brand-new day that never got exercises removes it.
      if (editing.isNew) setDraft((d) => ({ ...d, days: d.days.filter((x) => x.dayOfWeek !== editing.dayOfWeek || x.exercises.length) }));
      setEditing(null);
    };
    return (
      <DayEditorCore
        key={editing.dayOfWeek}
        initial={current}
        catalog={catalog}
        equipment={null}
        names={names}
        eyebrow={`${DAY_NAMES_ES[editing.dayOfWeek]} · ${draft.name || "Rutina"}`}
        backLabel="Volver"
        saveLabel="Listo"
        onLeave={close}
        onSave={async (day) => {
          setDraft((d) => ({ ...d, days: [...d.days.filter((x) => x.dayOfWeek !== day.dayOfWeek), day] }));
          setEditing(null);
          return true;
        }}
      />
    );
  }

  const addDay = (dayOfWeek: number) => {
    setDraft((d) => ({ ...d, days: [...d.days, { dayOfWeek, title: `Día ${d.days.length + 1}`, exercises: [] }] }));
    setEditing({ dayOfWeek, isNew: true });
  };

  const submit = () =>
    startTransition(async () => {
      setError(null);
      const payloadDays = days.map((d) => ({ dayOfWeek: d.dayOfWeek, title: d.title, exercises: d.exercises }));
      if (target.kind === "template") {
        const result = await saveTemplateAction(target.templateId, {
          name: draft.name,
          description: draft.description,
          level: draft.level,
          goal: draft.goal,
          shared: draft.shared,
          days: payloadDays,
        });
        if (!result.ok) return setError(result.error);
        show({ variant: "info", title: "Plantilla guardada", description: draft.name });
        router.push("/entrenador/plantillas");
        router.refresh();
        return;
      }
      const adjustsRoutineId = target.adjustsRoutineId ?? null;
      const input = { tntMemberId: target.tntMemberId, name: draft.name, days: payloadDays, templateId: target.templateId, adjustsRoutineId };
      if (target.proposalId) {
        const result = await updateProposalAction(target.proposalId, input);
        if (!result.ok) return setError(result.error);
        show({ variant: "info", title: "Propuesta actualizada", description: draft.name });
      } else {
        const result = await sendRoutineAction(input);
        if (!result.ok) return setError(result.error);
        show({
          variant: "info",
          title: adjustsRoutineId
            ? `Ajuste enviado a ${target.memberName}`
            : result.data.delivered
              ? `Rutina enviada a ${target.memberName}`
              : "Rutina preparada",
          description: result.data.delivered ? "Le llegará una notificación para aceptarla." : "Se la entregaremos cuando vincule la app.",
        });
      }
      router.push(`/entrenador/socios/${encodeURIComponent(target.tntMemberId)}`);
      router.refresh();
    });

  const title =
    target.kind === "template"
      ? target.templateId
        ? "Editar plantilla"
        : "Nueva plantilla"
      : target.proposalId
        ? "Editar propuesta pendiente"
        : target.adjustsRoutineId
          ? `Editar rutina de ${target.memberName}`
          : `Rutina para ${target.memberName}`;
  const subtitle =
    target.kind === "template"
      ? null
      : target.proposalId
        ? `${target.reusedProposal ? `Ya tenías una propuesta sin responder para ${target.memberName}: estás editando esa, no se enviará otra. ` : ""}${
            target.proposalAdjusts ? "Es un ajuste de su rutina" : "Es una rutina nueva"
          } que aún no acepta; los cambios se guardan en la misma propuesta.`
        : target.adjustsRoutineId
          ? "Partes de su rutina actual. Le llegará como propuesta y su rutina cambia solo cuando la acepte."
          : null;
  const submitLabel =
    target.kind === "template"
      ? "Guardar plantilla"
      : target.proposalId
        ? "Guardar cambios"
        : target.adjustsRoutineId
          ? "Enviar ajuste"
          : `Enviar a ${target.memberName}`;
  // An adjustment identical to the member's routine would change nothing.
  const unchangedAdjustment = target.kind === "member" && !!target.adjustsRoutineId && !target.proposalId && !dirty;

  return (
    <main className="flex flex-col gap-8 pb-28">
      <header>
        <button type="button" onClick={goBack} className="btn-icon mb-4" aria-label="Volver">
          <ArrowLeft className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <h1 className="t-display">{title}</h1>
        {subtitle && <p className="t-body mt-2 text-ink-2">{subtitle}</p>}
      </header>

      <section className="card flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="label">Nombre</span>
          <input
            className="input"
            value={draft.name}
            maxLength={80}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Ej.: Fuerza 3 días"
          />
        </label>
        {target.kind === "template" && (
          <>
            <label className="flex flex-col gap-1.5">
              <span className="label">Descripción</span>
              <textarea
                className="input min-h-24"
                value={draft.description}
                maxLength={500}
                onChange={(e) => set("description", e.target.value)}
                placeholder="Para quién es y cómo usarla"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5">
                <span className="label">Nivel</span>
                <select className="input" value={draft.level} onChange={(e) => set("level", e.target.value as Experience)}>
                  {EXPERIENCE_LEVELS.map((l) => (
                    <option key={l} value={l}>
                      {EXPERIENCE_LABELS[l]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="label">Objetivo</span>
                <select className="input" value={draft.goal} onChange={(e) => set("goal", e.target.value as Goal)}>
                  {GOALS.map((g) => (
                    <option key={g} value={g}>
                      {GOAL_LABELS[g]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className={`flex min-h-11 items-center gap-3 text-body text-ink ${target.canShare ? "" : "opacity-50"}`}>
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-brand-strong"
                checked={draft.shared}
                disabled={!target.canShare}
                onChange={(e) => set("shared", e.target.checked)}
              />
              <span>
                Compartir con mi sede
                <span className="t-meta block">
                  {target.canShare
                    ? "Otros entrenadores de tu sede podrán verla, duplicarla y asignarla."
                    : "Tu perfil no tiene sedes asignadas."}
                </span>
              </span>
            </label>
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="t-label font-sans">Días</h2>
        {days.length === 0 && <p className="card t-meta">Agrega el primer día de entrenamiento.</p>}
        {days.map((d) => (
          <article key={d.dayOfWeek} className="card p-0">
            <div className="flex items-center gap-2 py-3 pr-2 pl-4">
              <p className="min-w-0 flex-1">
                <span className="t-eyebrow block">{DAY_NAMES_ES[d.dayOfWeek]}</span>
                <span className="t-headline block truncate">{d.title}</span>
              </p>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing({ dayOfWeek: d.dayOfWeek, isNew: false })}>
                <Pencil className="size-4" aria-hidden="true" /> Editar
              </button>
              <button
                type="button"
                aria-label={`Quitar ${DAY_NAMES_ES[d.dayOfWeek]}`}
                className="btn-danger-quiet hit-44 size-9 px-0"
                onClick={() => setRemoving(d.dayOfWeek)}
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="divide-y divide-hairline border-t border-hairline">
              {d.exercises.map((e) => (
                <li key={e.exerciseId} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2">
                  <span className="truncate text-body text-ink">{nameOf(e.exerciseId)}</span>
                  {catalog.find((c) => c.id === e.exerciseId)?.type === "cardio" ? (
                    <span className="t-meta shrink-0">Cardio</span>
                  ) : (
                    <span className="num shrink-0 font-semibold text-ink">
                      {e.sets} × {e.repMin}–{e.repMax}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </article>
        ))}
        {used.size < 7 && (
          <div className="card-quiet flex flex-col gap-3 border border-dashed border-line-strong">
            <p className="t-headline flex items-center gap-1.5 text-[15px]">
              <Plus className="size-4 text-muted" aria-hidden="true" /> Agregar día
            </p>
            <div className="grid grid-cols-7 gap-1.5">
              {[1, 2, 3, 4, 5, 6, 7].map((dow) => (
                <button
                  key={dow}
                  type="button"
                  disabled={used.has(dow)}
                  aria-label={`Agregar ${DAY_NAMES_ES[dow]}`}
                  onClick={() => addDay(dow)}
                  className="btn hit-44 h-11 rounded-control border border-hairline bg-raised text-sm text-ink hover:bg-overlay disabled:opacity-30"
                >
                  {SHORT_DAYS[dow]}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <p className="t-meta text-xs">
        Las plantillas y rutinas guardan series y rangos de repeticiones. Los pesos los calcula la app con el historial de cada socio.
      </p>

      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 pt-10"
        style={{ background: "linear-gradient(to top, var(--brand-canvas) 70%, transparent)" }}
      >
        <div className="pointer-events-auto mx-auto flex max-w-xl flex-col gap-1.5 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {error && <FormError className="justify-center">{error}</FormError>}
          <button
            type="button"
            className="btn-primary btn-lg w-full"
            disabled={pending || !days.length || draft.name.trim().length < 2 || unchangedAdjustment}
            onClick={submit}
          >
            {target.kind === "member" && !target.proposalId && <Send className="size-5" aria-hidden="true" />}
            {pending ? "Guardando…" : submitLabel}
          </button>
        </div>
      </div>

      {removing !== null && (
        <BottomSheet title={`¿Quitar el ${DAY_NAMES_ES[removing]?.toLowerCase()}?`} onClose={() => setRemoving(null)}>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                const dow = removing;
                setRemoving(null);
                setDraft((d) => ({ ...d, days: d.days.filter((x) => x.dayOfWeek !== dow) }));
              }}
            >
              <Trash2 className="size-4" aria-hidden="true" /> Quitar día
            </button>
            <button type="button" className="btn-neutral h-12 w-full" onClick={() => setRemoving(null)}>
              Mantener
            </button>
          </div>
        </BottomSheet>
      )}

      {discarding && (
        <BottomSheet
          title="¿Descartar los cambios?"
          subtitle="Lo que has preparado aquí no se guardará."
          onClose={() => setDiscarding(false)}
        >
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" className="btn-primary w-full" onClick={() => setDiscarding(false)}>
              Seguir editando
            </button>
            <button
              type="button"
              className="btn-secondary h-12 w-full"
              onClick={() => {
                setDiscarding(false);
                router.push(backHref);
              }}
            >
              Descartar
            </button>
          </div>
        </BottomSheet>
      )}
    </main>
  );
}
