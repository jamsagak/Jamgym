"use client";

import { RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { refreshMembershipAction } from "@/app/membresia/actions";
import { useToast } from "@/components/ui/Toast";

/** "Actualizar": asks TNT now; when TNT is down the cached data stays on screen. */
export function MembershipRefresh() {
  const router = useRouter();
  const { show } = useToast();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="btn-secondary btn-sm"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await refreshMembershipAction();
          if (!result.ok) show({ variant: "error", title: result.error });
          else if (!result.data.updated)
            show({ variant: "error", title: "TNT no responde", description: "Seguimos mostrando los últimos datos guardados." });
          router.refresh();
        })
      }
    >
      <RefreshCw className={`size-4 ${pending ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" /> Actualizar
    </button>
  );
}
