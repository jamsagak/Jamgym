-- Cardio type per exercise: only the treadmill prescribes speed and incline; every other
-- machine or activity progresses by time. Additive: a new enum and a nullable column (NULL for
-- strength exercises), then existing cardio exercises get a type from their name and equipment,
-- with the same rules as domain/cardio.ts inferCardioType (first match wins, name before equipment).
CREATE TYPE "public"."cardio_type" AS ENUM('treadmill', 'bike', 'elliptical', 'rower', 'rope', 'stairs', 'other');--> statement-breakpoint
ALTER TABLE "exercises" ADD COLUMN "cardio_type" "cardio_type";--> statement-breakpoint
UPDATE "exercises" AS e
SET "cardio_type" = (
  SELECT COALESCE(
    (SELECT r.kind FROM (VALUES
        (1, 'treadmill', '\y(cinta|treadmill|caminadora|trotadora)\y'),
        (2, 'bike', '\y(bici|bicicleta|spinning|ciclismo|cicloergometro|bike)\y'),
        (3, 'elliptical', '\y(eliptica|elliptical)\y'),
        (4, 'rower', '\y(remo|ergometro|rower|rowing)\y'),
        (5, 'rope', '\y(cuerda|comba|saltar|jump rope)\y'),
        (6, 'stairs', '\y(escaladora|escalera|escaleras|stair|stepper|step mill)\y')
      ) AS r(rank, kind, pattern), (VALUES (1, e."name"), (2, e."equipment")) AS t(source, text)
      WHERE translate(lower(t.text), 'áéíóúüñ', 'aeiouun') ~ r.pattern
      ORDER BY t.source, r.rank
      LIMIT 1),
    'other'
  )::"cardio_type"
)
WHERE e."type" = 'cardio' AND e."cardio_type" IS NULL;
