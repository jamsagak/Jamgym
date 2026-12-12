"use client";

import { LogOut } from "lucide-react";
import { logout } from "@/app/login/actions";
import { clearAccessPass } from "@/components/tnt/accessStore";

/** "Cerrar sesión": also forgets the offline access QR kept on this device. */
export function SignOutForm({ className = "", label = "Cerrar sesión", buttonClassName = "btn-secondary px-3 py-2 text-sm" }: { className?: string; label?: string; buttonClassName?: string }) {
  return (
    <form action={logout} onSubmit={() => clearAccessPass()} className={className}>
      <button type="submit" className={buttonClassName}>
        <LogOut className="size-4" /> {label}
      </button>
    </form>
  );
}
