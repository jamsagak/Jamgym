import { ExerciseBrowser } from "@/components/exercises/ExerciseBrowser";
import { NewExerciseForm } from "@/components/exercises/NewExerciseForm";
import { preloadTabTopBar, TabTopBar } from "@/components/nav/TabTopBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { categoryAnchor, orderCategories } from "@/domain/exerciseCategories";
import { listCategories } from "@/server/exercises/categories";
import { listExerciseCatalog } from "@/server/exercises/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ejercicios" };

export default async function ExercisesPage() {
  const user = await requireUser();
  preloadTabTopBar(user.id);
  const [exercises, categories] = await Promise.all([listExerciseCatalog(user.id), listCategories()]);
  return (
    <main>
      <TabTopBar />
      <PageHeader
        title="Ejercicios"
        subtitle={
          <>
            <span className="num">{exercises.length}</span> ejercicios
          </>
        }
        action={<NewExerciseForm />}
      />
      <ExerciseBrowser
        exercises={exercises}
        categories={orderCategories(categories).map((c) => ({
          id: c.id,
          name: c.name,
          muscleGroup: c.muscleGroup,
          sortOrder: c.sortOrder,
          isDefault: c.isDefault,
          anchor: categoryAnchor(c),
        }))}
      />
    </main>
  );
}
