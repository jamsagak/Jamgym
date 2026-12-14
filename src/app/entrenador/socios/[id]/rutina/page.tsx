import type { Metadata } from "next";
import { ClipboardList } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { RoutineDraftEditor, type RoutineDraft } from "@/components/trainer/RoutineDraftEditor";
import { UserFacingError } from "@/server/errors";
import { getLibraryPickerCatalog } from "@/server/routines/editor";
import {
  openMemberRoutineEditor,
  openRoutineAdjustEditor,
  type MemberRoutineEditor,
  type OpenProposal,
  type RoutineAdjustEditor,
} from "@/server/trainer/assignments";
import { getTrainerContext } from "@/server/trainer/profiles";
import { requestMeta } from "@/server/trainer/requestMeta";
import { getTemplate } from "@/server/trainer/templates";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Rutina para el socio" };

/**
 * `/entrenador/socios/<id>/rutina[?plantilla=<templateId> | ?propuesta=<routineId> | ?ajustar=1]`:
 * prepare a routine for a member (from scratch or from a template, tweaked before
 * sending), edit a proposal the member has not answered yet, or adjust the member's current
 * routine ("Editar rutina": prefilled with it, sent as a proposal; when this trainer already
 * has an unanswered proposal for the member, that one is edited instead).
 */
export default async function MemberRoutinePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ plantilla?: string; propuesta?: string; ajustar?: string }>;
}) {
  const user = await requireUser();
  const trainer = await getTrainerContext(user);
  const id = decodeURIComponent((await params).id);
  const { plantilla, propuesta, ajustar } = await searchParams;
  const back = `/entrenador/socios/${encodeURIComponent(id)}`;

  try {
    if (!trainer) throw new UserFacingError("Esta sección es para entrenadores de TNT.");
    // Scope check + audit ("view", with the routine's or proposal's id when one is opened).
    const meta = await requestMeta();
    const adjusting = ajustar === "1" && !propuesta;
    const opened: MemberRoutineEditor & Partial<Pick<RoutineAdjustEditor, "routine">> = adjusting ? await openRoutineAdjustEditor(trainer, id, meta) : await openMemberRoutineEditor(trainer, id, propuesta || null, meta);
    const { scope } = opened;
    const proposal: OpenProposal | null = opened.proposal;
    const catalog = await getLibraryPickerCatalog();
    let draft: RoutineDraft = { name: "", description: "", level: "beginner", goal: "general", shared: false, days: [] };
    let names: Record<string, string> = opened.names;
    let templateId: string | null = null;
    let proposalId: string | null = null;
    let adjustsRoutineId: string | null = null;
    if (proposal) {
      proposalId = proposal.id;
      draft = { ...draft, name: proposal.name, days: proposal.days };
    } else if (opened.routine) {
      adjustsRoutineId = opened.routine.id;
      draft = { ...draft, name: opened.routine.name, days: opened.routine.days };
    } else if (plantilla) {
      const template = await getTemplate(trainer, plantilla);
      templateId = template.id;
      names = template.names;
      draft = {
        ...draft,
        name: template.name,
        level: template.level,
        goal: template.goal,
        days: template.days.map(({ dayOfWeek, title, exercises }) => ({ dayOfWeek, title, exercises })),
      };
    }
    return (
      <RoutineDraftEditor
        target={{
          kind: "member",
          tntMemberId: scope.tntMemberId,
          memberName: scope.displayName,
          templateId,
          proposalId,
          adjustsRoutineId,
          proposalAdjusts: proposal?.adjusts ?? false,
          // Opened from "Editar rutina" but an unanswered proposal exists: say that this is what is edited.
          reusedProposal: adjusting && proposal !== null,
        }}
        initial={draft}
        catalog={catalog}
        names={names}
        backHref={back}
      />
    );
  } catch (error) {
    if (!(error instanceof UserFacingError)) throw error;
    return (
      <main>
        <PageHeader title="Rutina para el socio" back={{ fallback: back }} />
        <div className="card">
          <EmptyState compact icon={ClipboardList} title="No disponible" body={error.message} />
        </div>
      </main>
    );
  }
}
