-- Deleting a saved routine. Additive and idempotent: one nullable column, nothing else changes.
-- A deleted saved routine is only marked (soft delete): it disappears from "Rutinas guardadas" and
-- can never be active again, but the row stays because its past active periods (its own
-- activated_at / deactivated_at and routine_periods, which cascade on delete) keep feeding the
-- training streak. No backfill: every existing routine stays visible (archived_at NULL).
ALTER TABLE "routines" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;
