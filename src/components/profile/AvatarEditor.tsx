"use client";

import { Camera, ImagePlus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { BottomSheet } from "@/components/routine/BottomSheet";
import { Avatar } from "@/components/social/Avatar";
import { ProgressBar } from "@/components/game/ProgressBar";
import { useToast } from "@/components/ui/Toast";
import { AVATAR_ERROR_MESSAGES, AVATAR_UPLOAD_MAX_BYTES, type AvatarUploadError } from "@/domain/avatar";

const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];

/** Copy for the toasts of this editor. */
export const AVATAR_TOASTS = {
  saved: { title: "Foto actualizada", description: "Tus amigos ya ven tu nueva foto." },
  removed: { title: "Foto quitada", description: "Volvimos a tu foto de Google." },
  removedNoGoogle: { title: "Foto quitada", description: "Tus amigos verán tu inicial." },
  network: "No pudimos subir la foto. Revisa tu conexión e inténtalo de nuevo.",
  removeFailed: "No pudimos quitar la foto. Inténtalo de nuevo.",
} as const;

type Upload = { state: "idle" } | { state: "uploading"; progress: number } | { state: "error"; message: string };

/** Sends the raw file with upload progress (fetch has no upload progress events). */
function uploadAvatar(file: File, onProgress: (ratio: number) => void): Promise<{ ok: true } | { ok: false; message: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/avatars");
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve({ ok: true });
      let message: string = AVATAR_TOASTS.network;
      try {
        const body = JSON.parse(xhr.responseText) as { message?: unknown };
        if (typeof body.message === "string") message = body.message;
      } catch {
        // Keep the generic message.
      }
      resolve({ ok: false, message });
    };
    xhr.onerror = () => resolve({ ok: false, message: AVATAR_TOASTS.network });
    xhr.send(file);
  });
}

/** Checks what the browser can tell before uploading (the server checks the bytes again). */
function precheck(file: File): AvatarUploadError | null {
  if (file.size === 0) return "empty";
  if (file.size > AVATAR_UPLOAD_MAX_BYTES) return "too_big";
  if (file.type && !ACCEPTED.includes(file.type)) return "unsupported";
  return null;
}

/**
 * Perfil → the camera button on the hero avatar: change the picture friends see (a custom
 * photo, re-encoded by the server) or go back to the Google photo. Never the TNT photo.
 */
