import { LogOut, ShieldCheck } from "lucide-react";
import { logout } from "@/app/login/actions";

/** Signed-in account (Google name and photo) with "Cerrar sesión". */
export function AccountCard({
  name,
  email,
  image,
  isAdmin,
  canSignOut,
}: {
  name: string | null;
  email: string | null;
  image: string | null;
  isAdmin: boolean;
  canSignOut: boolean;
}) {
  const label = name || email || "Tu cuenta";
  return (
    <section className="card flex items-center gap-3">
      {image ? (
        // Google profile photos are external and tiny: a plain <img> avoids image-optimizer config.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" referrerPolicy="no-referrer" className="size-12 shrink-0 rounded-full object-cover" />
      ) : (
        <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-lg font-semibold text-zinc-300">
          {label.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{label}</p>
        {email && name && <p className="truncate text-sm text-zinc-400">{email}</p>}
        {isAdmin && (
          <p className="flex items-center gap-1 text-xs text-sky-300">
            <ShieldCheck className="size-3" /> Administrador
          </p>
        )}
      </div>
      {canSignOut && (
        <form action={logout}>
          <button type="submit" className="btn-secondary px-3 py-2 text-sm">
            <LogOut className="size-4" /> Cerrar sesión
          </button>
        </form>
      )}
    </section>
  );
}
