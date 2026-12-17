
# CHP Reservas — segunda iteración (borrador)
Adds protected operational list, manual reservation date/room changes, cumulative payment update, cancellation and atomic lead conversion. Existing web payments are untouched. External occupancy normalization contract supports scoped UID and safe incomplete snapshot behavior; no remote fetching.
Separate SQL proposal provides exclusion constraint for overlapping nightly bookings. Requires extension/schema/privilege review and isolated SQL tests. Does not cover maintenance blocks or legacy status transitions outside the proposed constraint. No production migration.
Remaining: actual PostgreSQL concurrency tests, payment reconciliation with legacy reporting, check-in/out lifecycle, role segregation, legacy admin mutation audit, maintenance locking, full external mapping persistence, public booking activation and end-to-end validation. Do not merge or enable yet.

## UI and isolated tests
Mobile-first home, daily calendar, reservations, arrivals/departures view, lead conversion, sign-in return path and web manifest added. The install experience still needs validation on Android and iOS; no private data is cached. Connector storage proposal separates accounts, listings, event identities and runs; not applied or activated. Added a separate PostgreSQL 17 CI job with a synthetic schema and no production secrets; wait for actual CI results before asserting passing. No data or deployment changed in production.
