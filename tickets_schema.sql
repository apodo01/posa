-- Drop leftover stale enum types from old migrations
DROP TYPE IF EXISTS ticket_status   CASCADE;
DROP TYPE IF EXISTS ticket_priority CASCADE;

-- Drop old unrelated tables from first schema attempt
DROP TABLE IF EXISTS public.ticket_attachments CASCADE;
DROP TABLE IF EXISTS public.ticket_comments    CASCADE;

-- Drop app tables (cascade removes their triggers, indexes, policies)
DROP TABLE IF EXISTS public.agenda_settings CASCADE;
DROP TABLE IF EXISTS public.tickets         CASCADE;
DROP TABLE IF EXISTS public.users           CASCADE;

-- Drop helper functions
DROP FUNCTION IF EXISTS public.update_timestamp()          CASCADE;
DROP FUNCTION IF EXISTS public.set_current_user_code(TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.get_current_user_code()     CASCADE;

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Timestamp auto-update trigger
CREATE FUNCTION public.update_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- RLS session-variable helpers
CREATE FUNCTION public.set_current_user_code(user_code_param TEXT)
RETURNS VOID AS $$
BEGIN
  PERFORM set_config('app.current_user_code', user_code_param, TRUE);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE FUNCTION public.get_current_user_code()
RETURNS TEXT AS $$
BEGIN
  RETURN current_setting('app.current_user_code', TRUE);
END;
$$ LANGUAGE plpgsql STABLE;

-- 1. users
CREATE TABLE public.users (
  id            UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  code          TEXT        NOT NULL UNIQUE,
  pin_salt      TEXT        NOT NULL,
  pin_hash      TEXT        NOT NULL,
  user_name     TEXT,
  phone         TEXT,
  is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
  sync_version  INTEGER     NOT NULL DEFAULT 1,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TRIGGER users_updated_at
  BEFORE UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

CREATE INDEX idx_users_code      ON public.users(code);
CREATE INDEX idx_users_is_active ON public.users(is_active);

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin full access on users"
  ON public.users FOR ALL
  USING (public.get_current_user_code() = '001');

CREATE POLICY "User reads own row"
  ON public.users FOR SELECT
  USING (code = public.get_current_user_code());

-- 2. tickets
CREATE TABLE public.tickets (
  ticket_id   TEXT          PRIMARY KEY,
  user_code   TEXT          NOT NULL REFERENCES public.users(code) ON DELETE CASCADE,
  date        TEXT          NOT NULL,
  time        TEXT,
  user_name   TEXT,
  code        TEXT,
  phone       TEXT,
  numbers     TEXT[]        NOT NULL DEFAULT '{}',
  prices      TEXT[]        NOT NULL DEFAULT '{}',
  total       NUMERIC(12,2) NOT NULL DEFAULT 0,
  timestamp   BIGINT        NOT NULL DEFAULT (EXTRACT(EPOCH FROM now())*1000)::BIGINT,
  qr_data     TEXT,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TRIGGER tickets_updated_at
  BEFORE UPDATE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION public.update_timestamp();

CREATE INDEX idx_tickets_user_code ON public.tickets(user_code);
CREATE INDEX idx_tickets_date      ON public.tickets(date);
CREATE INDEX idx_tickets_timestamp ON public.tickets(timestamp DESC);

ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin full access on tickets"
  ON public.tickets FOR ALL
  USING (public.get_current_user_code() = '001');

CREATE POLICY "User manages own tickets"
  ON public.tickets FOR ALL
  USING (user_code = public.get_current_user_code());

-- 3. agenda_settings
CREATE TABLE public.agenda_settings (
  id         UUID        PRIMARY KEY DEFAULT uuid_generate_v4(),
  settings   JSONB       NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.agenda_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin writes agenda settings"
  ON public.agenda_settings FOR ALL
  USING (public.get_current_user_code() = '001');

CREATE POLICY "Any user reads agenda settings"
  ON public.agenda_settings FOR SELECT
  USING (public.get_current_user_code() IS NOT NULL);
