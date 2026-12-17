PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  source_type TEXT NOT NULL DEFAULT 'rss',
  language TEXT NOT NULL DEFAULT 'en',
  category TEXT NOT NULL DEFAULT 'technology',
  reliability_notes TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0,1)),
  poll_interval_minutes INTEGER NOT NULL DEFAULT 30 CHECK(poll_interval_minutes >= 5),
  last_fetched_at TEXT,
  next_run_at TEXT,
  etag TEXT,
  last_modified TEXT,
  failure_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sources_due ON sources(enabled,next_run_at);
CREATE TABLE IF NOT EXISTS fetch_runs (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL,
  status_code INTEGER,
  items_found INTEGER NOT NULL DEFAULT 0,
  items_new INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY,
  source_id INTEGER NOT NULL REFERENCES sources(id),
  canonical_url TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT,
  summary_en TEXT,
  summary_hi TEXT,
  image_url TEXT,
  content TEXT,
  language TEXT NOT NULL DEFAULT 'en',
  published_at TEXT,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  category TEXT NOT NULL DEFAULT 'technology',
  importance INTEGER NOT NULL DEFAULT 1 CHECK(importance BETWEEN 1 AND 5),
  content_hash TEXT NOT NULL,
  event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK(is_read IN (0,1))
);
CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_first_seen ON articles(first_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_source ON articles(source_id);
CREATE INDEX IF NOT EXISTS idx_articles_event ON articles(event_id);
CREATE INDEX IF NOT EXISTS idx_articles_hash ON articles(content_hash);
CREATE TABLE IF NOT EXISTS article_versions (
  id INTEGER PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  content_hash TEXT NOT NULL,
  content TEXT,
  captured_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(article_id, content_hash)
);
CREATE TABLE IF NOT EXISTS article_sources (
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')) ,
  PRIMARY KEY(article_id,source_id)
);
CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  aliases TEXT NOT NULL DEFAULT '[]',
  description TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS article_topics (
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  score REAL NOT NULL DEFAULT 1,
  PRIMARY KEY(article_id, topic_id)
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  summary TEXT,
  fingerprint TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active',
  first_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  importance INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS event_articles (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL DEFAULT 'coverage',
  PRIMARY KEY(event_id, article_id)
);
CREATE TABLE IF NOT EXISTS event_topics (
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  PRIMARY KEY(event_id,topic_id)
);
CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY,
  event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  claim_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'reported',
  confidence_label TEXT NOT NULL DEFAULT 'unassessed',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_claim_event_text ON claims(event_id,claim_text) WHERE event_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS claim_evidence (
  id INTEGER PRIMARY KEY,
  claim_id INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  evidence_type TEXT NOT NULL DEFAULT 'supports',
  excerpt TEXT,
  UNIQUE(claim_id, article_id, evidence_type)
);
CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  priority INTEGER NOT NULL DEFAULT 5,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 4,
  scheduled_at TEXT NOT NULL DEFAULT (datetime('now')),
  lease_owner TEXT,
  lease_until TEXT,
  heartbeat_at TEXT,
  last_error TEXT,
  result TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_jobs_ready ON jobs(status, scheduled_at, priority);
CREATE TABLE IF NOT EXISTS job_attempts (
  id INTEGER PRIMARY KEY,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  error TEXT,
  UNIQUE(job_id, attempt)
);
CREATE TABLE IF NOT EXISTS telegram_inbox (
  update_id INTEGER PRIMARY KEY,
  payload TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  status TEXT NOT NULL DEFAULT 'received',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  processed_at TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_telegram_inbox_retry ON telegram_inbox(status,next_retry_at);
CREATE TABLE IF NOT EXISTS conversations (
  id INTEGER PRIMARY KEY,
  telegram_user_id INTEGER NOT NULL,
  chat_id INTEGER NOT NULL,
  language TEXT NOT NULL DEFAULT 'both',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(telegram_user_id, chat_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS research_sessions (
  id INTEGER PRIMARY KEY,
  conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
  telegram_update_id INTEGER UNIQUE,
  question TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  answer TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT
);
CREATE TABLE IF NOT EXISTS research_sources (
  session_id INTEGER NOT NULL REFERENCES research_sessions(id) ON DELETE CASCADE,
  article_id INTEGER NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  relevance REAL NOT NULL DEFAULT 1,
  PRIMARY KEY(session_id, article_id)
);
CREATE TABLE IF NOT EXISTS memory_items (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,
  topic_id INTEGER REFERENCES topics(id) ON DELETE SET NULL,
  content TEXT NOT NULL,
  provenance TEXT NOT NULL DEFAULT '{}',
  dedupe_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  action TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'system',
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE VIRTUAL TABLE IF NOT EXISTS article_search USING fts5(title, summary, content, content='articles', content_rowid='id', tokenize='unicode61');
CREATE TRIGGER IF NOT EXISTS articles_ai AFTER INSERT ON articles BEGIN
  INSERT INTO article_search(rowid, title, summary, content) VALUES (new.id, new.title, coalesce(new.summary,''), coalesce(new.content,''));
END;
CREATE TRIGGER IF NOT EXISTS articles_ad AFTER DELETE ON articles BEGIN
  INSERT INTO article_search(article_search, rowid, title, summary, content) VALUES ('delete', old.id, old.title, coalesce(old.summary,''), coalesce(old.content,''));
END;
CREATE TRIGGER IF NOT EXISTS articles_au AFTER UPDATE OF title, summary, content ON articles BEGIN
  INSERT INTO article_search(article_search, rowid, title, summary, content) VALUES ('delete', old.id, old.title, coalesce(old.summary,''), coalesce(old.content,''));
  INSERT INTO article_search(rowid, title, summary, content) VALUES (new.id, new.title, coalesce(new.summary,''), coalesce(new.content,''));
END;
INSERT OR IGNORE INTO schema_migrations(version) VALUES (1);

CREATE TABLE IF NOT EXISTS alerts_sent (article_id INTEGER PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE, sent_at TEXT NOT NULL DEFAULT (datetime('now')));

CREATE TABLE IF NOT EXISTS collection_runs (
  id INTEGER PRIMARY KEY,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  sources_attempted INTEGER NOT NULL DEFAULT 0,
  sources_succeeded INTEGER NOT NULL DEFAULT 0,
  sources_failed INTEGER NOT NULL DEFAULT 0,
  articles_new INTEGER NOT NULL DEFAULT 0,
  trigger_source TEXT NOT NULL DEFAULT 'scheduler',
  notes TEXT
);
CREATE TABLE IF NOT EXISTS report_runs (
  id INTEGER PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  trigger_source TEXT NOT NULL DEFAULT 'system',
  language TEXT NOT NULL DEFAULT 'both',
  coverage_hours INTEGER NOT NULL DEFAULT 24,
  article_count INTEGER NOT NULL DEFAULT 0,
  event_count INTEGER NOT NULL DEFAULT 0,
  source_count INTEGER NOT NULL DEFAULT 0,
  body_html TEXT,
  body_json TEXT,
  delivery_parts INTEGER,
  error TEXT,
  started_at TEXT,
  finished_at TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS report_items (
  id INTEGER PRIMARY KEY,
  report_id INTEGER NOT NULL REFERENCES report_runs(id) ON DELETE CASCADE,
  event_id INTEGER REFERENCES events(id) ON DELETE SET NULL,
  section TEXT NOT NULL,
  tier TEXT NOT NULL,
  score REAL NOT NULL DEFAULT 0,
  title TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_report_items_report ON report_items(report_id);
CREATE TABLE IF NOT EXISTS telegram_deliveries (
  id INTEGER PRIMARY KEY,
  report_id INTEGER REFERENCES report_runs(id) ON DELETE SET NULL,
  chat_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  parts INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  delivered_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
