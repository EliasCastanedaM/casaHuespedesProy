CREATE TABLE IF NOT EXISTS public.availability_interests (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 channel text NOT NULL CHECK(channel IN ('whatsapp','instagram','facebook')),
 external_user_id text NOT NULL,
 offer_message_id bigint NOT NULL UNIQUE,
 consent_message_id bigint NOT NULL UNIQUE,
 customer_name text,
 room_name text,
 reference_rate numeric(10,2),
 dates_text text,
 guests_text text,
 preferences_text text,
 status text NOT NULL DEFAULT 'collecting' CHECK(status IN ('collecting','new','in_attention','converted','closed')),
 notify_status text NOT NULL DEFAULT 'pending' CHECK(notify_status IN ('pending','sending','sent','failed','uncertain','cancelled')),
 attempts integer NOT NULL DEFAULT 0,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 collect_until timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
 locked_at timestamptz,
 notified_at timestamptz,
 provider_message_id text,
 last_error text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS availability_interests_open_conversation ON public.availability_interests(channel,external_user_id) WHERE status IN ('collecting','new','in_attention');
CREATE INDEX IF NOT EXISTS availability_interests_notification ON public.availability_interests(next_attempt_at,id) WHERE notify_status='pending';
ALTER TABLE public.availability_interests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.availability_interests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.availability_interests_id_seq FROM PUBLIC, anon, authenticated;
