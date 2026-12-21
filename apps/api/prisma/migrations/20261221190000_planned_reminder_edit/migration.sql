-- « Modifier » a reminder planned by hand (19/12/2026): its channel and object change too, and its warning (caps, hours)
-- is worked out again; once done, nothing of it changes.
GRANT UPDATE (kind, title, warning) ON planned_reminders TO legarec_staff;

CREATE OR REPLACE FUNCTION app.keep_done_reminder() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF OLD.done_at IS NOT NULL AND (NEW.done_at IS DISTINCT FROM OLD.done_at OR NEW.due_on IS DISTINCT FROM OLD.due_on OR NEW.due_time IS DISTINCT FROM OLD.due_time
    OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.title IS DISTINCT FROM OLD.title OR NEW.warning IS DISTINCT FROM OLD.warning) THEN
    RAISE EXCEPTION 'reminder done' USING ERRCODE = 'LG409';
  END IF;
  RETURN NEW;
END
$$;
