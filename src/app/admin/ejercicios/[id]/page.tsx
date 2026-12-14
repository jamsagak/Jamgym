import { Eye } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminOnly } from "@/components/admin/AdminOnly";
import { ArchiveExerciseControl } from "@/components/admin/exercises/ArchiveExerciseControl";
import { ExerciseEditor } from "@/components/admin/exercises/ExerciseEditor";
import { PageHeader } from "@/components/ui/PageHeader";
import { exerciseThumbnail, mediaUrl } from "@/domain/exerciseMedia";
import { getLibraryExerciseForAdmin } from "@/server/exercises/admin";
import { listCategories } from "@/server/exercises/categories";
import { UserFacingError } from "@/server/errors";
import { isMediaStorageEnabled } from "@/server/media/storage";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Editar ejercicio" };

/** Admins: edit a library exercise (info, category, demo), archive or restore it. */
export default async function AdminExerciseEditPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!user.isAdmin) return <AdminOnly title="Editar ejercicio" />;
  const { id } = await params;
  const detail = await getLibraryExerciseForAdmin(user, id).catch((error: unknown) => {
    if (error instanceof UserFacingError) return null;
    throw error;
  });
  if (!detail) notFound();
  const { exercise } = detail;
  const categories = await listCategories();

  return (
    <main>
      <PageHeader
        title={exercise.name}
        eyebrow={exercise.archived ? "Archivado" : "Editar ejercicio"}
        back={{ fallback: "/admin/ejercicios", label: "Volver a Ejercicios" }}
        action={
          !exercise.archived ? (
            <Link href={`/ejercicios/${exercise.id}`} className="btn-icon hover:text-ink" aria-label="Ver como socio" title="Ver como socio">
              <Eye className="size-5" aria-hidden="true" />
            </Link>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-8">
        <ExerciseEditor
          key={exercise.adminEditedAt?.toISOString() ?? exercise.id}
          exerciseId={exercise.id}
          categories={categories.map((c) => ({ id: c.id, name: c.name, muscleGroup: c.muscleGroup }))}
          typeLock={detail.syncLocked ? "sync" : detail.hasLogs ? "logs" : null}
          storageEnabled={isMediaStorageEnabled()}
          guideThumbnail={exerciseThumbnail({ guideImages: exercise.guideImages })}
          initial={{
            name: exercise.name,
            categoryId: detail.categoryId ?? "",
            type: exercise.type,
            cardioType: exercise.cardioType,
            equipment: exercise.equipment,
            repMin: exercise.repMin,
            repMax: exercise.repMax,
            targetSets: exercise.targetSets,
            incrementKg: exercise.incrementKg,
            notes: exercise.notes,
            instructions: exercise.instructions ?? [],
            tips: exercise.tips ?? [],
            commonMistakes: exercise.commonMistakes ?? [],
            media: exercise.mediaId && detail.mediaKind ? { id: exercise.mediaId, kind: detail.mediaKind, url: mediaUrl(exercise.mediaId) } : null,
            poster:
              exercise.posterMediaId && detail.posterKind ? { id: exercise.posterMediaId, kind: detail.posterKind, url: mediaUrl(exercise.posterMediaId) } : null,
          }}
        />
        <ArchiveExerciseControl exerciseId={exercise.id} name={exercise.name} archived={exercise.archived} activeRoutines={detail.activeRoutines} />
      </div>
    </main>
  );
}
