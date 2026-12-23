-- Control general de atención: persistencia del modo para nuevos chats.
-- No modifica reservas, mensajes ni estados de resolución.
BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS public.meta_attention_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  manual_default boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Preserve the preexisting default (production currently starts chats in manual).
INSERT INTO public.meta_attention_settings(singleton, manual_default)
SELECT true, COALESCE((
  SELECT pg_get_expr(d.adbin, d.adrelid) IN ('true', 'TRUE', 'true::boolean', '''true''::boolean')
  FROM pg_catalog.pg_attrdef d
  JOIN pg_catalog.pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
  WHERE d.adrelid = 'public.meta_conversations'::regclass AND a.attname = 'handoff_active'
), false)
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
