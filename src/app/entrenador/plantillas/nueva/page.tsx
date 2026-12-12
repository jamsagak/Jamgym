import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RoutineDraftEditor } from "@/components/trainer/RoutineDraftEditor";
import { getLibraryPickerCatalog } from "@/server/routines/editor";
import { getTrainerContext } from "@/server/trainer/profiles";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Nueva plantilla" };

export default async function NewTemplatePage() {
  const user = await requireUser();
  const trainer = await getTrainerContext(user);
  if (!trainer) redirect("/entrenador");
  const catalog = await getLibraryPickerCatalog();
  return (
    <RoutineDraftEditor
      target={{ kind: "template", templateId: null, canShare: trainer.gymIds.length > 0 }}
      initial={{ name: "", description: "", level: "beginner", goal: "general", shared: false, days: [] }}
      catalog={catalog}
      names={{}}
      backHref="/entrenador/plantillas"
    />
  );
}
