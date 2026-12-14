import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SavedDayEditor } from "@/components/routine/SavedDayEditor";
import { getOwnRoutineDayEditorData } from "@/server/routines/editor";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Editar día" };

/** `/rutina/guardadas/<id>/editar?dia=<1-7>`: edits one training day of a saved routine. */
export default async function EditSavedDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ dia?: string }>;
}) {
  const user = await requireUser();
  const [{ id }, { dia }] = await Promise.all([params, searchParams]);
  const day = Number.parseInt(dia ?? "", 10);
  const data = Number.isInteger(day) && day >= 1 && day <= 7 ? await getOwnRoutineDayEditorData(user.id, id, day) : null;
  if (!data) redirect(`/rutina/guardadas/${encodeURIComponent(id)}`);
  return <SavedDayEditor key={`${data.routineId}:${data.dayOfWeek}`} data={data} />;
}
