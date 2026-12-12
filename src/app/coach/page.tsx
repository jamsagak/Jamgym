import { ChatView } from "@/components/coach/ChatView";
import { isCoachEnabled } from "@/ai/coach";
import { COACH_ONBOARDING_MESSAGE } from "@/domain/coachRouting";
import { getRecentChatMessages } from "@/server/coach/chatRepository";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";
import { brand } from "@/brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Coach" };

export default async function CoachPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const user = await requireUser();
  const [messages, { start }] = await Promise.all([getRecentChatMessages(user.id, 50), searchParams]);
  return (
    <main className="flex flex-col gap-3">
      <header>
        <h1 className="text-2xl font-bold">{brand.coachName}</h1>
        <p className="text-sm text-muted">Cuéntale lo que entrenaste o pídele una rutina.</p>
      </header>
      <ChatView
        aiEnabled={isCoachEnabled() && coachEntitled(user)}
        autoSend={start === "onboarding" ? COACH_ONBOARDING_MESSAGE : undefined}
        initialMessages={messages.map((m) => ({ id: m.id, role: m.role, content: m.content }))}
      />
    </main>
  );
}
