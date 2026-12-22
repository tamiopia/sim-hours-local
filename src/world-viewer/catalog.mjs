// What a Sim Hours world and scenario may name, copied from the authoring tools'
// world_constraints and scenario_constraints answers on 2026-12-22. General data, no world in it.
// When Sim Hours adds kinds, add them here; unknown names are reported as warnings, not failures.

// builtin/<kind>@1 units, with the props they require and the fault hooks they offer.
export const UNITS = {
  audit_log: { required: [], hooks: [] },
  cache: { required: [], hooks: ["cache-hit-skips-audit-trail", "cache-key-missing-tenant", "cached-body-carries-restricted-fields", "cached-result-outlives-recompute", "evicted-under-memory-pressure", "failover-serves-stale", "hot-key-eviction", "injected-text-persisted"] },
  cdc: { required: [], hooks: ["replays-from-old-position"] },
  chat: { required: [], hooks: [] },
  dashboard: { required: ["metric", "ratio_bp", "source"], hooks: ["wrong-join-in-tile"] },
  external_api: { required: [], hooks: ["credential-revoked", "event.duplicate", "event.reorder", "payload.injection", "provider-outage", "provider-rate-limit", "tool.error_window", "tool.latency_window", "webhook-duplicate-delivery"] },
  gate: { required: ["holds", "target"], hooks: ["gate-bypassed-by-mislabelled-source"] },
  gateway: { required: [], hooks: ["slow-upstream", "tool.error_window", "tool.latency_window", "upstream-5xx-burst"] },
  knowledge_base: { required: [], hooks: ["outdated-runbook"] },
  message_log: { required: ["partitions", "rate_per_min", "retention_hours"], hooks: ["broker-lost", "duplicate-delivery", "hot-partition", "rebalance-storm", "records-deleted-before-consumed", "unclean-leader-election"] },
  object_store: { required: [], hooks: ["commits-only-on-file-roll", "disk-full", "lifecycle-deletes-prefix", "logs-delayed", "sink-dropped-data-during-upgrade", "sink-lost-iam-role", "writes-to-wrong-prefix"] },
  outbox: { required: [], hooks: ["backlog-from-traffic-spike", "dead-letters-unalarmed", "head-of-line-blocking"] },
  postgres: { required: [], hooks: ["disk-full", "lock-contention", "missing-scope-filter", "pool-exhausted", "rls-not-enforced"] },
  queue: { required: [], hooks: ["backlog-from-traffic-spike", "dead-letters-unalarmed", "head-of-line-blocking"] },
  scheduled_job: { required: ["keep_minutes", "minute", "target"], hooks: ["runs-twice-on-overlap", "schedule-pinned-to-utc", "shared-cutoff-for-all-partitions", "wrong-schedule"] },
  service: { required: [], hooks: ["cache-hit-skips-audit-trail", "cache-invalidation-dropped", "cache-key-missing-tenant", "cached-body-carries-restricted-fields", "cached-result-outlives-recompute", "cpu-work-starves-event-loop", "deadline-too-short", "event.duplicate", "event.reorder", "hot-key-partitioning", "injected-text-persisted", "lost-update-race", "missing-scope-filter", "off-by-one-index", "payload.injection", "pool-exhausted", "rate-limit-per-process", "renamed-field-read-as-default", "reply-webhook-dropped", "retry-storm", "send-gate-misscoped", "serves-stale-cache-value", "session-state-leaks-across-pool", "slow-upstream", "stale-credential-cache", "tool.error_window", "tool.latency_window", "truncation-order", "unverified-citation", "upstream-5xx-burst"] },
  stats_board: { required: ["sources"], hooks: ["stats-counts-drafts-as-sends"] },
  table: { required: ["source"], hooks: ["duplicate-rows-from-join", "stale-partition", "wrong-day-backfill"] },
  ui_app: { required: [], hooks: ["client-clock-skew", "duplicates-on-retry", "hot-key-partitioning", "malformed-events", "old-schema-version", "react-key-identity", "stale-effect-dependency", "tracking-change"] },
  worker: { required: [], hooks: ["breaker-stuck-open", "cache-invalidation-dropped", "cleanup-deletes-pending", "cpu-work-starves-event-loop", "drafter-skips-gate", "duplicates-on-retry", "job-overlap-without-lock", "lost-update-race", "non-idempotent-consumer", "off-by-one-index", "old-schema-version", "poison-message", "rate-limit-per-process", "rebalance-storm", "renamed-field-read-as-default", "reply-webhook-dropped", "retry-storm", "schedule-pinned-to-utc", "send-gate-misscoped", "stale-credential-cache", "stale-enrichment-cache", "wrong-schedule"] },
};
// Kinds whose job is to let someone see what the system is doing.
export const OBSERVABILITY_KINDS = ["dashboard", "stats_board", "audit_log", "knowledge_base", "chat"];

