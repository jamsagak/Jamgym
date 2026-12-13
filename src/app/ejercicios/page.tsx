import { ExerciseBrowser } from "@/components/exercises/ExerciseBrowser";
import { NewExerciseForm } from "@/components/exercises/NewExerciseForm";
import { preloadTabTopBar, TabTopBar } from "@/components/nav/TabTopBar";
import { PageHeader } from "@/components/ui/PageHeader";
import { listExercises } from "@/server/exercises/service";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ejercicios" };

export default async function ExercisesPage() {
  const user = await requireUser();
  preloadTabTopBar(user.id);
  const exercises = await listExercises(user.id);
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
        exercises={exercises.map((e) => ({
          id: e.id,
          name: e.name,
          type: e.type,
          muscleGroup: e.muscleGroup,
          equipment: e.equipment,
          thumbnail: e.guideImages?.[0] ?? null,
        }))}
      />
    </main>
  );
}
