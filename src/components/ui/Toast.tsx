"use client";

import { ChevronRight, CircleAlert, Trophy, X } from "lucide-react";
import Link from "next/link";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { formatInteger } from "@/lib/formatNumber";
import { planAchievementToasts, type AchievementItem } from "./achievementToasts";
import { IconTile } from "./IconTile";

interface Toast {
  id: number;
  title: string;
  description?: string;
  /** Achievement XP, shown as a reward chip. */
  xp?: number;
  variant: "achievement" | "info" | "error";
  /** Achievements this toast stands for (one, or several in a summary). */
  items?: AchievementItem[];
  /** Link shown on the toast ("Ver logros"). */
  href?: string;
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
  // Mirror of `toasts` updated synchronously, so two bursts in a row see each other.
  const listRef = useRef<Toast[]>([]);
  const commit = useCallback((next: Toast[]) => {
    listRef.current = next;
    setToasts(next);
  }, []);

  const dismiss = useCallback((id: number) => commit(listRef.current.filter((x) => x.id !== id)), [commit]);

  const show = useCallback(
    (toast: Omit<Toast, "id">) => {
      const id = nextId++;
      commit([...listRef.current, { ...toast, id }]);
      setTimeout(() => dismiss(id), toast.variant === "achievement" ? 6000 : 4000);
    },
    [commit, dismiss],
  );

  /** One toast per achievement while they are few; a burst becomes one summary with a link to Logros. */
  const showAchievements = useCallback(
    (achievements: AchievementItem[]) => {
      if (!achievements.length) return;
      const onScreen = listRef.current.filter((t) => t.variant === "achievement");
      const plan = planAchievementToasts(
        onScreen.flatMap((t) => t.items ?? []),
        achievements.map(({ title, xp }) => ({ title, xp })),
      );
      if (plan.kind === "single") {
        for (const a of plan.items) show({ variant: "achievement", title: "¡Nuevo logro!", description: a.title, xp: a.xp, items: [a] });
        return;
      }
      commit(listRef.current.filter((t) => t.variant !== "achievement"));
      show({ variant: "achievement", title: plan.title, description: plan.description, xp: plan.xp, items: plan.items, href: "/logros" });
    },
    [commit, show],
  );

  return (
    <ToastContext.Provider value={{ show, showAchievements }}>
      {children}
      {/* Above bottom sheets (z-[70]) so a toast fired from a sheet is not hidden by its backdrop; below the skip link (z-[90]). */}
      <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[80] mx-auto flex max-w-md flex-col gap-2 px-4">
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
                    <span className="chip-reward num">+{formatInteger(t.xp)} XP</span>
                  </p>
                ) : (
                  <p className="text-sm text-ink-2">{t.description}</p>
                ))}
              {t.href && (
                <Link href={t.href} onClick={() => dismiss(t.id)} className="mt-1.5 inline-flex min-h-8 items-center gap-0.5 text-sm font-semibold text-accent">
                  Ver logros <ChevronRight className="size-4" aria-hidden="true" />
                </Link>
              )}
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
