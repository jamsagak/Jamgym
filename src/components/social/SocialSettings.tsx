"use client";

import { AlertTriangle, Eye } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { changeDisplayNameAction, changeUsernameAction, updatePrivacyAction } from "@/app/amigos/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useToast } from "@/components/ui/Toast";
import type { PrivacySettings } from "@/domain/privacy";
import { USERNAME_MAX, validateUsername } from "@/domain/username";
import { brand } from "@/brand";

/** Perfil → "Cuenta y usuario" (username + display name), shown inside its row. */
export function IdentityForm({
  username,
  displayName,
  usernameWaitDays,
}: {
  username: string;
  displayName: string | null;
  usernameWaitDays: number;
}) {
  const { show } = useToast();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [nextUsername, setNextUsername] = useState(username);
  const [name, setName] = useState(displayName ?? "");
  const check = validateUsername(nextUsername);
  const usernameChanged = check.ok ? check.username !== username : nextUsername.trim() !== username;

  const save = () =>
    startTransition(async () => {
      if (name.trim() !== (displayName ?? "")) {
        const result = await changeDisplayNameAction(name);
        if (!result.ok) return show({ title: result.error, variant: "error" });
      }
      if (usernameChanged) {
        const result = await changeUsernameAction(nextUsername);
        if (!result.ok) return show({ title: result.error, variant: "error" });
        setNextUsername(result.data);
      }
      show({ title: "Guardado", variant: "info" });
      router.refresh();
    });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="label">Nombre que ven tus amigos</span>
        <input
          className="input"
          value={name}
          maxLength={40}
          placeholder={`@${username}`}
          onChange={(e) => setName(e.target.value)}
          autoComplete="name"
        />
        <span className="t-meta">
          {displayName
            ? "Aparece en tu perfil público, en las búsquedas y en las notificaciones de tus amigos."
            : `Ahora mismo tus amigos ven tu usuario (@${username}). Escribe un nombre si prefieres que vean otro.`}
        </span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="label">Usuario</span>
        <span className="relative">
          <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-dim">@</span>
          <input
            className="input pl-8"
            value={nextUsername}
            maxLength={USERNAME_MAX + 1}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            disabled={usernameWaitDays > 0}
            onChange={(e) => setNextUsername(e.target.value.toLowerCase())}
          />
        </span>
        {usernameWaitDays > 0 ? (
          <span className="t-meta">
            Podrás cambiarlo de nuevo en {usernameWaitDays} {usernameWaitDays === 1 ? "día" : "días"}.
          </span>
        ) : !check.ok && usernameChanged ? (
          <span className="t-meta text-danger">{check.error}</span>
        ) : (
          <span className="t-meta">
            Tus amigos te encuentran por tu usuario. Solo puedes cambiarlo una vez cada 30 días.
          </span>
        )}
      </label>
      <button
        type="submit"
        className="btn-primary"
        disabled={pending || (usernameChanged && !check.ok) || (!usernameChanged && name.trim() === (displayName ?? ""))}
      >
        Guardar
      </button>
    </form>
  );
}