export function AvatarEditor({
  name,
  username,
  image,
  hasCustom,
  hasGooglePhoto,
}: {
  name: string;
  username: string;
  /** The picture shown now (custom → Google → null). */
  image: string | null;
  hasCustom: boolean;
  hasGooglePhoto: boolean;
}) {
  const router = useRouter();
  const { show } = useToast();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [upload, setUpload] = useState<Upload>({ state: "idle" });
  const [removing, setRemoving] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const busy = upload.state === "uploading" || removing;

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const reset = () => {
    setFile(null);
    setConfirmingRemove(false);
    setUpload({ state: "idle" });
    if (inputRef.current) inputRef.current.value = "";
  };
  const close = () => {
    if (busy) return;
    reset();
    setOpen(false);
  };

  const openPicker = () => {
    if (!busy) inputRef.current?.click();
  };

  const pick = (picked: File | undefined) => {
    if (!picked) return;
    const problem = precheck(picked);
    if (problem) {
      setFile(null);
      setUpload({ state: "error", message: AVATAR_ERROR_MESSAGES[problem] });
      if (inputRef.current) inputRef.current.value = "";
      return;
    }
    setUpload({ state: "idle" });
    setFile(picked);
  };

  const save = async () => {
    if (!file) return;
    setUpload({ state: "uploading", progress: 0 });
    const result = await uploadAvatar(file, (progress) => setUpload({ state: "uploading", progress }));
    if (!result.ok) return setUpload({ state: "error", message: result.message });
    show({ variant: "info", ...AVATAR_TOASTS.saved });
    reset();
    setOpen(false);
    router.refresh();
  };

  const remove = async () => {
    setRemoving(true);
    try {
      const response = await fetch("/api/avatars", { method: "DELETE", credentials: "same-origin" });
      if (!response.ok) throw new Error("remove failed");
      show({ variant: "info", ...(hasGooglePhoto ? AVATAR_TOASTS.removed : AVATAR_TOASTS.removedNoGoogle) });
      reset();
      setOpen(false);
      router.refresh();
    } catch {
      show({ variant: "error", title: AVATAR_TOASTS.removeFailed });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Cambiar foto de perfil"
        className="btn hit-44 size-8 rounded-full border border-hairline bg-raised text-ink shadow-card hover:bg-overlay"
      >
        <Camera className="size-4" aria-hidden="true" />
      </button>
      {open && (
        <BottomSheet title="Foto de perfil" subtitle="Es la foto que ven tus amigos en la app." onClose={close}>
          <div className="flex flex-col items-center gap-4 pt-1">
            {preview ? (
              // A local preview of the chosen file (object URL), cropped like the final avatar.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Vista previa de tu nueva foto" className="size-28 rounded-full object-cover ring-2 ring-brand-strong ring-offset-2 ring-offset-canvas" />
            ) : (
              <span className="scale-125 py-3">
                <Avatar name={name} username={username} image={image} size="lg" />
              </span>
            )}

            {upload.state === "uploading" && (
              <div className="w-full" role="status" aria-live="polite">
                <ProgressBar ratio={upload.progress} className="h-1.5" />
                <p className="t-meta mt-2 text-center">{upload.progress < 1 ? "Subiendo tu foto…" : "Preparando tu foto…"}</p>
              </div>
            )}
            {upload.state === "error" && (
              <p role="alert" className="t-meta text-center text-danger">
                {upload.message}
              </p>
            )}

            <input
              ref={inputRef}
              id={inputId}
              type="file"
              accept={ACCEPTED.join(",")}
              className="sr-only"
              // The visible buttons below open the picker; keyboard focus stays on them.
              tabIndex={-1}
              aria-hidden="true"
              disabled={busy}
              onChange={(e) => pick(e.target.files?.[0])}
            />

            <div className="flex w-full flex-col gap-2">
              {file ? (
                <>
                  <button type="button" className="btn-primary w-full" disabled={busy} onClick={save}>
                    Usar esta foto
                  </button>
                  <button type="button" className="btn-neutral w-full" disabled={busy} onClick={openPicker}>
                    <ImagePlus className="size-4" aria-hidden="true" /> Elegir otra
                  </button>
                </>
              ) : confirmingRemove ? (
                <div className="flex w-full flex-col gap-2" role="group" aria-labelledby={`${inputId}-remove`}>
                  <p id={`${inputId}-remove`} className="t-body text-center">
                    {hasGooglePhoto ? "¿Quitar tu foto? Volverás a tu foto de Google." : "¿Quitar tu foto? Tus amigos verán tu inicial."}
                  </p>
                  <button type="button" className="btn-danger w-full" disabled={busy} onClick={remove}>
                    <Trash2 className="size-4" aria-hidden="true" /> {removing ? "Quitando…" : "Quitar"}
                  </button>
                  <button type="button" className="btn-neutral w-full" disabled={busy} onClick={() => setConfirmingRemove(false)}>
                    Cancelar
                  </button>
                </div>
              ) : (
                <button type="button" className="btn-secondary w-full" disabled={busy} onClick={openPicker}>
                  <ImagePlus className="size-4" aria-hidden="true" /> Cambiar foto
                </button>
              )}
              {hasCustom && !file && !confirmingRemove && (
                <button type="button" className="btn-danger-quiet w-full" disabled={busy} onClick={() => setConfirmingRemove(true)}>
                  <Trash2 className="size-4" aria-hidden="true" /> {hasGooglePhoto ? "Quitar foto y usar la de Google" : "Quitar foto"}
                </button>
              )}
            </div>
            <p className="t-meta text-center text-faint">JPG, PNG o WebP de hasta 8 MB. La recortamos en un cuadrado.</p>
          </div>
        </BottomSheet>
      )}
    </>
  );
}
