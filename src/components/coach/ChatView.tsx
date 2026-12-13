"use client";

import { CalendarDays, ClipboardCheck, Loader2, SendHorizontal, Sparkles, Weight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AchievementBadge } from "@/components/game/AchievementBadge";
import { IconTile } from "@/components/ui/IconTile";
import { useToast } from "@/components/ui/Toast";
import { useReducedMotion } from "@/components/ui/useReducedMotion";
import { coachQuotaLabel } from "@/domain/coachQuota";
import { Markdown } from "./Markdown";
import { brand } from "@/brand";

interface ChatAchievement {
  code: string;
  title: string;
  xp: number;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  achievements?: ChatAchievement[];
}

const SUGGESTIONS = [
  { text: "Hice press de banca 3x10 con 15 kg, la última costó", icon: ClipboardCheck },
  { text: "¿Qué peso me toca hoy en sentadilla?", icon: Weight },
  { text: "Ármame una rutina de 3 días para hipertrofia", icon: CalendarDays },
];

/** The coach chat. Rendered only for people who may use the coach (see app/coach/page.tsx). */
export function ChatView({
  initialMessages,
  autoSend,
  quota: initialQuota = null,
}: {
  initialMessages: ChatMessage[];
  /** Message sent automatically once on mount (e.g. after onboarding). */
  autoSend?: string;
  /** Messages left today and the daily limit (members only; null = unlimited, no counter). */
  quota?: { remaining: number; limit: number } | null;
}) {
  const router = useRouter();
  const { showAchievements } = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [quota, setQuota] = useState(initialQuota);
  const bottomRef = useRef<HTMLDivElement>(null);
  const autoSent = useRef(false);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
  }, [messages, sending, reducedMotion]);

  useEffect(() => {
    if (!autoSend || autoSent.current) return;
    autoSent.current = true;
    // Drop ?start=… first so a refresh never sends it again.
    router.replace("/coach");
    void send(autoSend);
    // Runs once on mount; `send` is stable enough for a one-shot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending) return;
    setInput("");
    setMessages((m) => [...m, { id: `local-${Date.now()}`, role: "user", content: message }]);
    setSending(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message }),
      });
      const data = (await res.json()) as {
        reply?: string;
        error?: string | boolean;
        achievements?: ChatAchievement[];
        changed?: boolean;
        remaining?: number | null;
      };
      const left = data.remaining;
      if (typeof left === "number") setQuota((q) => (q ? { ...q, remaining: left } : q));
      const reply = data.reply ?? (typeof data.error === "string" ? data.error : "No se pudo contactar con el coach.");
      const achievements = data.achievements ?? [];
      setMessages((m) => [...m, { id: `reply-${Date.now()}`, role: "assistant", content: reply, achievements }]);
      if (achievements.length) showAchievements(achievements);
    } catch {
      setMessages((m) => [
        ...m,
        { id: `err-${Date.now()}`, role: "assistant", content: "No hay conexión con el servidor. Inténtalo de nuevo." },
      ]);
    } finally {
      setSending(false);
      // Every turn writes data: the chat history itself (the user message is saved before the
      // model runs, so even a failed turn) and maybe the routine, profile or logs. Drop the
      // client's cached pages so a later visit to /coach or any tab reads it fresh
      // (router.refresh clears the router cache; this mounted chat keeps its own state).
      router.refresh();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 pb-4">
        {messages.length === 0 && (
          <div className="flex flex-col gap-4 pt-2">
            <div className="flex flex-col items-center gap-3 py-4 text-center">
              <span className="relative flex size-16 items-center justify-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-1/2 size-36 -translate-x-1/2 -translate-y-1/2"
                  style={{
                    background: "radial-gradient(closest-side, color-mix(in oklab, var(--color-brand) 22%, transparent), transparent)",
                  }}
                />
                <span
                  aria-hidden="true"
                  className="relative flex size-16 items-center justify-center rounded-full text-on-brand shadow-glow ring-1 ring-highlight"
                  style={{ backgroundImage: "var(--gradient-cta)" }}
                >
                  <Sparkles className="size-7" strokeWidth={1.75} />
                </span>
              </span>
              <p className="t-headline text-lg">¡Hola! Soy {brand.coachName}, tu coach.</p>
              <p className="t-label">Prueba con</p>
            </div>
            <div className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s.text}
                  type="button"
                  onClick={() => send(s.text)}
                  className="card card-interactive t-body flex min-h-14 items-center gap-3 p-3 text-left text-ink last:min-[400px]:col-span-2"
                >
                  <IconTile icon={s.icon} />
                  <span className="min-w-0 flex-1">{s.text}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`anim-rise flex flex-col gap-2 ${m.role === "user" ? "items-end" : "items-start"}`}>
            <div
              className={`max-w-[85%] min-w-0 px-4 py-3 text-body break-words ${
                m.role === "user"
                  ? "rounded-card rounded-tr-md whitespace-pre-wrap text-on-brand shadow-glow"
                  : "rounded-card rounded-tl-md border border-hairline border-l-2 border-l-brand-strong bg-surface text-ink-2 shadow-card"
              }`}
              style={m.role === "user" ? { backgroundImage: "var(--gradient-cta)" } : undefined}
            >
              {m.role === "assistant" ? <Markdown>{m.content}</Markdown> : m.content}
            </div>
            {m.achievements?.map((a) => (
              <div key={a.code} className="w-[85%]">
                <AchievementBadge code={a.code} title={a.title} xp={a.xp} compact />
              </div>
            ))}
          </div>
        ))}

        {sending && (
          <div
            className="flex items-center gap-1.5 self-start rounded-card rounded-tl-md border border-hairline border-l-2 border-l-brand-strong bg-surface px-4 py-4"
            role="status"
            aria-label="El coach está escribiendo"
          >
            {[0, 150, 300].map((delay) => (
              <span
                key={delay}
                className="size-2 rounded-full bg-muted motion-safe:animate-bounce"
                style={{ animationDelay: `${delay}ms` }}
              />
            ))}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div
        className="fixed inset-x-0 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom))] z-30 px-4 pt-6 pb-3"
        style={{ background: "linear-gradient(to top, var(--brand-canvas) 60%, transparent)" }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
          className="mx-auto flex max-w-xl items-end gap-2 rounded-[1.5rem] border border-hairline bg-overlay p-1.5 shadow-card transition duration-(--dur-fast) focus-within:border-line-strong focus-within:ring-2 focus-within:ring-brand/30"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send(input);
              }
            }}
            rows={1}
            placeholder="Escribe a tu coach…"
            className="max-h-32 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 text-base text-ink outline-none placeholder:text-dim"
            aria-label="Mensaje para el coach"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="btn size-11 shrink-0 rounded-full bg-(image:--gradient-cta) text-on-brand shadow-glow disabled:bg-raised disabled:bg-none disabled:text-dim disabled:shadow-none"
            aria-label="Enviar"
          >
            {sending ? (
              <Loader2 className="size-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            ) : (
              <SendHorizontal className="size-5" aria-hidden="true" />
            )}
          </button>
        </form>
        {quota && (
          <p className={`mx-auto mt-1.5 max-w-xl px-3 text-center text-xs ${quota.remaining <= 0 ? "text-warning" : "text-muted"}`} aria-live="polite">
            {coachQuotaLabel(quota.remaining, quota.limit)}
          </p>
        )}
      </div>
    </div>
  );
}
