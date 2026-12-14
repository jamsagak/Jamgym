-- A trainer's proposal that adjusts the member's current routine ("Editar rutina" on the member's
-- card). Additive and idempotent: one nullable column, nothing else changes. It holds the active
-- routine the proposal was prepared from (provenance only, no foreign key, like template_id), so
-- the member sees "ajustó tu rutina" instead of "te preparó una rutina". The proposal is still
-- answered with the same accept / reject flow. No backfill: every existing routine stays NULL.
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "adjusts_routine_id" uuid;
