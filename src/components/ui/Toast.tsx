"use client";

import { CircleAlert, Trophy, X } from "lucide-react";
import { createContext, useCallback, useContext, useState } from "react";
import { IconTile } from "./IconTile";

interface Toast {
  id: number;
  title: string;
  description?: string;
  /** Achievement XP, shown as a reward chip. */
  xp?: number;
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
        show({ variant: "achievement", title: "¡Nuevo logro!", description: a.title, xp: a.xp });
      }
    },
    [show],
  );

  return (
    <ToastContext.Provider value={{ show, showAchievements }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 mx-auto flex max-w-md flex-col gap-2 px-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`animate-toast-in pointer-events-auto flex items-center gap-3 rounded-card border bg-overlay p-3 shadow-card ${
              t.variant === "error" ? "border-danger/40" : "border-hairline"
            }`}
          >
            {t.variant === "achievement" && <IconTile icon={Trophy} tone="reward" />}
            {t.variant === "error" && <CircleAlert className="size-5 shrink-0 text-danger" aria-hidden="true" />}
            <div className="min-w-0 flex-1">
              <p className="t-headline text-[15px]">{t.title}</p>
              {t.description &&
                (t.variant === "achievement" && t.xp !== undefined ? (
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-2">
                    {t.description}
                    <span className="chip-reward num">+{t.xp} XP</span>
                  </p>
                ) : (
                  <p className="text-sm text-ink-2">{t.description}</p>
                ))}
            </div>
            <button type="button" aria-label="Cerrar" onClick={() => dismiss(t.id)} className="btn-icon">
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
