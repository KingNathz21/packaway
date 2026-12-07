CREATE TABLE IF NOT EXISTS packaway_extras (
 owner_uid TEXT NOT NULL REFERENCES packaway_users(uid),
 scope_key TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('flight','hotel','limit','return','wardrobe','template','settings')),
 entry_key TEXT NOT NULL,
 data TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(owner_uid,scope_key,kind,entry_key)
);
