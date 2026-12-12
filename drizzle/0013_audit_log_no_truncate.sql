-- trainer_audit_log is append-only: row-level triggers do not fire on TRUNCATE, so block it too.
CREATE TRIGGER "trainer_audit_log_no_truncate" BEFORE TRUNCATE ON "trainer_audit_log" FOR EACH STATEMENT EXECUTE FUNCTION "trainer_audit_log_append_only"();
