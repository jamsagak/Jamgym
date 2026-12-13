-- Data-only migration: Latin American Spanish in the shared exercise library (owner_user_id NULL).
-- Exercises people created themselves are left as they named them. Additive and idempotent.

-- 1. Renamed exercises (slug follows the name, so the seed keeps matching them). Skipped when
--    the new name already exists in the library.
UPDATE "exercises" AS e
SET "name" = 'Elevación de piernas acostado', "slug" = 'elevacion-de-piernas-acostado'
WHERE e."owner_user_id" IS NULL
  AND e."slug" = 'elevacion-de-piernas-tumbado'
  AND NOT EXISTS (
    SELECT 1 FROM "exercises" AS x WHERE x."owner_user_id" IS NULL AND x."slug" = 'elevacion-de-piernas-acostado'
  );
--> statement-breakpoint
UPDATE "exercises" AS e
SET "name" = 'Saltar la cuerda', "slug" = 'saltar-la-cuerda', "equipment" = 'Cuerda'
WHERE e."owner_user_id" IS NULL
  AND e."slug" = 'saltar-la-comba'
  AND NOT EXISTS (
    SELECT 1 FROM "exercises" AS x WHERE x."owner_user_id" IS NULL AND x."slug" = 'saltar-la-cuerda'
  );
--> statement-breakpoint

-- 2. Records already unlocked on those exercises carry the name in their title.
UPDATE "achievements"
SET "title" = replace(replace("title", 'Elevación de piernas tumbado', 'Elevación de piernas acostado'), 'Saltar la comba', 'Saltar la cuerda')
WHERE "exercise_id" IN (
    SELECT "id" FROM "exercises" WHERE "owner_user_id" IS NULL AND "slug" IN ('elevacion-de-piernas-acostado', 'saltar-la-cuerda')
  )
  AND ("title" LIKE '%Elevación de piernas tumbado%' OR "title" LIKE '%Saltar la comba%');
--> statement-breakpoint

-- 3. Guide texts of the shared library: "Coge" (vulgar in much of Latin America), "Túmbate"
--    and "la comba". Element by element, keeping the order; NULL (= not set) stays NULL.
UPDATE "exercises"
SET
  "instructions" = CASE WHEN "instructions" IS NULL THEN NULL ELSE ARRAY(
    SELECT replace(replace(replace(replace(replace(t.v,
      'Coge la barra', 'Toma la barra'), 'Coge la mancuerna', 'Sujeta la mancuerna'),
      'Túmbate', 'Acuéstate'), 'túmbate', 'acuéstate'), 'la comba', 'la cuerda')
    FROM unnest("instructions") WITH ORDINALITY AS t(v, i) ORDER BY t.i
  ) END,
  "tips" = CASE WHEN "tips" IS NULL THEN NULL ELSE ARRAY(
    SELECT replace(replace(replace(replace(replace(t.v,
      'Coge la barra', 'Toma la barra'), 'Coge la mancuerna', 'Sujeta la mancuerna'),
      'Túmbate', 'Acuéstate'), 'túmbate', 'acuéstate'), 'la comba', 'la cuerda')
    FROM unnest("tips") WITH ORDINALITY AS t(v, i) ORDER BY t.i
  ) END,
  "common_mistakes" = CASE WHEN "common_mistakes" IS NULL THEN NULL ELSE ARRAY(
    SELECT replace(replace(replace(replace(replace(t.v,
      'Coge la barra', 'Toma la barra'), 'Coge la mancuerna', 'Sujeta la mancuerna'),
      'Túmbate', 'Acuéstate'), 'túmbate', 'acuéstate'), 'la comba', 'la cuerda')
    FROM unnest("common_mistakes") WITH ORDINALITY AS t(v, i) ORDER BY t.i
  ) END
WHERE "owner_user_id" IS NULL
  AND array_to_string(
    coalesce("instructions", '{}') || coalesce("tips", '{}') || coalesce("common_mistakes", '{}'), E'\n'
  ) ~ '(Coge la (barra|mancuerna)|[Tt]úmbate|la comba)';
