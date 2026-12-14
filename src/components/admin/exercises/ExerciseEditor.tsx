"use client";

import { Lock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { createLibraryExerciseAction, updateLibraryExerciseAction } from "@/app/admin/ejercicios/actions";
import { FormError } from "@/components/ui/FormError";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";
import { CARDIO_TYPE_LABELS, CARDIO_TYPES, type CardioType } from "@/domain/cardio";
import { categoriesForType } from "@/domain/exerciseCategories";
import type { ExerciseType, MuscleGroup } from "@/domain/types";
import { MediaField, type UploadedMedia } from "./MediaField";

export interface EditorCategory {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
}

export interface EditorValues {
  name: string;
  categoryId: string;
  type: ExerciseType;
  cardioType: CardioType | null;
  equipment: string;
  repMin: number;
  repMax: number;
  targetSets: number;
  incrementKg: number;
  notes: string;
  instructions: string[];
  tips: string[];
  commonMistakes: string[];
  media: UploadedMedia | null;
  poster: UploadedMedia | null;
}

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

const toNumber = (text: string) => {
  const value = Number(text.trim().replace(",", "."));
  return text.trim() === "" || !Number.isFinite(value) ? Number.NaN : value;
};

/** Categories that fit the type: cardio exercises go in cardio-based categories, strength ones never do. */
const fitting = (categories: EditorCategory[], type: ExerciseType) => categoriesForType(categories, type);

const TYPE_LOCK_REASONS = {
  logs: "Ya hay entrenamientos registrados con este ejercicio: no se puede cambiar entre fuerza y cardio.",
  sync: "La sincronización con Google Health usa este ejercicio: no se puede cambiar su tipo ni su tipo de cardio.",
} as const;

/**
 * Admin form of a library exercise (create or edit): name, category, type, cardio type,
 * equipment, prescription, description, guide lists (one per line) and the demo.
 * `typeLock`: why strength / cardio cannot change (someone logged it, or Google Health sync
 * imports into it; the latter also locks the cardio type), or null.
 */
export function ExerciseEditor({
  exerciseId,
  initial,
  categories,
  typeLock,
  storageEnabled,
  guideThumbnail,
}: {
  /** Absent: a new exercise. */
  exerciseId?: string;
  initial: EditorValues;
  categories: EditorCategory[];
  typeLock: keyof typeof TYPE_LOCK_REASONS | null;
  storageEnabled: boolean;
  guideThumbnail: string | null;
}) {
  const router = useRouter();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  const [type, setType] = useState<ExerciseType>(initial.type);
  const [categoryId, setCategoryId] = useState(initial.categoryId);
  const [media, setMedia] = useState<UploadedMedia | null>(initial.media);
  const [poster, setPoster] = useState<UploadedMedia | null>(initial.poster);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const onBusyChange = useCallback((busy: boolean) => setUploading(busy), []);
  const options = fitting(categories, type);
  const cardio = type === "cardio";
  const cardioTypeLocked = typeLock === "sync";

  function changeType(next: ExerciseType) {
    setType(next);
    // Keep a category that fits the new type.
    const fits = fitting(categories, next);
    if (!fits.some((c) => c.id === categoryId)) setCategoryId(fits[0]?.id ?? "");
  }

  // onSubmit (not a form action): React resets a form after its action, which would wipe the
  // admin's edits when saving fails.
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // An upload still running would be lost: the exercise would keep its previous demo.
    if (uploading) return;
    const form = new FormData(event.currentTarget);
    setError(null);
    const text = (key: string) => String(form.get(key) ?? "");
    const input = {
      name: text("name"),
      categoryId,
      type,
      cardioType: cardio ? (cardioTypeLocked ? initial.cardioType : ((text("cardioType") || null) as CardioType | null)) : null,
      equipment: text("equipment"),
      repMin: cardio ? 1 : toNumber(text("repMin")),
      repMax: cardio ? 1 : toNumber(text("repMax")),
      targetSets: cardio ? 1 : toNumber(text("targetSets")),
      incrementKg: cardio ? 0 : toNumber(text("incrementKg")),
      notes: text("notes"),
      instructions: lines(text("instructions")),
      tips: lines(text("tips")),
      commonMistakes: lines(text("commonMistakes")),
      mediaId: media?.id ?? null,
      posterMediaId: media?.kind === "video" ? (poster?.id ?? null) : null,
    };
    startTransition(async () => {
      if (exerciseId) {
        const result = await updateLibraryExerciseAction(exerciseId, input);
        if (!result.ok) return setError(result.error);
        show({ variant: "info", title: "Cambios guardados" });
        router.refresh();
        return;
      }
      const result = await createLibraryExerciseAction(input);
      if (!result.ok) return setError(result.error);
      show({ variant: "info", title: "Ejercicio agregado" });
      router.push(`/admin/ejercicios/${result.data.id}`);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <label className="flex flex-col gap-1.5">
        <span className="label">Nombre</span>
        <input name="name" required minLength={2} maxLength={80} defaultValue={initial.name} className="input" placeholder="Ej: Press de banca inclinado" />
      </label>

      {typeLock ? (
        <div className="flex flex-col gap-1.5">
          <span className="label">Tipo</span>
          <p className="t-meta flex items-start gap-2">
            <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              {cardio ? "Cardio" : "Fuerza"}. {TYPE_LOCK_REASONS[typeLock]}
            </span>
          </p>
        </div>
      ) : (
        <SegmentedControl
          label="Tipo de ejercicio"
          mode="toggle"
          active={type}
          onChange={(key) => changeType(key as ExerciseType)}
          items={[
            { key: "strength", label: "Fuerza" },
            { key: "cardio", label: "Cardio" },
          ]}
        />
      )}

      <label className="flex flex-col gap-1.5">
        <span className="label">Categoría</span>
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="input" required>
          {!options.some((c) => c.id === categoryId) && <option value="">Elige una categoría</option>}
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <span className="t-meta">{cardio ? "Los ejercicios de cardio van en categorías de cardio." : "Las categorías de cardio son solo para ejercicios de cardio."}</span>
      </label>

      {cardio && (
        <label className="flex flex-col gap-1.5">
          <span className="label">Tipo de cardio</span>
          <select name="cardioType" defaultValue={initial.cardioType ?? ""} className="input" disabled={cardioTypeLocked}>
            <option value="">Detectar por el nombre</option>
            {CARDIO_TYPES.map((t) => (
              <option key={t} value={t}>
                {CARDIO_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
          <span className="t-meta">
            {cardioTypeLocked ? "Lo fija la sincronización con Google Health." : "Solo la caminadora registra velocidad e inclinación."}
          </span>
        </label>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="label">Equipo</span>
        <input name="equipment" maxLength={60} defaultValue={initial.equipment} className="input" placeholder="Barra, mancuernas, máquina…" />
      </label>

      {!cardio && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="flex flex-col gap-1.5">
            <span className="label">Reps mín</span>
            <input name="repMin" inputMode="numeric" defaultValue={initial.repMin} className="input num" required />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label">Reps máx</span>
            <input name="repMax" inputMode="numeric" defaultValue={initial.repMax} className="input num" required />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label">Series</span>
            <input name="targetSets" inputMode="numeric" defaultValue={initial.targetSets} className="input num" required />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label">Salto kg</span>
            <input name="incrementKg" inputMode="decimal" defaultValue={String(initial.incrementKg).replace(".", ",")} className="input num" required />
          </label>
        </div>
      )}

      <MediaField
        media={media}
        poster={poster}
        guideThumbnail={guideThumbnail}
        cardio={cardio}
        storageEnabled={storageEnabled}
        onChange={setMedia}
        onPosterChange={setPoster}
        onBusyChange={onBusyChange}
      />

      <label className="flex flex-col gap-1.5">
        <span className="label">Descripción</span>
        <textarea name="notes" maxLength={500} rows={3} defaultValue={initial.notes} className="input min-h-24 py-3" placeholder="Una nota corta que se ve bajo el nombre" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="label">Pasos (uno por línea)</span>
        <textarea name="instructions" rows={6} defaultValue={initial.instructions.join("\n")} className="input min-h-36 py-3" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="label">Consejos clave (uno por línea)</span>
        <textarea name="tips" rows={3} defaultValue={initial.tips.join("\n")} className="input min-h-24 py-3" />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="label">Errores comunes (uno por línea)</span>
        <textarea name="commonMistakes" rows={3} defaultValue={initial.commonMistakes.join("\n")} className="input min-h-24 py-3" />
      </label>

      {error && <FormError>{error}</FormError>}
      <button type="submit" disabled={pending || uploading} className="btn-primary btn-lg w-full">
        {uploading ? "Esperando la subida…" : pending ? "Guardando…" : exerciseId ? "Guardar cambios" : "Agregar ejercicio"}
      </button>
    </form>
  );
}
