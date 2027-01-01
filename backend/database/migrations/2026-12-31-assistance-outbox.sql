-- Apply before deploying the updated worker. Preserve sent messages and
-- provider failures. An old generic suppression cannot prove a cancellation.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE public.human_assistance_emails
  ADD COLUMN IF NOT EXISTS reviewed_through_id bigint,
  ADD COLUMN IF NOT EXISTS request_kind text NOT NULL DEFAULT 'guest_request';
ALTER TABLE public.human_assistance_emails
  DROP CONSTRAINT IF EXISTS human_assistance_emails_notify_status_check;
ALTER TABLE public.human_assistance_emails
  ADD CONSTRAINT human_assistance_emails_notify_status_check
  CHECK (notify_status IN ('pending','sending','sent','uncertain','failed',
                           'cancelled','review','superseded'));
UPDATE public.human_assistance_emails
   SET notify_status='review', updated_at=now()
 WHERE notify_status='failed'
   AND last_error='Aviso suprimido por cambio de contexto antes del envío';
COMMIT;
