"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { recheckMembershipAction } from "@/app/membresia-no-vigente/actions";

/** Asks TNT now; back to the app as soon as TNT says the membership is current. The label depends on the block reason. */
export function MembershipRecheck({ label }: { label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="flex w-full flex-col gap-2">
      <button
        type="button"
        className="btn-primary btn-lg w-full text-[15px] max-[359px]:text-sm"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setMessage(null);
            const result = await recheckMembershipAction();
            if (!result.ok) return setMessage(result.error);
            if (result.data.allowed) {
              router.replace("/");
              router.refresh();
              return;
            }
            setMessage(result.data.message);
            router.refresh();
          })
        }
      >
        <RefreshCw className={`size-5 shrink-0 ${pending ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" /> {pending ? "Comprobando…" : label}
      </button>
      {message && (
        <p role="status" className="text-center text-meta text-warning">
          {message}
        </p>
      )}
    </div>
  );
}
