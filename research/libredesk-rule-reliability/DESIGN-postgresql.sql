-- DESIGN ONLY; not executed against PostgreSQL and not an upstream migration.
-- Assumptions: conversation has a version bigint column, every relevant
-- mutation writes one event per version, UUIDs supplied by caller, DB clock.
CREATE TABLE rule_event_outbox (
    event_id uuid PRIMARY KEY,
    conversation_id bigint NOT NULL,
    aggregate_version bigint NOT NULL,
    event_type text NOT NULL,
    actor_kind text NOT NULL,
    actor_id bigint,
    causation_id uuid,
    correlation_id uuid NOT NULL,
    origin_rule_id bigint,
    rule_revision text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    state text NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending','leased','done','dead')),
    available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    lease_until timestamptz,
    lease_token bigint NOT NULL DEFAULT 0,
    attempts int NOT NULL DEFAULT 0,
    last_error text,
    UNIQUE (conversation_id, aggregate_version)
);
CREATE INDEX outbox_ready ON rule_event_outbox (available_at, conversation_id, aggregate_version)
    WHERE state IN ('pending','leased');
CREATE INDEX outbox_unfinished ON rule_event_outbox (conversation_id, aggregate_version)
    WHERE state <> 'done';
CREATE TABLE rule_action_execution (
    event_id uuid NOT NULL REFERENCES rule_event_outbox(event_id),
    rule_id bigint NOT NULL,
    rule_revision text NOT NULL,
    action_index int NOT NULL CHECK (action_index >= 0),
    idempotency_key text UNIQUE NOT NULL,
    state text NOT NULL CHECK (state IN ('pending','leased','succeeded','failed','unknown')),
    attempts int NOT NULL DEFAULT 0,
    last_error text,
    PRIMARY KEY (event_id, rule_id, rule_revision, action_index)
);

-- Write-side transaction (parameters schematic: bind in Go; adapt actual schema):
-- BEGIN;
-- SELECT status_id, version FROM conversations WHERE id=$1 FOR UPDATE;
-- UPDATE conversations SET status_id=$2, version=version+1
--   WHERE id=$1 AND version=$3 RETURNING id, status_id, version;
-- INSERT INTO rule_event_outbox (...) VALUES (...); -- exact before/after, actor, origin
-- COMMIT; -- report success only after commit; no side effect before commit
--
-- Claim transaction: short, never span external calls. The predecessor check
-- blocks a dead predecessor until explicit operator disposition. Under higher
-- concurrency, validate same-aggregate ordering with PostgreSQL integration
-- tests; a per-aggregate cursor/lock may be preferable to this simple query.
-- BEGIN;
-- WITH candidate AS (
--     SELECT o.event_id FROM rule_event_outbox o
--     WHERE ((o.state='pending' AND o.available_at <= clock_timestamp())
--         OR (o.state='leased' AND o.lease_until <= clock_timestamp()))
--     AND NOT EXISTS (
--         SELECT 1 FROM rule_event_outbox p
--         WHERE p.conversation_id=o.conversation_id
--           AND p.aggregate_version < o.aggregate_version AND p.state <> 'done')
--     ORDER BY o.available_at, o.conversation_id, o.aggregate_version
--     FOR UPDATE OF o SKIP LOCKED LIMIT $1
-- )
-- UPDATE rule_event_outbox o SET state='leased',
--     lease_token=lease_token+1, attempts=attempts+1,
--     lease_until=clock_timestamp()+$2::interval
-- FROM candidate c WHERE o.event_id=c.event_id RETURNING o.*;
-- COMMIT;
--
-- ACK after all required actions are durably succeeded:
-- UPDATE rule_event_outbox SET state='done', lease_until=NULL
-- WHERE event_id=$1 AND state='leased' AND lease_token=$2
--   AND lease_until>clock_timestamp();
-- Assert RowsAffected == 1. Zero means lost lease, not success.
--
-- Internal action: INSERT action execution idempotency record + domain mutation
-- or action-result event in SAME tx, with current lease/epoch and version guard.
-- External action: durable intent -> send stable idempotency key -> reconcile
-- response or mark unknown -> persist result. No DB tx around a network call.
-- DLQ/disposition: preserve original event, failure classification, operator
-- identity, and explicit skip/replay policy; never silently unblock successor.
