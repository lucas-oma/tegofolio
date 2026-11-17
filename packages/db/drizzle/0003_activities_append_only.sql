-- The ledger is append-only (ADR-0016 rule 4): corrections are reversing activities, never edits.
-- The only exception is deleting data the user asked us to delete, which must run inside a transaction
-- that first executes: SET LOCAL tego.allow_ledger_delete = 'on';
CREATE FUNCTION tego_reject_activity_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('tego.allow_ledger_delete', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'activities are append-only: % is not allowed; record a reversing activity instead', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER activities_append_only
  BEFORE UPDATE OR DELETE ON activities
  FOR EACH ROW EXECUTE FUNCTION tego_reject_activity_change();
