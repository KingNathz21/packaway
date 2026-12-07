CREATE TABLE IF NOT EXISTS packaway_planner (
 trip_id TEXT NOT NULL REFERENCES packaway_trips(id) ON DELETE CASCADE,
 owner_uid TEXT NOT NULL REFERENCES packaway_users(uid),
 kind TEXT NOT NULL CHECK(kind IN ('day','bag','essential','budget')),
 entry_key TEXT NOT NULL,
 data TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(trip_id,owner_uid,kind,entry_key)
);
