"use client";

import { AlertTriangle, AtSign, Eye, Shield } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { changeDisplayNameAction, changeUsernameAction, updatePrivacyAction } from "@/app/amigos/actions";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { useToast } from "@/components/ui/Toast";
import type { PrivacySettings } from "@/domain/privacy";
import { USERNAME_MAX, validateUsername } from "@/domain/username";
import { brand } from "@/brand";

/** Perfil → "Tu usuario" (username + display name). */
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
    <section>
      <h2 className="section-title">
        <AtSign className="size-4 text-accent" /> Tu usuario
      </h2>
      <form
        className="card flex flex-col gap-3"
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
          <span className="text-xs text-faint">
            {displayName
              ? "Aparece en tu perfil público, en las búsquedas y en las notificaciones de tus amigos."
              : `Ahora mismo tus amigos ven tu usuario (@${username}). Escribe un nombre si prefieres que vean otro.`}
          </span>
        </label>
        <label className="flex flex-col gap-1">
          <span className="label">Usuario</span>
          <span className="relative">
            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint">@</span>
            <input
              className="input pl-7"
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
            <span className="text-xs text-faint">
              Podrás cambiarlo de nuevo en {usernameWaitDays} {usernameWaitDays === 1 ? "día" : "días"}.
            </span>
          ) : !check.ok && usernameChanged ? (
            <span className="text-xs text-danger">{check.error}</span>
          ) : (
            <span className="text-xs text-faint">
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
    </section>
  );
}

function Toggle({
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
    <label className={`flex items-center gap-3 py-2 ${disabled ? "opacity-50" : ""}`}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        {detail && <span className="block text-xs text-faint">{detail}</span>}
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
        className="relative h-6 w-11 shrink-0 rounded-full bg-line-strong transition peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-accent/70 after:absolute after:top-0.5 after:left-0.5 after:size-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-5"
      />
    </label>
  );
}

/** Perfil → "Privacidad": what friends can see. Body data needs an explicit opt-in. */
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
    <section>
      <h2 className="section-title">
        <Shield className="size-4 text-accent" /> Privacidad
      </h2>
      <div className="card flex flex-col gap-1">
        <p className="label">Quién puede ver tu actividad</p>
        <div className="mt-1 mb-2 grid grid-cols-2 gap-1 rounded-xl border border-line bg-canvas p-1">
          {(
            [
              ["friends", "Mis amigos"],
              ["nobody", "Nadie"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              disabled={pending}
              aria-pressed={settings.activityVisibility === value}
              onClick={() => update({ activityVisibility: value })}
              className={`rounded-lg py-2 text-sm font-semibold transition ${
                settings.activityVisibility === value ? "bg-brand text-on-brand" : "text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <Toggle
          label="Aparecer en la búsqueda"
          detail={
            settings.discoverable
              ? `Cualquier usuario de ${brand.shortName} puede encontrarte por tu usuario y ver tu nombre y foto.`
              : "Nadie te encuentra en Buscar: solo pueden añadirte con tu enlace personal."
          }
          checked={settings.discoverable}
          disabled={pending}
          onChange={(v) => update({ discoverable: v })}
        />
        <p className="label mt-2">Qué ven tus amigos</p>
        <div className="flex flex-col divide-y divide-line">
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
        <p className="mt-2 text-xs text-faint">
          Nunca se comparten tu grasa corporal, lesiones, sueño, pulso, sexo, año de nacimiento ni tus conversaciones con el coach.
        </p>
        <a href={`/amigos/${username}`} className="mt-2 flex items-center gap-1 text-xs text-accent hover:text-accent-soft">
          <Eye className="size-3.5" /> Ver cómo te ven tus amigos
        </a>
      </div>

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
            <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 p-3 text-warning-soft">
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
    </section>
  );
}
