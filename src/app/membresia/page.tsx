import { CalendarClock, MapPin, QrCode, Snowflake, WifiOff } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { MemberPhoto } from "@/components/tnt/MemberPhoto";
import { MemberCard } from "@/components/tnt/MembershipCard";
import { MembershipRefresh } from "@/components/tnt/MembershipRefresh";
import { StatusChip } from "@/components/tnt/StatusChip";
import { IconTile } from "@/components/ui/IconTile";
import { ListRow } from "@/components/ui/ListRow";
import { PageHeader } from "@/components/ui/PageHeader";
import { SectionHeader } from "@/components/ui/SectionHeader";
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
import { hasPhotoBytes, memberPhotoLine } from "@/domain/tntPhoto";
import { appTimeZone, today } from "@/server/clock";
import { getMembership } from "@/server/tnt/membership";
import { getMemberPhotoCard, parseDevPhotoScenario } from "@/server/tnt/photo";
import { requireUser } from "@/server/users/currentUser";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Membresía" };

function Period({ period, today: date, title }: { period: TntMembershipPeriod; today: string; title: string }) {
  const status = membershipStatusLabel(period.status);
  const left = daysLeftLabel(daysUntil(period.endDate, date));
  return (
    <section className="card flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="t-eyebrow">{title}</p>
          <p className="t-headline mt-0.5">{period.planName}</p>
        </div>
        <StatusChip {...status} />
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-4">
        <div>
          <dt className="t-eyebrow">Inicio</dt>
          <dd className="num mt-1 text-sm text-ink">{formatTntDate(period.startDate)}</dd>
        </div>
        <div>
          <dt className="t-eyebrow">Fin</dt>
          <dd className="num mt-1 text-sm text-ink">{formatTntDate(period.endDate)}</dd>
        </div>
        <div className="col-span-2">
          <dt className="t-eyebrow">Acceso</dt>
          <dd className="mt-1 text-body text-ink">
            {accessScopeLabel(period.accessScope)}
            {period.gymNames.length > 0 && <span className="t-meta block">{period.gymNames.join(" · ")}</span>}
          </dd>
        </div>
      </dl>
      {left && title === "Plan actual" && (
        <p className="chip w-fit">
          <CalendarClock className="size-3.5" aria-hidden="true" /> {left}
        </p>
      )}
    </section>
  );
}

/** Membership from TNT (stale-while-revalidate cache). Reached from Perfil and the Hoy card. */
const PHOTO_LINE_TONES = { success: "text-success", warning: "text-warning", danger: "text-danger", neutral: "text-muted" } as const;

export default async function MembershipPage({ searchParams }: { searchParams: Promise<{ fotoDemo?: string }> }) {
  const user = await requireUser();
  const { fotoDemo } = await searchParams;
  const schedule = (task: () => Promise<void>) => after(task);
  const [view, memberPhoto] = await Promise.all([
    getMembership(user.id, { schedule }),
    // The member's OWN TNT photo status (only here, never on Perfil, friend or trainer views).
    getMemberPhotoCard(user.id, { schedule, devScenario: parseDevPhotoScenario(fotoDemo) }),
  ]);
  const date = today();

  const header = (
    <PageHeader
      title="Membresía"
      back={{ fallback: "/perfil", label: "Volver a Perfil" }}
      action={view.state === "ok" ? <MembershipRefresh /> : undefined}
    />
  );

  if (view.state !== "ok") {
    const message = {
      disabled: "La conexión con TNT todavía no está activa. Cuando lo esté, aquí verás tu plan, tu sede y tu QR de acceso.",
      unlinked: "Vincula tu cuenta con tu membresía de TNT para ver tu plan, tu sede y tu QR de acceso.",
      not_found: "No encontramos tu membresía en TNT. Acércate a recepción para revisarla.",
      unavailable: "TNT no responde ahora mismo. Inténtalo de nuevo en unos minutos.",
    }[view.state];
    const chip = { disabled: "Próximamente", unlinked: "Sin vincular", not_found: "No encontrada", unavailable: "Sin conexión" }[
      view.state
    ];
    return (
      <main>
        {header}
        <div className="flex flex-col gap-4">
          <MemberCard name="Tu membresía" preview status={<span className="chip shrink-0 font-semibold">{chip}</span>} />
          <p className="t-meta px-1 text-center">{message}</p>
          {view.state === "unlinked" && (
            <Link href="/vincular" className="btn-primary btn-lg w-full">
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
  const photoLine = memberPhoto ? memberPhotoLine(memberPhoto, appTimeZone()) : null;

  return (
    <main>
      {header}
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-4">
          <MemberCard
            name={snapshot.member.displayName}
            plan={snapshot.membership.current?.planName}
            code={snapshot.member.code}
            status={<StatusChip {...status} />}
            photo={memberPhoto ? <MemberPhoto show={hasPhotoBytes(memberPhoto)} /> : undefined}
          />
          {photoLine && (
            <p className="t-meta px-1">
              <span className="font-semibold text-ink-2">Foto de socio: </span>
              <span className={PHOTO_LINE_TONES[photoLine.tone]}>{photoLine.text}</span>
            </p>
          )}
          <Link href="/acceso" className="btn-primary btn-lg w-full">
            <QrCode className="size-5" aria-hidden="true" /> Mostrar mi QR de acceso
          </Link>
          {tntUnavailable && (
            <div className="card flex items-start gap-3 border-warning/30">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-control bg-warning/12 text-warning"
              >
                <WifiOff className="size-5" strokeWidth={1.75} />
              </span>
              <p className="t-meta text-warning-soft">TNT no responde: estos son los últimos datos guardados y pueden no estar al día.</p>
            </div>
          )}
        </div>

        <section>
          <SectionHeader title="Tu plan" />
          {snapshot.membership.current ? (
            <Period period={snapshot.membership.current} today={date} title="Plan actual" />
          ) : (
            <p className="card t-meta">No tienes un plan vigente en TNT. Acércate a recepción si crees que es un error.</p>
          )}
        </section>

        {snapshot.homeGym && (
          <section>
            <SectionHeader title="Tu sede" />
            <div className="list-group">
              <ListRow
                icon={MapPin}
                title={snapshot.homeGym.name}
                subtitle={[snapshot.homeGym.address, snapshot.homeGym.district].filter(Boolean).join(", ") || undefined}
              />
            </div>
          </section>
        )}

        {(freeze || freezeDays) && (
          <section className="card flex items-start gap-3">
            <IconTile icon={Snowflake} />
            <div className="min-w-0">
              <p className="t-headline text-[15px]">{freeze ?? "Congelamiento"}</p>
              {snapshot.freeze?.active && snapshot.membership.isCurrent && (
                <p className="t-meta mt-0.5 text-ink-2">Tu membresía sigue vigente mientras está congelada: puedes seguir usando la app.</p>
              )}
              {freezeDays && <p className="t-meta mt-0.5">{freezeDays}</p>}
            </div>
          </section>
        )}

        {snapshot.membership.scheduled && (
          <section>
            <SectionHeader title="Próximo plan" />
            <Period period={snapshot.membership.scheduled} today={date} title="Programado" />
          </section>
        )}

        <p className="t-meta flex items-center justify-center gap-1.5">
          <CalendarClock className="size-4" strokeWidth={1.75} aria-hidden="true" /> Actualizado <span className="num">{updated}</span> ·
          Datos de TNT
        </p>
      </div>
    </main>
  );
}
