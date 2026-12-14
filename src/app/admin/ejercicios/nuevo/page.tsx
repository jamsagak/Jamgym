import { AdminOnly } from "@/components/admin/AdminOnly";
import { ExerciseEditor } from "@/components/admin/exercises/ExerciseEditor";
import { PageHeader } from "@/components/ui/PageHeader";
import { listCategories } from "@/server/exercises/categories";
import { isMediaStorageEnabled } from "@/server/media/storage";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Agregar ejercicio" };

/** Admins: a new exercise for the shared library. */
export default async function AdminNewExercisePage() {
  const user = await requireUser();
  if (!user.isAdmin) return <AdminOnly title="Agregar ejercicio" />;
  const categories = await listCategories();
  const first = categories.find((c) => c.muscleGroup !== "cardio") ?? categories[0];

  return (
    <main>
      <PageHeader title="Agregar ejercicio" subtitle="Lo verán todos los socios" back={{ fallback: "/admin/ejercicios", label: "Volver a Ejercicios" }} />
      <ExerciseEditor
        categories={categories.map((c) => ({ id: c.id, name: c.name, muscleGroup: c.muscleGroup }))}
        typeLock={null}
        storageEnabled={isMediaStorageEnabled()}
        guideThumbnail={null}
        initial={{
          name: "",
          categoryId: first?.id ?? "",
          type: "strength",
          cardioType: null,
          equipment: "",
          repMin: 8,
          repMax: 12,
          targetSets: 3,
          incrementKg: 2.5,
          notes: "",
          instructions: [],
          tips: [],
          commonMistakes: [],
          media: null,
          poster: null,
        }}
      />
    </main>
  );
}
