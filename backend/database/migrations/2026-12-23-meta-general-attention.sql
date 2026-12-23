-- Control general de atención: persistencia del modo para nuevos chats.
-- No modifica reservas, mensajes ni estados de resolución.
BEGIN;
CREATE TABLE IF NOT EXISTS public.meta_attention_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  manual_default boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.meta_attention_settings(singleton) VALUES (true)
ON CONFLICT (singleton) DO NOTHING;
ALTER TABLE public.meta_attention_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.meta_attention_settings FROM anon, authenticated;
CREATE OR REPLACE FUNCTION public.meta_default_handoff()
RETURNS boolean LANGUAGE sql STABLE SET search_path = public, pg_temp
AS $$ SELECT manual_default FROM public.meta_attention_settings WHERE singleton = true $$;
ALTER TABLE public.meta_conversations ALTER COLUMN handoff_active
  SET DEFAULT public.meta_default_handoff();
CREATE OR REPLACE FUNCTION public.meta_initialize_handoff_timestamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.handoff_active AND NEW.handoff_requested_at IS NULL THEN
    NEW.handoff_requested_at := CURRENT_TIMESTAMP;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS meta_initialize_handoff_timestamp ON public.meta_conversations;
CREATE TRIGGER meta_initialize_handoff_timestamp BEFORE INSERT ON public.meta_conversations
FOR EACH ROW EXECUTE FUNCTION public.meta_initialize_handoff_timestamp();
COMMIT;
