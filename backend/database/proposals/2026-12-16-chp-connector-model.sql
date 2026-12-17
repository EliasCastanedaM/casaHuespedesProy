
-- Schema proposal only. No remote calls, credentials, jobs or external writes enabled.
BEGIN;
CREATE TABLE IF NOT EXISTS public.chp_connector_accounts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 provider text NOT NULL, account_ref text NOT NULL, enabled boolean NOT NULL DEFAULT false,
 UNIQUE(provider,account_ref)
);
CREATE TABLE IF NOT EXISTS public.chp_connector_mappings (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 account_id bigint NOT NULL REFERENCES public.chp_connector_accounts(id),
 listing_ref text NOT NULL, room_id integer REFERENCES public.rooms(id),
 category_slug varchar REFERENCES public.room_categories(slug),
 CHECK ((room_id IS NOT NULL)::integer+(category_slug IS NOT NULL)::integer=1),
 UNIQUE(account_id,listing_ref)
);
CREATE TABLE IF NOT EXISTS public.chp_connector_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 mapping_id bigint NOT NULL REFERENCES public.chp_connector_mappings(id),
 external_uid text NOT NULL, check_in date NOT NULL, check_out date NOT NULL,
 event_state text NOT NULL CHECK(event_state IN ('occupied','cancelled','missing_review')),
 booking_id integer REFERENCES public.bookings(id), last_seen timestamptz NOT NULL DEFAULT now(),
 CHECK(check_out>check_in), UNIQUE(mapping_id,external_uid)
);
CREATE TABLE IF NOT EXISTS public.chp_connector_runs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 account_id bigint NOT NULL REFERENCES public.chp_connector_accounts(id),
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 status text NOT NULL CHECK(status IN ('running','success','partial','failed')),
 error_code text
);
ALTER TABLE public.chp_connector_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chp_connector_mappings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chp_connector_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chp_connector_runs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chp_connector_accounts,public.chp_connector_mappings,public.chp_connector_events,public.chp_connector_runs FROM PUBLIC,anon,authenticated;
REVOKE ALL ON SEQUENCE public.chp_connector_accounts_id_seq,public.chp_connector_mappings_id_seq,public.chp_connector_events_id_seq,public.chp_connector_runs_id_seq FROM PUBLIC,anon,authenticated;
COMMIT;
-- Future reconciliation MUST project occupancy through shared inventory, not count this table as available inventory.
