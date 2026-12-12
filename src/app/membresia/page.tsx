import { CalendarClock, CalendarPlus, MapPin, QrCode, Snowflake, WifiOff } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { BackButton } from "@/components/ui/BackButton";
import { MembershipRefresh } from "@/components/tnt/MembershipRefresh";
import { StatusChip } from "@/components/tnt/StatusChip";
import {
  accessScopeLabel,
  daysLeftLabel,
  daysUntil,
  formatTntDate,
  freezeDaysLabel,
  freezeLabel,
  membershipStatusLabel,
  type TntMembershipPeriod,
} from "@/domain/tntMembership";
import { appTimeZone, today } from "@/server/clock";
import { getMembership } from "@/server/tnt/membership";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Membresía" };

function Period({ period, today: date, title }: { period: TntMembershipPeriod; today: string; title: string }) {
  const status = membershipStatusLabel(period.status);
  const left = daysLeftLabel(daysUntil(period.endDate, date));
  return (
    <section className="card flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs text-muted uppercase">{title}</p>
          <p className="text-lg font-semibold">{period.planName}</p>
        </div>
        <StatusChip {...status} />
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <dt className="text-xs text-muted">Inicio</dt>
          <dd className="font-medium">{formatTntDate(period.startDate)}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted">Fin</dt>
          <dd className="font-medium">{formatTntDate(period.endDate)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs text-muted">Acceso</dt>
          <dd className="font-medium">
            {accessScopeLabel(period.accessScope)}
            {period.gymNames.length > 0 && <span className="block text-xs font-normal text-muted">{period.gymNames.join(" · ")}</span>}
          </dd>
        </div>
      </dl>
      {left && title === "Plan actual" && <p className="text-sm text-accent-soft">{left}</p>}
    </section>
  );
}

/** Membership from TNT (stale-while-revalidate cache). Reached from Perfil and the Hoy card. */
export default async function MembershipPage() {
  const user = await requireUser();
  const view = await getMembership(user.id, { schedule: (task) => after(task) });
  const date = today();

  const header = (
    <header className="flex items-center gap-3">
      <BackButton fallback="/perfil" />
      <h1 className="flex-1 text-2xl font-bold">Membresía</h1>
      {view.state === "ok" && <MembershipRefresh />}
    </header>
  );

  if (view.state !== "ok") {
    const message = {
      disabled: "La conexión con TNT todavía no está activa. Cuando lo esté, aquí verás tu plan, tu sede y tu QR de acceso.",
      unlinked: "Vincula tu cuenta con tu membresía de TNT para ver tu plan, tu sede y tu QR de acceso.",
      not_found: "No encontramos tu membresía en TNT. Acércate a recepción para revisarla.",
      unavailable: "TNT no responde ahora mismo. Inténtalo de nuevo en unos minutos.",
    }[view.state];
    return (
      <main className="flex flex-col gap-5">
        {header}
        <div className="card flex flex-col gap-3">
          <p className="text-sm text-ink-2">{message}</p>
          {view.state === "unlinked" && (
            <Link href="/vincular" className="btn-primary">
              Vincular membresía
            </Link>
          )}
        </div>
      </main>
    );
  }

  const { snapshot, fetchedAt, tntUnavailable } = view;
  const status = membershipStatusLabel(snapshot.membership.current?.status ?? snapshot.member.status);
  const updated = new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit", timeZone: appTimeZone() }).format(fetchedAt);
  const freeze = freezeLabel(snapshot.freeze);
  const freezeDays = freezeDaysLabel(snapshot.freeze);

  return (
    <main className="flex flex-col gap-5">
      {header}

      <section className="card flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-lg font-semibold">{snapshot.member.displayName}</p>
            <p className="text-sm text-muted">
              Socio <span className="num">{snapshot.member.code}</span>
            </p>
          </div>
          <StatusChip {...status} />
        </div>
        <Link href="/acceso" className="btn-primary h-12">
          <QrCode className="size-5" /> Mostrar mi QR de acceso
        </Link>
      </section>

      {tntUnavailable && (
        <p className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning">
          <WifiOff className="mt-0.5 size-4 shrink-0" /> TNT no responde: estos son los últimos datos guardados y pueden no estar al día.
        </p>
      )}

      {snapshot.membership.current ? (
        <Period period={snapshot.membership.current} today={date} title="Plan actual" />
      ) : (
        <p className="card text-sm text-muted">No tienes un plan vigente en TNT. Acércate a recepción si crees que es un error.</p>
      )}

      {snapshot.homeGym && (
        <section className="card flex items-start gap-3">
          <MapPin className="mt-0.5 size-5 shrink-0 text-accent" />
          <div>
            <p className="text-xs text-muted uppercase">Tu sede</p>
            <p className="font-semibold">{snapshot.homeGym.name}</p>
            {(snapshot.homeGym.address || snapshot.homeGym.district) && (
              <p className="text-sm text-muted">{[snapshot.homeGym.address, snapshot.homeGym.district].filter(Boolean).join(", ")}</p>
            )}
          </div>
        </section>
      )}

      {(freeze || freezeDays) && (
        <section className="card flex items-start gap-3">
          <Snowflake className="mt-0.5 size-5 shrink-0 text-info" />
          <div className="text-sm">
            <p className="font-semibold">{freeze ?? "Congelamiento"}</p>
            {snapshot.freeze?.active && snapshot.membership.isCurrent && (
              <p className="text-ink-2">Tu membresía sigue vigente mientras está congelada: puedes seguir usando la app.</p>
            )}
            {freezeDays && <p className="text-muted">{freezeDays}</p>}
          </div>
        </section>
      )}

      {snapshot.membership.scheduled && (
        <>
          <h2 className="section-title mb-0">
            <CalendarPlus className="size-4 text-accent" /> Próximo plan
          </h2>
          <Period period={snapshot.membership.scheduled} today={date} title="Programado" />
        </>
      )}

      <p className="flex items-center justify-center gap-1.5 text-xs text-faint">
        <CalendarClock className="size-3.5" /> Actualizado {updated} · Datos de TNT
      </p>
    </main>
  );
}
