"use client";

import { CircleAlert, Trophy, X } from "lucide-react";
import { createContext, useCallback, useContext, useState } from "react";

interface Toast {
  id: number;
  title: string;
  description?: string;
  variant: "achievement" | "info" | "error";
}

interface ToastApi {
  show: (toast: Omit<Toast, "id">) => void;
  showAchievements: (achievements: { title: string; xp: number }[]) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

let nextId = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const show = useCallback(
    (toast: Omit<Toast, "id">) => {
      const id = nextId++;
      setToasts((t) => [...t, { ...toast, id }]);
      setTimeout(() => dismiss(id), toast.variant === "achievement" ? 6000 : 4000);
    },
    [dismiss],
  );

  const showAchievements = useCallback(
    (achievements: { title: string; xp: number }[]) => {
      for (const a of achievements) {
        show({ variant: "achievement", title: "¡Nuevo logro!", description: `${a.title} · +${a.xp} XP` });
      }
    },
    [show],
  );

  return (
    <ToastContext.Provider value={{ show, showAchievements }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-50 mx-auto flex max-w-md flex-col gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`animate-toast-in pointer-events-auto flex items-start gap-3 rounded-2xl border p-3 shadow-xl ${
              t.variant === "achievement"
                ? "border-amber-400/60 bg-surface bg-gradient-to-r from-amber-950 to-surface"
                : t.variant === "error"
                  ? "border-danger/50 bg-surface"
                  : "border-line-strong bg-surface"
            }`}
          >
            {t.variant === "achievement" && <Trophy className="mt-0.5 size-5 shrink-0 text-amber-300" />}
            {t.variant === "error" && <CircleAlert className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden="true" />}
            <div className="flex-1">
              <p className="font-semibold">{t.title}</p>
              {t.description && <p className="text-sm text-ink-2">{t.description}</p>}
            </div>
            <button aria-label="Cerrar" onClick={() => dismiss(t.id)} className="text-faint hover:text-ink-2">
              <X className="size-4" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
