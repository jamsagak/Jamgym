import { AlertTriangle, BookOpen, Lightbulb } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { GUIDE_IMAGE_PATH_RE, GUIDE_SOURCE_URL, guideImageUrl, hasGuideContent, type ExerciseGuide as Guide } from "@/domain/exerciseGuide";

const FRAME_LABELS = ["Inicio", "Final"];
const FRAME_ALTS = ["posición inicial", "posición final"];
const IMAGE_SIZES = "(max-width: 640px) 100vw, 576px";

/** "Cómo se hace" card: start/end illustrations, numbered steps, tips and common mistakes. */
export function ExerciseGuide({ name, guide }: { name: string; guide: Guide }) {
  if (!hasGuideContent(guide)) {
    return (
      <p className="card flex items-start gap-2 text-sm text-muted">
        <BookOpen className="mt-0.5 size-4 shrink-0 text-faint" />
        <span>
          Aún no hay guía para este ejercicio.{" "}
          <Link href="/coach" className="font-medium text-accent underline-offset-2 hover:underline">
            Pídele al coach que la agregue.
          </Link>
        </span>
      </p>
    );
  }

  // Only well-formed dataset paths ever reach next/image (never arbitrary URLs).
  const images = (guide.guideImages ?? []).filter((path) => GUIDE_IMAGE_PATH_RE.test(path)).slice(0, 2);

  return (
    <section className="card flex flex-col gap-4" aria-labelledby="guide-title">
      <h2 id="guide-title" className="flex items-center gap-2 text-sm font-semibold tracking-wide text-ink-2 uppercase">
        <BookOpen className="size-4 text-accent" /> Cómo se hace
      </h2>

      {images.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className={images.length === 2 ? "guide-frames" : "relative aspect-[3/2]"}>
            {images.map((path, i) => (
              <figure key={path} className="guide-frame media-plate overflow-hidden rounded-xl">
                <Image
                  src={guideImageUrl(path)}
                  alt={images.length === 2 ? `${name}: ${FRAME_ALTS[i]}` : name}
                  fill
                  sizes={IMAGE_SIZES}
                  loading="lazy"
                  className="object-contain"
                />
                {images.length === 2 && (
                  <figcaption className="absolute bottom-1.5 left-1.5 rounded-md bg-canvas/75 px-1.5 py-0.5 text-[11px] font-medium text-ink">
                    {FRAME_LABELS[i]}
                  </figcaption>
                )}
              </figure>
            ))}
          </div>
          <p className="text-right text-[11px] text-faint">
            Imágenes:{" "}
            <a href={GUIDE_SOURCE_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink-2">
              free-exercise-db
            </a>
          </p>
        </div>
      )}

      {guide.instructions?.length ? (
        <ol className="flex flex-col gap-2 text-sm text-ink">
          {guide.instructions.map((step, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand/15 text-xs font-semibold text-accent">
                {i + 1}
              </span>
              <span className="pt-0.5 leading-snug">{step}</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted">
          Aún no hay pasos escritos.{" "}
          <Link href="/coach" className="font-medium text-accent underline-offset-2 hover:underline">
            Pídele al coach que los agregue.
          </Link>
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
      <h3 className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
        {icon} {title}
      </h3>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ink-2 marker:text-dim">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
