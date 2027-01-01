-- Errors the game ran into, one row per distinct error (worker/faults.ts).
--
--   fingerprint   Hash of the error with its changing parts taken out, so the
--                 same bug lands on one row in every build.
--   message/stack The latest sighting's own words. PRIVATE: the GitHub issue
--                 never carries them, because anyone can post to the route that
--                 writes them and the repo is public.
--   commit_sha    The build that raised the latest sighting, which names the
--                 source maps that read its stack.
--   browsers      JSON tally, {"Safari on iOS": 3}. A closed set of names.
--   synced_at     When the Worker last claimed this row to talk to GitHub.
--   filed_at      When its issue was opened. NULL until one was.
--
-- No player id, country or round. Additive only.

CREATE TABLE IF NOT EXISTS faults (
  fingerprint TEXT PRIMARY KEY,
  origin TEXT NOT NULL CHECK (origin IN ('browser', 'worker')),
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  place TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT NOT NULL,
  browsers TEXT NOT NULL DEFAULT '{}',
  count INTEGER NOT NULL DEFAULT 1,
  first_version TEXT NOT NULL,
  last_version TEXT NOT NULL,
  commit_sha TEXT NOT NULL,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  synced_at TEXT,
  filed_at TEXT,
  issue_number INTEGER
);

CREATE INDEX IF NOT EXISTS idx_faults_first_seen ON faults (first_seen);
