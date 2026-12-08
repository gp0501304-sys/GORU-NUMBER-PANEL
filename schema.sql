CREATE TABLE IF NOT EXISTS client_links (
  telegram_id TEXT PRIMARY KEY,
  client_id INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id TEXT NOT NULL,
  number_id INTEGER NOT NULL,
  range_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  admin_result TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
CREATE INDEX IF NOT EXISTS idx_requests_telegram ON requests(telegram_id);
