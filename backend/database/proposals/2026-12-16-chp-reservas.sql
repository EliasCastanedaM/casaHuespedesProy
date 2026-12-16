
-- PROPOSAL: apply only in isolated DB first, never automatically.
BEGIN;
ALTER TABLE public.customers ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS registration_method text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS external_reference text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS manual_request_fingerprint text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS manual_received numeric(12,2);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS manual_payment_method text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS guest_composition jsonb;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS availability_interest_id bigint REFERENCES public.availability_interests(id);
CREATE UNIQUE INDEX IF NOT EXISTS chp_booking_interest_unique ON public.bookings(availability_interest_id) WHERE availability_interest_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.chp_booking_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 booking_id integer NOT NULL REFERENCES public.bookings(id),
 actor_id text NOT NULL, action text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.chp_booking_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.chp_booking_audit FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.chp_booking_audit_id_seq FROM PUBLIC, anon, authenticated;
-- External reference is scoped to a channel; no silent duplicate manual import.
CREATE UNIQUE INDEX IF NOT EXISTS chp_booking_external_ref_unique ON public.bookings(source,external_reference) WHERE registration_method='manual' AND external_reference IS NOT NULL;
COMMIT;
