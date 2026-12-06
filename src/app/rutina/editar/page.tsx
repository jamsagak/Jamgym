import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DayEditor } from "@/components/routine/DayEditor";
import { getDayEditorData } from "@/server/routines/editor";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Editar día · Jamgym" };

/** `/rutina/editar?dia=<1-7>`: edits one training day of the active routine. */
export default async function EditDayPage({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const day = Number.parseInt((await searchParams).dia ?? "", 10);
  const data = Number.isInteger(day) && day >= 1 && day <= 7 ? await getDayEditorData(day) : null;
  if (!data) redirect("/rutina");
  return <DayEditor key={`${data.routineId}:${data.dayOfWeek}`} data={data} />;
}
