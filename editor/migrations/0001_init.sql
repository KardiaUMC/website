-- Kardia site editor: first database schema.

-- People who can sign in. Addresses live here, never in the public repo.
CREATE TABLE users (
  email TEXT PRIMARY KEY,              -- lowercase
  name TEXT NOT NULL DEFAULT '',
  first_name TEXT NOT NULL DEFAULT '', -- shown on public changes ("Leslie: Home page")
  role TEXT NOT NULL CHECK (role IN ('admin', 'editor')),
  status TEXT NOT NULL CHECK (status IN ('invited', 'active')),
  invited_by TEXT,
  invited_at INTEGER,
  last_login INTEGER
);

-- Signed-in sessions. Only a hash of each session token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_email ON sessions(email);

-- One unpublished draft per page.
CREATE TABLE drafts (
  slug TEXT PRIMARY KEY,
  data TEXT NOT NULL,                  -- the page's JSON
  base_sha TEXT,                       -- the published file this draft started from
  updated_by TEXT NOT NULL,
  updated_by_name TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

-- Who is editing a page right now. A lock lapses if its editor stops checking in.
CREATE TABLE locks (
  slug TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL
);

-- Photos uploaded through the editor. The files wait in KV until their page is published.
CREATE TABLE media (
  name TEXT PRIMARY KEY,               -- file name under /media/
  content_type TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  uploaded_by TEXT NOT NULL,
  uploaded_at INTEGER NOT NULL,
  published_at INTEGER
);

-- Each publish, so the editor can report when GitHub has finished.
CREATE TABLE publishes (
  sha TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  email TEXT NOT NULL,
  at INTEGER NOT NULL
);

-- What happened, for admins.
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  email TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT ''
);
