"use client";

import { Dumbbell, UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { grantTrainerAction, revokeTrainerAction } from "@/app/perfil/actions";
import { useToast } from "@/components/ui/Toast";

export interface TrainerItem {
  userId: string;
  label: string;
  source: "tnt" | "admin";
  tntStaffId: string | null;
  gymIds: string[];
  active: boolean;
}

/** "Entrenadores" (admins): TNT-granted trainers plus manual grants/revokes for testing. */
export function TrainersPanel({ trainers }: { trainers: TrainerItem[] }) {
  const router = useRouter();
  const { show } = useToast();
  const [email, setEmail] = useState("");
  const [staffId, setStaffId] = useState("");
  const [gymIds, setGymIds] = useState("");
  const [pending, startTransition] = useTransition();

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string, after?: () => void) =>
    startTransition(async () => {
      const result = await fn();
      if (!result.ok) return show({ variant: "error", title: result.error ?? "Algo salió mal." });
      show({ variant: "info", title: success });
      after?.();
      router.refresh();
    });

  return (
    <section>
      <h2 className="section-title">
        <Dumbbell className="size-4 text-accent" /> Entrenadores
      </h2>
      <div className="card flex flex-col gap-3">
        <p className="text-sm text-muted">
          Los entrenadores activos en TNT reciben el rol al entrar. Aquí puedes darlo o quitarlo a mano para pruebas (la persona debe haber entrado
          antes).
        </p>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            act(() => grantTrainerAction({ email, tntStaffId: staffId, gymIds }), "Rol de entrenador concedido", () => {
              setEmail("");
              setStaffId("");
              setGymIds("");
            });
          }}
        >
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="entrenador@example.com" className="input" aria-label="Email" />
          <div className="grid grid-cols-2 gap-2">
            <input value={staffId} onChange={(e) => setStaffId(e.target.value)} placeholder="Id staff TNT (opcional)" className="input" aria-label="Id de staff en TNT" />
            <input value={gymIds} onChange={(e) => setGymIds(e.target.value)} placeholder="Ids de sede, separados por comas" className="input" aria-label="Ids de sede" />
          </div>
          <button type="submit" className="btn-secondary" disabled={pending}>
            Dar rol de entrenador
          </button>
        </form>
        {trainers.length > 0 && (
          <ul className="flex flex-col divide-y divide-line">
            {trainers.map((t) => (
              <li key={t.userId} className="flex items-center gap-2 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{t.label}</span>
                  <span className="block text-xs text-muted">
                    {t.source === "tnt" ? "TNT" : "Manual"}
                    {t.gymIds.length > 0 && <> · sedes {t.gymIds.join(", ")}</>}
                    {/* Revoked rows with source "admin" were revoked by an admin: TNT does not re-grant them. */}
                    {!t.active && (t.source === "admin" ? <> · retirado por un admin</> : <> · revocado por TNT</>)}
                  </span>
                </span>
                {t.active && (
                  <button
                    type="button"
                    disabled={pending}
                    aria-label={`Quitar el rol a ${t.label}`}
                    className="flex size-10 items-center justify-center rounded-xl text-danger hover:bg-raised"
                    onClick={() => act(() => revokeTrainerAction(t.userId), "Rol de entrenador retirado")}
                  >
                    <UserMinus className="size-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
