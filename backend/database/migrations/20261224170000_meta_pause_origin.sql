SET LOCAL lock_timeout = '5s';
-- Existing manual chats have no reliable provenance. Preserve them.
ALTER TABLE public.meta_conversations
  ADD COLUMN paused_by_general boolean NOT NULL DEFAULT false;
CREATE OR REPLACE FUNCTION public.meta_track_general_pause()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Before meta_initialize_handoff_timestamp. Explicit requests supply a timestamp.
    NEW.paused_by_general := NEW.handoff_active IS TRUE
      AND NEW.handoff_requested_at IS NULL AND public.meta_default_handoff() IS TRUE;
  ELSIF NOT NEW.handoff_active OR OLD.handoff_active THEN
    -- An individual takeover, including a phone echo, owns the pause.
    NEW.paused_by_general := false;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER meta_general_pause_origin
BEFORE INSERT OR UPDATE OF handoff_active ON public.meta_conversations
FOR EACH ROW EXECUTE FUNCTION public.meta_track_general_pause();
