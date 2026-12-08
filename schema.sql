-- Run this migration against a dedicated Cloudflare D1 database.
-- Firebase user IDs are manually approved; an authenticated Firebase account alone is insufficient.
CREATE TABLE IF NOT EXISTS packaway_users (
  uid TEXT PRIMARY KEY,
  role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('admin','member')),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS packaway_trips (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  destination TEXT NOT NULL DEFAULT '',
  departure TEXT NOT NULL,
  return_date TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS packaway_items (
  id TEXT PRIMARY KEY,
  trip_id TEXT NOT NULL REFERENCES packaway_trips(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK(scope IN ('personal','shared')),
  owner_uid TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK(quantity BETWEEN 1 AND 999),
  packed INTEGER NOT NULL DEFAULT 0 CHECK(packed IN (0,1)),
  need_to_buy INTEGER NOT NULL DEFAULT 0 CHECK(need_to_buy IN (0,1)),
  bought INTEGER NOT NULL DEFAULT 0 CHECK(bought IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS packaway_items_lookup ON packaway_items(trip_id,scope,owner_uid);

CREATE TABLE IF NOT EXISTS packaway_planner (
 trip_id TEXT NOT NULL REFERENCES packaway_trips(id) ON DELETE CASCADE,
 owner_uid TEXT NOT NULL REFERENCES packaway_users(uid),
 kind TEXT NOT NULL CHECK(kind IN ('day','bag','essential','budget')),
 entry_key TEXT NOT NULL,
 data TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(trip_id,owner_uid,kind,entry_key)
);

CREATE TABLE IF NOT EXISTS packaway_extras (
 owner_uid TEXT NOT NULL REFERENCES packaway_users(uid),
 scope_key TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('flight','hotel','limit','return','wardrobe','template','settings')),
 entry_key TEXT NOT NULL,
 data TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(owner_uid,scope_key,kind,entry_key)
);
