import { ChatView } from "@/components/coach/ChatView";
import { isCoachEnabled } from "@/ai/coach";
import { getRecentChatMessages } from "@/server/coach/chatRepository";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata = { title: "Coach · Jamgym" };

/** Sent once, automatically, right after the onboarding questionnaire. */
const ONBOARDING_MESSAGE = "Acabo de completar mi cuestionario. Analiza mi perfil, explícame mis guías y créame la rutina.";

export default async function CoachPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const user = await requireUser();
  const [messages, { start }] = await Promise.all([getRecentChatMessages(user.id, 50), searchParams]);
  return (
    <main className="flex flex-col gap-3">
      <header>
        <h1 className="text-2xl font-bold">Coach</h1>
        <p className="text-sm text-zinc-400">Cuéntale lo que entrenaste o pídele una rutina.</p>
      </header>
      <ChatView
        aiEnabled={isCoachEnabled() && !user.coachDisabled}
        autoSend={start === "onboarding" ? ONBOARDING_MESSAGE : undefined}
        initialMessages={messages.map((m) => ({ id: m.id, role: m.role, content: m.content }))}
      />
    </main>
  );
}
