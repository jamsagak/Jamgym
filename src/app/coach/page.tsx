import { Sparkles } from "lucide-react";
import { after } from "next/server";
import { ChatView } from "@/components/coach/ChatView";
import { NewConversationButton } from "@/components/coach/NewConversationButton";
import { CoachNotConfiguredNotice, CoachPremiumCard, CoachTemporarilyUnavailableCard } from "@/components/coach/CoachUnavailable";
import { BackButton } from "@/components/ui/BackButton";
import { isCoachEnabled } from "@/ai/coach";
import { COACH_ONBOARDING_MESSAGE } from "@/domain/coachRouting";
import { coachCaps } from "@/lib/auth";
import { getCoachConversationStart, getRecentChatMessages, pruneOldChatMessages } from "@/server/coach/chatRepository";
import { checkCoachAccess } from "@/server/coach/usage";
import { requireUser } from "@/server/users/currentUser";
import { coachEntitled } from "@/server/users/service";
import { brand } from "@/brand";

export const dynamic = "force-dynamic";
export const metadata = { title: "Coach" };

export default async function CoachPage({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const user = await requireUser();
  // Only people with the coach get the chat. Members never see configuration details:
  // without credentials admins get a short notice, members who have the coach a neutral
  // "not available" card and everyone else the premium card.
  const entitled = coachEntitled(user);
  const chatOn = isCoachEnabled() && entitled;
  const [messages, { start }, access, conversationStart] = await Promise.all([
    chatOn ? getRecentChatMessages(user.id, 50) : Promise.resolve([]),
    searchParams,
    chatOn ? checkCoachAccess(user) : Promise.resolve(null),
    chatOn ? getCoachConversationStart(user.id) : Promise.resolve(null),
  ]);
  // Retention: coach messages older than 90 days are deleted, after the response is sent.
  if (chatOn) after(() => pruneOldChatMessages(user.id).then(() => undefined));
  // Messages left today (members only; admins are unlimited and see no counter).
  const remaining = access?.allowed ? access.remaining : access?.reason === "limit" ? 0 : null;
  const quota = remaining === null ? null : { remaining, limit: coachCaps().dailyMessages };
  return (
    <main className="flex flex-col gap-4">
      <header className="sticky top-0 z-20 -mx-4 -mt-[max(1rem,env(safe-area-inset-top))] flex items-center gap-3 glass-bar px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-xl">
        <BackButton fallback="/" />
        <span
          aria-hidden="true"
          className="flex size-10 shrink-0 items-center justify-center rounded-full text-on-brand ring-1 ring-highlight"
          style={{ backgroundImage: "var(--gradient-cta)" }}
        >
          <Sparkles className="size-5" strokeWidth={2} />
        </span>
        <div className="min-w-0">
          <h1 className="t-headline truncate font-sans">{brand.coachName}</h1>
          <p className="t-meta">Tu entrenador con IA</p>
        </div>
        {chatOn && messages.length > 0 && <NewConversationButton />}
      </header>
      {chatOn ? (
        <ChatView
          // A new conversation remounts the chat with its (empty) history.
          key={conversationStart?.toISOString() ?? "all"}
          autoSend={start === "onboarding" ? COACH_ONBOARDING_MESSAGE : undefined}
          initialMessages={messages.map((m) => ({ id: m.id, role: m.role, content: m.content }))}
          quota={quota}
        />
      ) : user.isAdmin ? (
        <CoachNotConfiguredNotice />
      ) : entitled ? (
        <CoachTemporarilyUnavailableCard />
      ) : (
        <CoachPremiumCard />
      )}
    </main>
  );
}
