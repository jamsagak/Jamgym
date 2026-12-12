"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { dismissLinkPromptAction } from "@/app/vincular/actions";

/** "Ahora no": no more automatic "¿Eres tú?" on this device (Perfil keeps the option). */
export function SkipLinkButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="text-sm text-muted underline"
      onClick={() =>
        startTransition(async () => {
          await dismissLinkPromptAction();
          router.push("/");
        })
      }
    >
      Ahora no
    </button>
  );
}
