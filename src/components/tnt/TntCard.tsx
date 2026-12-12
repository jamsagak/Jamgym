"use client";

import { BadgeCheck, ChevronRight, IdCard, QrCode, Unlink } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { unlinkTntAction } from "@/app/vincular/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import { clearAccessPass } from "./accessStore";

/** Perfil → "Membresía TNT": linked state with membership, QR and "Desvincular"; or the way to link. */
export function TntCard({ state, memberCode }: { state: "disabled" | "unlinked" | "linked"; memberCode: string | null }) {
  const router = useRouter();
  const { show } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  if (state === "disabled") {
    return (
      <section className="card flex items-center gap-3">
        <IdCard className="size-5 text-muted" />
        <span className="flex-1 text-sm text-muted">Membresía TNT: la conexión con el gimnasio todavía no está activa.</span>
      </section>
    );
  }

  if (state === "unlinked") {
    return (
      <Link href="/vincular" className="card flex items-center gap-3 hover:border-line-strong">
        <IdCard className="size-5 text-accent" />
        <span className="flex-1">
          <span className="block font-medium">Vincular membresía TNT</span>
          <span className="block text-sm text-muted">Tu plan, tu sede y tu QR de acceso en la app</span>
        </span>
        <ChevronRight className="size-4 text-faint" />
      </Link>
    );
  }

  const unlink = () =>
    startTransition(async () => {
      const result = await unlinkTntAction();
      if (!result.ok) return show({ variant: "error", title: result.error });
      clearAccessPass();
      setConfirming(false);
      show({ variant: "info", title: "Membresía desvinculada", description: "Tu QR de acceso se borró de este teléfono." });
      router.refresh();
    });

  return (
    <section className="card flex flex-col gap-3">
      <h2 className="flex items-center gap-2 font-medium">
        <BadgeCheck className="size-5 text-success" /> Membresía TNT
        {memberCode && <span className="text-sm font-normal text-muted num">· {memberCode}</span>}
      </h2>
      <div className="grid grid-cols-2 gap-2">
        <Link href="/membresia" className="btn-secondary">
          <IdCard className="size-4" /> Membresía
        </Link>
        <Link href="/acceso" className="btn-primary">
          <QrCode className="size-4" /> Mi QR
        </Link>
      </div>
      <button type="button" className="self-start text-sm text-muted underline" onClick={() => setConfirming(true)}>
        Desvincular
      </button>
      {confirming && (
        <BottomSheet
          title="¿Desvincular tu membresía?"
          subtitle="Dejarás de ver tu membresía y tu QR de acceso en la app. Tus entrenamientos no cambian y puedes volver a vincularla cuando quieras."
          onClose={() => setConfirming(false)}
        >
          <div className="flex flex-col gap-2 pt-1">
            <button type="button" className="btn-primary h-12 bg-danger text-canvas hover:bg-danger/85" disabled={pending} onClick={unlink}>
              <Unlink className="size-4" /> Desvincular
            </button>
            <button type="button" className="btn-secondary h-12" onClick={() => setConfirming(false)}>
              Mantener
            </button>
          </div>
        </BottomSheet>
      )}
    </section>
  );
}
