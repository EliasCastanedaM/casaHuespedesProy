
# CHP Reservas — segunda iteración (borrador)
Adds protected operational list, manual reservation date/room changes, cumulative payment update, cancellation and atomic lead conversion. Existing web payments are untouched. External occupancy normalization contract supports scoped UID and safe incomplete snapshot behavior; no remote fetching.
Separate SQL proposal provides exclusion constraint for overlapping nightly bookings. Requires extension/schema/privilege review and isolated SQL tests. Does not cover maintenance blocks or legacy status transitions outside the proposed constraint. No production migration.
Remaining: actual PostgreSQL concurrency tests, payment reconciliation with legacy reporting, check-in/out lifecycle, role segregation, legacy admin mutation audit, maintenance locking, full external mapping persistence, public booking activation and end-to-end validation. Do not merge or enable yet.
