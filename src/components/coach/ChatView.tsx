"use client";

import { Bot, SendHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AchievementBadge } from "@/components/game/AchievementBadge";
import { useToast } from "@/components/ui/Toast";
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
  "Hice press de banca 3x10 con 15 kg, la última costó",
  "¿Qué peso me toca hoy en sentadilla?",
  "Ármame una rutina de 3 días para hipertrofia",
];

export function ChatView({
  initialMessages,
  aiEnabled,
  autoSend,
}: {
  initialMessages: ChatMessage[];
  aiEnabled: boolean;
  /** Message sent automatically once on mount (e.g. after onboarding). */
  autoSend?: string;
}) {
  const router = useRouter();
  const { showAchievements } = useToast();
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const autoSent = useRef(false);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    if (!autoSend || autoSent.current) return;
    autoSent.current = true;
    // Drop ?start=… first so a refresh never sends it again.
    router.replace("/coach");
    if (aiEnabled) void send(autoSend);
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
      const data = (await res.json()) as { reply?: string; error?: string | boolean; achievements?: ChatAchievement[] };
      const reply = data.reply ?? (typeof data.error === "string" ? data.error : "No se pudo contactar con el coach.");
      const achievements = data.achievements ?? [];
      setMessages((m) => [...m, { id: `reply-${Date.now()}`, role: "assistant", content: reply, achievements }]);
      if (achievements.length) {
        showAchievements(achievements);
        router.refresh();
      }
    } catch {
      setMessages((m) => [
        ...m,
        { id: `err-${Date.now()}`, role: "assistant", content: "No hay conexión con el servidor. Inténtalo de nuevo." },
      ]);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {!aiEnabled && (
        <p className="rounded-xl border border-warning/30 bg-warning/10 p-3 text-sm text-warning-soft">
          El coach con IA no está configurado (falta ANTHROPIC_API_KEY). El resto de la app funciona con normalidad.
        </p>
      )}

      <div className="flex min-h-[50dvh] flex-col gap-3">
        {messages.length === 0 && (
          <div className="card flex flex-col gap-2 text-sm text-ink-2">
            <p className="flex items-center gap-2 font-medium">
              <Bot className="size-5 text-accent" /> ¡Hola! Soy {brand.coachName}, tu coach. Prueba con:
            </p>
            {SUGGESTIONS.map((s) => (
              <button key={s} type="button" onClick={() => send(s)} className="chip w-fit text-left hover:bg-line-strong">
                {s}
              </button>
            ))}
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`flex flex-col gap-2 ${m.role === "user" ? "items-end" : "items-start"}`}>
            <div
              className={`max-w-[85%] min-w-0 rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed break-words ${
                m.role === "user"
                  ? "rounded-br-sm bg-brand whitespace-pre-wrap text-on-brand"
                  : "rounded-bl-sm bg-raised text-ink"
              }`}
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
          <div className="flex items-center gap-1.5 self-start rounded-2xl rounded-bl-sm bg-raised px-4 py-3" aria-label="El coach está escribiendo">
            {[0, 150, 300].map((delay) => (
              <span key={delay} className="size-2 animate-bounce rounded-full bg-muted" style={{ animationDelay: `${delay}ms` }} />
            ))}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(input);
        }}
        className="sticky bottom-24 flex items-end gap-2 rounded-2xl border border-line bg-surface p-2"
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
          className="max-h-32 flex-1 resize-none bg-transparent px-2 py-2 text-base outline-none placeholder:text-dim"
          aria-label="Mensaje para el coach"
        />
        <button type="submit" disabled={sending || !input.trim()} className="btn-primary px-3" aria-label="Enviar">
          <SendHorizontal className="size-5" />
        </button>
      </form>
    </div>
  );
}
