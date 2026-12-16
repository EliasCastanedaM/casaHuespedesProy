
-- Separate proposal, NOT applied. Run conflict/extension/lock review in isolated PostgreSQL first.
-- Existing nightly inventory already uses [check_in,check_out) and these four statuses.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE public.bookings ADD CONSTRAINT chp_no_booking_overlap
 EXCLUDE USING gist (room_id WITH =, daterange(check_in,check_out,'[)') WITH &&)
 WHERE (status IN ('pending','pending_payment','payment_reported','confirmed'));
COMMIT;
-- Blocked slots require a separate shared locking/validation policy; this alone does not protect them.
