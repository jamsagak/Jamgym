"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setAttendanceGoalAction } from "@/app/perfil/actions";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";

const GOALS = [1, 2, 3, 4, 5, 6, 7] as const;

/** "Mi meta: 3 días por semana": the weekly visits goal, saved on tap (applies from this week on). */
export function AttendanceGoalPicker({ goal }: { goal: number }) {
  const { show, showAchievements } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [current, setCurrent] = useState(goal);

  const choose = (key: string) => {
    const next = Number(key);
    if (next === current) return;
    const previous = current;
    setCurrent(next);
    startTransition(async () => {
      const result = await setAttendanceGoalAction(next);
      if (!result.ok) {
        setCurrent(previous);
        show({ title: result.error, variant: "error" });
        return;
      }
      show({ title: "Meta guardada", description: "Cuenta desde esta semana.", variant: "info" });
      if (result.data.unlocked.length) showAchievements(result.data.unlocked);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="label">
        Mi meta: <span className="num">{current}</span> {current === 1 ? "día" : "días"} por semana
      </p>
      <SegmentedControl
        mode="toggle"
        label="Días por semana que quieres ir al gym"
        items={GOALS.map((n) => ({ key: String(n), label: String(n) }))}
        active={String(current)}
        onChange={choose}
        disabled={pending}
      />
    </div>
  );
}
