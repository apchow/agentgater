CREATE TABLE IF NOT EXISTS policy_rules (
  id SERIAL PRIMARY KEY,
  tool_pattern TEXT UNIQUE NOT NULL,
  description TEXT NOT NULL,
  require_approval BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO policy_rules (tool_pattern, description, require_approval) VALUES
  ('payments.refund', 'Gate customer refunds and credit memos before settlement', TRUE),
  ('github.merge_pr', 'Gate pull request merges into protected production branches', TRUE),
  ('gmail.send_external', 'Gate outbound emails to external domains or enterprise clients', TRUE),
  ('db.drop_table', 'Gate destructive schema drops and cascading table deletions', TRUE),
  ('infra.scale_cluster', 'Auto-allow read-only or bounded non-destructive scaling', FALSE)
ON CONFLICT (tool_pattern) DO NOTHING;

CREATE TABLE IF NOT EXISTS approval_requests (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  arguments JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'PENDING',
  risk_score INT NOT NULL DEFAULT 50,
  risk_level TEXT NOT NULL DEFAULT 'MEDIUM',
  blast_radius TEXT NOT NULL,
  ai_source TEXT NOT NULL DEFAULT 'netlify-ai-gateway',
  reviewer_note TEXT DEFAULT '',
  decided_by TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  decided_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS audit_log (
  seq SERIAL PRIMARY KEY,
  request_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  actor TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_approval_requests_status ON approval_requests(status, created_at DESC);