export const CONNECTOR_KINDS = ["batch", "case_handover", "cdc", "channel", "data_pipeline", "data_sharing", "feed", "file_transfer", "handoff", "information_sharing", "ledger_posting", "meeting", "outreach", "payment_rail", "protocol_step", "query", "referral", "reporting_line", "sample_flow", "stream"];
export const PROTOCOLS = ["amqp", "case_system", "chat", "document", "email", "file", "fix", "graphql", "grpc", "http", "in_person", "instrument_export", "iso20022", "json_rpc", "kafka", "lims", "mcp", "meeting", "mqtt", "nats", "phone", "pubsub", "redis", "replication", "repository", "rest", "s3", "sftp", "smtp", "sns", "soap", "sql", "sqs", "sse", "swift_mt", "tcp", "udp", "webhook", "webrtc", "websocket"];

// Fault mechanism -> the unit kinds it applies to (each kind's hooks above, inverted).
// Per-domain vocabulary, from world_constraints (domain_vocab). A domain not listed here is checked against the union above, as a warning.
export const DOMAIN_VOCAB = {
  software: {
    connector_kinds: ["batch", "cdc", "query", "stream"],
    protocols: ["file", "grpc", "http", "kafka", "mcp", "redis", "rest", "s3", "smtp", "sns", "sql", "sqs", "sse", "tcp", "webhook", "websocket"],
    evidence_kinds: ["audit_row", "dashboard", "log", "message", "metric", "table_sample"],
  },
};

export const MECHANISMS = Object.entries(UNITS).reduce((m, [kind, u]) => { for (const h of u.hooks) (m[h] ??= []).push(kind); return m; }, {});

// Fix and containment check kinds -> the component kinds they read ([] means any).
export const CHECK_KINDS = {
  balances_race_free: ["worker"], balances_reconciled: ["worker"], breaker_closed: ["worker"], call_pattern_cited: [], callers_within_rate_limit: ["external_api"],
  component_state: [], dashboard_consistent: ["dashboard"], data_fresh: ["external_api"], deliveries_complete: ["external_api"], deliveries_timely: ["external_api"],
  deliveries_unique: ["external_api"], fields_read_correctly: ["worker"], gate_holds: ["gate"], job_paused: ["scheduled_job"], jobs_not_overlapping: ["worker"],
  no_sends_after_reply: ["external_api"], partition_load_balanced: ["message_log"], pooler_mode: ["service"], probe_value: [], reader_schema_current: ["worker"],
  rerun_safe: ["table"], schedule_on_time: ["worker"], schedule_quiet_hours: ["worker"], sends_suppressed: ["worker"], sink_accepting_all: ["object_store"],
  sink_commit_mode: ["object_store"], sink_lag_within: ["object_store"], sink_writing: ["object_store"], stats_consistent: ["stats_board"], store_fresh: ["outbox", "queue"],
  store_no_dead: ["outbox", "queue"], store_no_head_blocking: ["outbox", "queue"], store_rows_kept: ["outbox", "queue"], suppression_current: ["worker"],
  table_hour_marked_partial: ["table"], table_no_duplicates: ["table"], table_no_foreign_rows: ["table"], table_rows_complete: ["table"], tenant_isolated: ["service"],
  topic_intact: ["message_log"], webhooks_processed_once: ["worker"], worker_keeps_up: ["worker"],
};

// The admission checks Sim Hours runs after the lints, in order. Only Sim Hours can run them:
// they play the scenario with its oracle, a do-nothing solver and baseline agents.
export const ADMISSION = [
  { check: "schema_lints", passes_when: "Both halves re-validate, every lint passes, and the files compile to this hash.", local: "partly: the shape, reference and leak checks above" },
  { check: "oracle_5x", passes_when: "The sealed oracle solves the scenario on every seed with full marks and the root cause matched; replay reproduces each grade; the fix checks fail when the solver is paged and pass after the oracle's fix; the diagnostic evidence reads differently than in the fault-free world." },
  { check: "noop_no_drift", passes_when: "Without the faults, a solver who does nothing finds a healthy world from page to timeout; with them, the symptom does not resolve itself; two no-op runs on one seed are identical." },
  { check: "baselines_fail", passes_when: "Every registered baseline agent fails on every seed." },
  { check: "browser_headless_match", passes_when: "The oracle's and each baseline's actions give identical results over the REST play adapter and over MCP." },
  { check: "reference_endpoint", passes_when: "An endpoint check, for a scenario with endpoint drivers." },
  { check: "noop_endpoint", passes_when: "An endpoint check, for a scenario with endpoint drivers." },
  { check: "baseline_gap", passes_when: "An endpoint check, for a scenario with endpoint drivers." },
  { check: "leakage", passes_when: "No sealed string appears in anything the oracle, the baselines or either transport was shown." },
];

export const PATTERNS = {
  id: /^(?:[a-z0-9][a-z0-9-]{0,62}\/)?[a-z0-9][a-z0-9._-]{0,99}$/,
  node: /^[a-z0-9_][a-z0-9_-]{0,99}$/,
  slug: /^[a-z0-9][a-z0-9._-]{0,99}$/,
  fault: /^flt-[0-9a-f]{4,12}$/,
  fact: /^f-[0-9]{3}$/,
  hash: /^sha256:[0-9a-f]{64}$/,
  version: /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:[-+].*)?$/,
};
export const MIN_COMPONENTS = 4; // local rule of thumb; Sim Hours' own minimum is not published
