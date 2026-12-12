"use client";

import { CalendarPlus, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { sendTrainingInviteAction } from "@/app/juntos/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import { DAY_NAMES_ES } from "@/domain/dates";
import { INVITE_NOTE_MAX } from "@/domain/together";
import type { CommonDays } from "@/server/together/commonDays";
import { dayLabel } from "./format";

/** "Invitar a entrenar": pick a date (common days first), a time and an optional note. */
export function InviteToTrainSheet({
  username,
  displayName,
  common,
  today,
  maxDate,
  className = "btn-primary flex-1",
}: {
  username: string;
  displayName: string;
  common: CommonDays;
  /** Server date (YYYY-MM-DD): the earliest allowed session date. */
  today: string;
  /** Last allowed session date (today + invite horizon). */
  maxDate: string;
  className?: string;
}) {
  const { show } = useToast();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(common.suggestions[0] ?? today);
  const [time, setTime] = useState("");
  const [note, setNote] = useState("");
  const [pending, startTransition] = useTransition();

  const send = () =>
    startTransition(async () => {
      const result = await sendTrainingInviteAction(username, date, time, note);
      if (!result.ok) {
        show({ title: result.error, variant: "error" });
        return;
      }
      show({ title: "Invitación enviada", description: `Te avisaremos cuando ${displayName} responda.`, variant: "info" });
      setOpen(false);
      setTime("");
      setNote("");
      router.refresh();
    });

  const commonDaysText =
    common.reason === "no_routine"
      ? "Crea tu rutina para ver los días que entrenan los dos."
      : common.reason === "no_shared_routine"
        ? "Sin días en común visibles."
        : common.days.length === 0
          ? "Sus rutinas no tienen días en común."
          : common.days.map((d) => DAY_NAMES_ES[d]).join(", ");

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <CalendarPlus className="size-4" /> Invitar a entrenar
      </button>
      {open && (
        <BottomSheet
          title={`Entrenar con ${displayName}`}
          subtitle="Elige el día y la hora. Podrás cancelarlo más tarde."
          onClose={() => setOpen(false)}
          footer={
            <button type="button" className="btn-primary w-full" disabled={pending || !date || !time} onClick={send}>
              <Send className="size-4" /> Enviar invitación
            </button>
          }
        >
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (date && time) send();
            }}
          >
            <div className="flex flex-col gap-2">
              <p className="label">Días en común</p>
              <p className="text-sm text-muted">{commonDaysText}</p>
              {common.suggestions.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {common.suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={date === s}
                      onClick={() => setDate(s)}
                      className={`chip px-3 py-1.5 text-sm ${date === s ? "bg-brand text-on-brand" : "hover:bg-line-strong"}`}
                    >
                      {dayLabel(s, today)}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="label">Día</span>
                <input type="date" required min={today} max={maxDate} value={date} onChange={(e) => setDate(e.target.value)} className="input" />
              </label>
              <label className="flex flex-col gap-1">
                <span className="label">Hora</span>
                <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} className="input" />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="label">Nota (opcional)</span>
              <textarea
                rows={2}
                maxLength={INVITE_NOTE_MAX}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ej.: pierna en el gym de siempre"
                className="input text-sm"
              />
            </label>
            <p className="text-xs text-muted">Si acepta, cada uno verá si el otro entrenó ese día (solo sí/no).</p>
          </form>
        </BottomSheet>
      )}
    </>
  );
}
