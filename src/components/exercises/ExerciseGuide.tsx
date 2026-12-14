import { AlertTriangle, BookOpen, Lightbulb } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { GUIDE_SOURCE_URL, hasGuideContent, type ExerciseGuide as Guide } from "@/domain/exerciseGuide";
import type { ExerciseDisplayMedia } from "@/domain/exerciseMedia";
import { ExerciseDemo } from "./ExerciseDemo";

const FRAME_LABELS = ["Inicio", "Final"];
const FRAME_ALTS = ["posición inicial", "posición final"];
const IMAGE_SIZES = "(max-width: 640px) 100vw, 576px";

/**
 * "Cómo se hace" card: the demo (an uploaded photo, GIF or video, else the start/end
 * illustrations of free-exercise-db with their credit), numbered steps, tips and common mistakes.
 * `media` comes from resolveExerciseMedia. `coachOn`: the viewer may use the coach, so missing
 * content links to it (never otherwise).
 */
export function ExerciseGuide({ name, guide, media, coachOn }: { name: string; guide: Guide; media: ExerciseDisplayMedia; coachOn: boolean }) {
  if (!hasGuideContent(guide) && media.source !== "custom") {
    return (
      <p className="card t-meta flex items-start gap-2">
        <BookOpen className="mt-0.5 size-4 shrink-0 text-faint" aria-hidden="true" />
        <span>
          Aún no hay guía para este ejercicio.
          {coachOn && (
            <>
              {" "}
              <Link href="/coach" className="font-medium text-ink-2 underline underline-offset-2 hover:text-ink">
                Pídele al coach que la agregue.
              </Link>
            </>
          )}
        </span>
      </p>
    );
  }

  // Only well-formed dataset images (resolveExerciseMedia) ever reach next/image, never arbitrary URLs.
  const images = media.source === "guide" ? media.images : [];

  return (
    <section className="card flex flex-col gap-4" aria-labelledby="guide-title">
      <h2 id="guide-title" className="t-label font-sans">
        Cómo se hace
      </h2>

      {media.source === "custom" && <ExerciseDemo media={media} name={name} sizes={IMAGE_SIZES} />}

      {images.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className={images.length === 2 ? "guide-frames" : "relative aspect-[3/2]"}>
            {images.map((url, i) => (
              <figure key={url} className="guide-frame media-plate overflow-hidden rounded-card">
                <Image
                  src={url}
                  alt={images.length === 2 ? `${name}: ${FRAME_ALTS[i]}` : name}
                  fill
                  sizes={IMAGE_SIZES}
                  loading="lazy"
                  className="object-contain"
                />
                {images.length === 2 && (
                  <figcaption className="absolute bottom-2 left-2 rounded-full bg-canvas/80 px-2 py-0.5 text-xs font-medium text-ink backdrop-blur-sm">
                    {FRAME_LABELS[i]}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
          <p className="text-right text-xs text-faint">
            Imágenes:{" "}
            <a href={GUIDE_SOURCE_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink-2">
              free-exercise-db
            </a>
          </p>
        </div>
      )}

      {guide.instructions?.length ? (
        <ol className="t-body flex flex-col gap-2.5 text-ink">
          {guide.instructions.map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="num flex size-6 shrink-0 items-center justify-center rounded-full bg-tint text-xs font-semibold text-ink-2">
                {i + 1}
              </span>
              <span className="pt-0.5 leading-snug">{step}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="t-meta">
          Aún no hay pasos escritos.
          {coachOn && (
            <>
              {" "}
              <Link href="/coach" className="font-medium text-ink-2 underline underline-offset-2 hover:text-ink">
                Pídele al coach que los agregue.
              </Link>
            </>
          )}
        </p>
      )}

      <GuideList title="Consejos clave" items={guide.tips} icon={<Lightbulb className="size-4 text-info" />} />
      <GuideList title="Errores comunes" items={guide.commonMistakes} icon={<AlertTriangle className="size-4 text-warning" />} />
    </section>
  );
}

function GuideList({ title, items, icon }: { title: string; items: string[] | null; icon: ReactNode }) {
  if (!items?.length) return null;
  return (
    <div>
      <h3 className="t-label mb-2 flex items-center gap-1.5">
        {icon} {title}
      </h3>
      <ul className="t-body flex list-disc flex-col gap-1 pl-5 marker:text-dim">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
