import { ExerciseBrowser } from "@/components/exercises/ExerciseBrowser";
import { NewExerciseForm } from "@/components/exercises/NewExerciseForm";
import { listExercises } from "@/server/exercises/service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ejercicios · Jamgym" };

export default async function ExercisesPage() {
  const exercises = await listExercises();
  return (
    <main className="flex flex-col gap-5">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Ejercicios</h1>
        <span className="chip">{exercises.length}</span>
      </header>
      <NewExerciseForm />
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
