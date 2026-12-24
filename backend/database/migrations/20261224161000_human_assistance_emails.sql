CREATE TABLE public.human_assistance_emails (
  id bigint PRIMARY KEY REFERENCES public.meta_messages(id) ON DELETE CASCADE,
  notify_status text NOT NULL DEFAULT 'pending'
    CHECK (notify_status IN ('pending','sending','sent','uncertain','failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_at timestamptz,
  notified_at timestamptz,
  provider_message_id text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.human_assistance_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.human_assistance_emails FROM anon, authenticated, PUBLIC;
CREATE INDEX human_assistance_pending ON public.human_assistance_emails(next_attempt_at,id)
  WHERE notify_status = 'pending';
