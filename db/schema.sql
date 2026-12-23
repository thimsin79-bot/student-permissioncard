-- Student ID card app: Neon (Postgres) schema.
-- Run once in the Neon SQL editor, or: psql "$DATABASE_URL" -f db/schema.sql

CREATE TABLE IF NOT EXISTS students (
  id            TEXT PRIMARY KEY,                 -- 4-digit student ID, e.g. '0001'
  admission     TEXT NOT NULL,                    -- 6 digits, e.g. '005802'
  name_en       TEXT NOT NULL,
  name_kh       TEXT NOT NULL DEFAULT '',
  sex           TEXT NOT NULL CHECK (sex IN ('Male', 'Female')),
  sex_kh        TEXT NOT NULL DEFAULT '',
  grade_lep     TEXT NOT NULL DEFAULT '',
  grade_kep     TEXT NOT NULL DEFAULT '',
  permission    TEXT NOT NULL CHECK (permission IN ('Bike', 'Motorbike', 'Electric Motorbike', 'Walk')),
  plate         TEXT NOT NULL DEFAULT '',
  parent_name   TEXT NOT NULL DEFAULT '',
  parent_phone  TEXT NOT NULL DEFAULT '',
  allowed       BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One row per card printed (a print job of N cards writes N rows).
CREATE TABLE IF NOT EXISTS print_events (
  id          BIGSERIAL PRIMARY KEY,
  student_id  TEXT NOT NULL,                      -- kept even if the student is later deleted
  printed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS print_events_student_idx ON print_events (student_id);

CREATE TABLE IF NOT EXISTS activity_log (
  id          BIGSERIAL PRIMARY KEY,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  type        TEXT NOT NULL,                      -- print | add | edit | delete | import | reset | settings | login
  details     TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS activity_log_at_idx ON activity_log (at DESC);

-- App users (sign-in). Passwords are stored only as scrypt hashes.
CREATE TABLE IF NOT EXISTS users (
  id             BIGSERIAL PRIMARY KEY,
  username       TEXT NOT NULL UNIQUE,
  password_hash  TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Signed-in sessions. Only a SHA-256 hash of the cookie token is stored.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
