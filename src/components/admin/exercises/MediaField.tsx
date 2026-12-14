"use client";

import { ImageUp, Trash2 } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ExerciseThumb } from "@/components/exercises/ExerciseThumb";
import { ProgressBar } from "@/components/game/ProgressBar";
import { FormError } from "@/components/ui/FormError";
import {
  MEDIA_ACCEPT,
  MEDIA_ERROR_MESSAGES,
  MEDIA_IMAGE_MAX_BYTES,
  MEDIA_POSTER_ACCEPT,
  MEDIA_VIDEO_MAX_BYTES,
  type MediaKind,
} from "@/domain/exerciseMedia";

export interface UploadedMedia {
  id: string;
  kind: MediaKind;
  url: string;
}

const NETWORK_ERROR = "No pudimos subir el archivo. Revisa tu conexión e inténtalo de nuevo.";
const SESSION_ERROR = "Tu sesión se cerró. Vuelve a entrar e inténtalo de nuevo.";

type Upload = { state: "idle" } | { state: "uploading"; progress: number } | { state: "error"; message: string };

/** Sends the raw file with upload progress (fetch has no upload progress events). */
function sendFile(file: File, purpose: "media" | "poster", onProgress: (ratio: number) => void): Promise<{ ok: true; media: UploadedMedia } | { ok: false; message: string }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/admin/exercise-media${purpose === "poster" ? "?purpose=poster" : ""}`);
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: { id?: unknown; kind?: unknown; url?: unknown; message?: unknown } = {};
      try {
        body = JSON.parse(xhr.responseText) as typeof body;
      } catch {
        // Keep the generic message.
      }
      if (xhr.status >= 200 && xhr.status < 300 && typeof body.id === "string" && typeof body.url === "string") {
        return resolve({ ok: true, media: { id: body.id, kind: body.kind as MediaKind, url: body.url } });
      }
      if (typeof body.message === "string") return resolve({ ok: false, message: body.message });
      resolve({ ok: false, message: xhr.status === 401 ? SESSION_ERROR : NETWORK_ERROR });
    };
    xhr.onerror = () => resolve({ ok: false, message: NETWORK_ERROR });
    xhr.send(file);
  });
}

/** What the browser can tell before uploading (the server checks the bytes again). */
function precheck(file: File, accept: string, purpose: "media" | "poster"): string | null {
  if (file.size === 0) return MEDIA_ERROR_MESSAGES.empty;
  if (file.type && !accept.split(",").includes(file.type)) {
    return purpose === "poster" ? MEDIA_ERROR_MESSAGES.poster_unsupported : MEDIA_ERROR_MESSAGES.unsupported;
  }
  // No declared type (some Android pickers, a .mov on Windows): it may be a video, the server sniffs it.
  const max = !file.type || file.type.startsWith("video/") ? MEDIA_VIDEO_MAX_BYTES : MEDIA_IMAGE_MAX_BYTES;
  if (file.size > max) return MEDIA_ERROR_MESSAGES.too_big;
  return null;
}

/** Large preview of an uploaded demo (a video plays with controls, muted). */
function Preview({ media, posterUrl }: { media: UploadedMedia; posterUrl?: string | null }) {
  if (media.kind === "video") {
    return (
      <video
        key={media.url}
        src={media.url}
        poster={posterUrl ?? undefined}
        controls
        muted
        playsInline
        preload="metadata"
        className="media-plate aspect-[4/3] w-full rounded-card object-contain"
      />
    );
  }
  return (
    <span className="media-plate relative block aspect-[4/3] w-full overflow-hidden rounded-card">
      <Image src={media.url} alt="Vista previa de la demostración" fill sizes="(max-width: 640px) 100vw, 576px" unoptimized className="object-contain" />
    </span>
  );
}

/** One upload button with its progress and error. Reports while it uploads (`onBusyChange`). */
function UploadButton({
  label,
  accept,
  purpose,
  disabled,
  onUploaded,
  onBusyChange,
}: {
  label: string;
  accept: string;
  purpose: "media" | "poster";
  disabled: boolean;
  onUploaded: (media: UploadedMedia) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [upload, setUpload] = useState<Upload>({ state: "idle" });
  const busy = upload.state === "uploading";

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  // Unmounted mid-upload: never leave the form thinking an upload still runs.
  useEffect(() => () => onBusyChange(false), [onBusyChange]);

  async function pick(file: File | undefined) {
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    const problem = precheck(file, accept, purpose);
    if (problem) return setUpload({ state: "error", message: problem });
    setUpload({ state: "uploading", progress: 0 });
    const result = await sendFile(file, purpose, (progress) => setUpload({ state: "uploading", progress }));
    if (!result.ok) return setUpload({ state: "error", message: result.message });
    setUpload({ state: "idle" });
    onUploaded(result.media);
  }

  return (
    <div className="flex flex-col gap-2">
      <button type="button" className="btn-secondary btn-sm" disabled={disabled || busy} onClick={() => inputRef.current?.click()}>
        <ImageUp className="size-4" aria-hidden="true" /> {busy ? "Subiendo…" : label}
      </button>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        disabled={disabled || busy}
        className="sr-only"
        // The visible button opens the picker; keyboard focus stays on it.
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {upload.state === "uploading" && (
        <div className="w-full" role="status" aria-live="polite">
          <ProgressBar ratio={upload.progress} className="h-1.5" />
          <p className="t-meta mt-2">{upload.progress < 1 ? "Subiendo…" : "Procesando el archivo…"}</p>
        </div>
      )}
      {upload.state === "error" && <FormError>{upload.message}</FormError>}
    </div>
  );
}

/**
 * The exercise's demo in the admin form: current preview, "Cambiar" (photo, GIF or video, with
 * progress), "Quitar" (back to the generic illustration) and, for a video, an optional cover.
 * Uploads are stored right away; the exercise points at them once the form is saved.
 */
export function MediaField({
  media,
  poster,
  guideThumbnail,
  cardio,
  storageEnabled,
  onChange,
  onPosterChange,
  onBusyChange,
}: {
  media: UploadedMedia | null;
  poster: UploadedMedia | null;
  /** The generic illustration shown without a custom demo (thumbnail URL), or null. */
  guideThumbnail: string | null;
  cardio: boolean;
  storageEnabled: boolean;
  onChange: (media: UploadedMedia | null) => void;
  onPosterChange: (poster: UploadedMedia | null) => void;
  /** True while a demo or cover upload runs (the form must not be saved meanwhile). */
  onBusyChange: (busy: boolean) => void;
}) {
  const [mediaBusy, setMediaBusy] = useState(false);
  const [posterBusy, setPosterBusy] = useState(false);
  const busy = mediaBusy || posterBusy;

  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="label mb-1.5">Demostración</legend>
      {media ? (
        <Preview media={media} posterUrl={poster?.url} />
      ) : (
        <div className="flex items-center gap-3">
          <ExerciseThumb image={guideThumbnail} cardio={cardio} size="lg" />
          <p className="t-meta">{guideThumbnail ? "Ilustración genérica de la biblioteca." : "Sin imagen: se muestra un ícono."}</p>
        </div>
      )}
      {!storageEnabled && <p className="t-meta">Para subir archivos falta configurar el disco de medios.</p>}
      <div className="flex flex-wrap items-start gap-2">
        <UploadButton
          label={media ? "Cambiar" : "Subir GIF, foto o video"}
          accept={MEDIA_ACCEPT}
          purpose="media"
          disabled={!storageEnabled || posterBusy}
          onBusyChange={setMediaBusy}
          onUploaded={(uploaded) => {
            onChange(uploaded);
            if (uploaded.kind !== "video") onPosterChange(null);
          }}
        />
        {media && (
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={busy}
            onClick={() => {
              onChange(null);
              onPosterChange(null);
            }}
          >
            <Trash2 className="size-4" aria-hidden="true" /> Quitar
          </button>
        )}
      </div>
      <p className="t-meta">Fotos y GIF hasta 15 MB; videos (MP4, WebM o MOV) hasta 100 MB. Los videos se reproducen en silencio y en bucle.</p>

      {media?.kind === "video" && (
        <div className="flex flex-col gap-2 rounded-control border border-hairline p-3">
          <span className="label">Portada del video (opcional)</span>
          <p className="t-meta">Se muestra en las listas, donde el video no se carga.</p>
          {poster && (
            <span className="media-plate relative block aspect-[4/3] w-32 overflow-hidden rounded-control">
              <Image src={poster.url} alt="Portada del video" fill sizes="128px" unoptimized className="object-cover" />
            </span>
          )}
          <div className="flex flex-wrap items-start gap-2">
            <UploadButton
              label={poster ? "Cambiar portada" : "Subir portada"}
              accept={MEDIA_POSTER_ACCEPT}
              purpose="poster"
              disabled={!storageEnabled || mediaBusy}
              onBusyChange={setPosterBusy}
              onUploaded={onPosterChange}
            />
            {poster && (
              <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => onPosterChange(null)}>
                <Trash2 className="size-4" aria-hidden="true" /> Quitar portada
              </button>
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
}