/** A labelled on/off switch row (also used by Perfil → Notificaciones). */
export function Toggle({
  label,
  detail,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className={`flex min-h-12 items-center gap-3 py-2.5 ${disabled ? "opacity-50" : ""}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium text-ink">{label}</span>
        {detail && <span className="t-meta block">{detail}</span>}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span
        aria-hidden="true"
        className="relative h-7 w-12 shrink-0 rounded-full bg-track transition duration-(--dur-base) peer-checked:bg-success peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:absolute after:top-0.5 after:left-0.5 after:size-6 after:rounded-full after:bg-ink after:shadow-card after:transition after:duration-(--dur-base) peer-checked:after:translate-x-5"
      />
    </label>
  );
}

/** Perfil → "Privacidad" (inside its row): what friends can see. Body data needs an explicit opt-in. */
export function PrivacyForm({ settings: initial, username }: { settings: PrivacySettings; username: string }) {
  const { show } = useToast();
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [pending, startTransition] = useTransition();
  const [bodyWarning, setBodyWarning] = useState(false);
  const hidden = settings.activityVisibility === "nobody";

  const update = (patch: Partial<PrivacySettings> & { confirmBodyShare?: boolean }) =>
    startTransition(async () => {
      const previous = settings;
      setSettings({ ...settings, ...patch });
      const result = await updatePrivacyAction(patch);
      if (result.ok) {
        setSettings(result.data);
        router.refresh();
      } else {
        setSettings(previous);
        show({ title: result.error, variant: "error" });
      }
    });

  return (
    <div className="flex flex-col gap-1">
      <p className="label">Quién puede ver tu actividad</p>
      <div className="mt-2 mb-2">
        <SegmentedControl
          mode="toggle"
          label="Quién puede ver tu actividad"
          disabled={pending}
          active={settings.activityVisibility}
          onChange={(value) => update({ activityVisibility: value as PrivacySettings["activityVisibility"] })}
          items={[
            { key: "friends", label: "Mis amigos" },
            { key: "nobody", label: "Nadie" },
          ]}
        />
      </div>
      <Toggle
        label="Aparecer en la búsqueda"
        detail={
          settings.discoverable
            ? `Cualquier usuario de ${brand.shortName} puede encontrarte por tu usuario, ver tu nombre y foto y enviarte una solicitud.`
            : "Nadie te encuentra en Buscar ni puede enviarte una solicitud con tu usuario: solo con tu enlace personal o tu QR."
        }
        checked={settings.discoverable}
        disabled={pending}
        onChange={(v) => update({ discoverable: v })}
      />
      <Toggle
        label="Aparecer en rankings de sede y global"
        detail={
          hidden
            ? "Con tu actividad en «Nadie» no apareces en ningún ranking."
            : settings.showInGymRankings
              ? "Los socios de tu sede y de todas las sedes ven tu nombre con la inicial de tu apellido, tu foto y tus días de gym del mes."
              : "No apareces en las tablas de tu sede ni en la global. Igual puedes verlas, y tus amigos te siguen viendo en la suya."
        }
        checked={settings.showInGymRankings && !hidden}
        disabled={pending || hidden}
        onChange={(v) => update({ showInGymRankings: v })}
      />
      <p className="label mt-3">Qué ven tus amigos</p>
      <div className="flex flex-col divide-y divide-hairline">
        <Toggle
          label="Rutina"
          detail="Días y ejercicios, sin tus pesos. Podrán copiarla."
          checked={settings.shareRoutine}
          disabled={pending || hidden}
          onChange={(v) => update({ shareRoutine: v })}
        />
        <Toggle label="Logros" checked={settings.shareAchievements} disabled={pending || hidden} onChange={(v) => update({ shareAchievements: v })} />
        <Toggle
          label="Entrenamientos y récords"
          detail="Fecha, nombre, número de ejercicios y tus mejores marcas."
          checked={settings.shareWorkouts}
          disabled={pending || hidden}
          onChange={(v) => update({ shareWorkouts: v })}
        />
        <Toggle
          label="Datos corporales"
          detail="Solo la tendencia de tu peso. Desactivado por defecto."
          checked={settings.shareBodyWeight}
          disabled={pending || hidden}
          onChange={(v) => (v ? setBodyWarning(true) : update({ shareBodyWeight: false }))}
        />
      </div>
      <p className="t-meta mt-3">
        Nunca se comparten tu grasa corporal, lesiones, sueño, pulso, sexo, año de nacimiento ni tus conversaciones con el coach.
      </p>
      <a href={`/amigos/${username}`} className="btn-ghost btn-sm -ml-3 mt-1 self-start">
        <Eye className="size-4" strokeWidth={1.75} /> Ver cómo te ven tus amigos
      </a>

    {bodyWarning && (
      <BottomSheet
        title="¿Compartir tu peso con tus amigos?"
        onClose={() => setBodyWarning(false)}
        footer={
          <div className="flex gap-2">
            <button type="button" className="btn-secondary flex-1" onClick={() => setBodyWarning(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn-primary flex-1"
              disabled={pending}
              onClick={() => {
                setBodyWarning(false);
                update({ shareBodyWeight: true, confirmBodyShare: true });
              }}
            >
              Sí, compartir
            </button>
          </div>
        }
      >
        <div className="flex flex-col gap-3 text-sm text-ink-2">
          <p className="flex items-start gap-2 rounded-control border border-warning/30 bg-warning/10 p-3 text-warning-soft">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" /> El peso es un dato de salud sensible.
          </p>
          <p>
            Todos tus amigos verán tu último peso y cómo ha cambiado en los últimos 90 días. Puedes desactivarlo cuando quieras.
          </p>
          <p className="text-muted">
            Nunca se comparten tu grasa corporal, lesiones, sueño, pulso, sexo, año de nacimiento ni tus conversaciones con el coach.
          </p>
        </div>
      </BottomSheet>
    )}
    </div>
  );
}
