import { ChatView } from "@/components/coach/ChatView";
import { isCoachEnabled } from "@/ai/coach";
import { getRecentChatMessages } from "@/server/coach/chatRepository";

export const dynamic = "force-dynamic";
export const metadata = { title: "Coach · Jamgym" };

export default async function CoachPage() {
  const messages = await getRecentChatMessages(50);
  return (
    <main className="flex flex-col gap-3">
      <header>
        <h1 className="text-2xl font-bold">Coach</h1>
        <p className="text-sm text-zinc-400">Cuéntale lo que entrenaste o pídele una rutina.</p>
      </header>
      <ChatView
        aiEnabled={isCoachEnabled()}
        initialMessages={messages.map((m) => ({ id: m.id, role: m.role, content: m.content }))}
      />
    </main>
  );
}
