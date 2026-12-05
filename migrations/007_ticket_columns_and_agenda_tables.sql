-- ==============================================================================
-- 007_ticket_columns_and_agenda_tables.sql
-- Bring an existing partial live schema in sync with direct client sync & CloudSync.
-- Safe to run multiple times (idempotent).
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. Ensure public.tickets has all columns expected by the app and utils/supabase.ts
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS user_code TEXT,
  ADD COLUMN IF NOT EXISTS time TEXT,
  ADD COLUMN IF NOT EXISTS user_name TEXT,
  ADD COLUMN IF NOT EXISTS phone TEXT,
  ADD COLUMN IF NOT EXISTS qr_data TEXT,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_user_code ON public.tickets(user_code);

DROP TRIGGER IF EXISTS update_tickets_updated_at ON public.tickets;
CREATE TRIGGER update_tickets_updated_at
  BEFORE UPDATE ON public.tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- 2. Ensure public.agenda_settings exists
CREATE TABLE IF NOT EXISTS public.agenda_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

ALTER TABLE public.agenda_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can read agenda settings" ON public.agenda_settings;
CREATE POLICY "Anyone can read agenda settings"
  ON public.agenda_settings FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Admin can modify agenda settings" ON public.agenda_settings;
CREATE POLICY "Admin can modify agenda settings"
  ON public.agenda_settings FOR ALL
  USING (public.get_current_user_code() = '001');

GRANT SELECT, INSERT, UPDATE, DELETE ON public.agenda_settings TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'agenda_settings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.agenda_settings;
  END IF;
END;
$$;

-- 3. Ensure public.agenda_numbers exists
CREATE TABLE IF NOT EXISTS public.agenda_numbers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  date DATE NOT NULL UNIQUE,
  number VARCHAR(3) NOT NULL CHECK (number ~ '^\d{3}$')
);

ALTER TABLE public.agenda_numbers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Agenda numbers are readable" ON public.agenda_numbers;
CREATE POLICY "Agenda numbers are readable"
  ON public.agenda_numbers FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "Agenda numbers are writable" ON public.agenda_numbers;
CREATE POLICY "Agenda numbers are writable"
  ON public.agenda_numbers FOR INSERT
  WITH CHECK (true);

DROP POLICY IF EXISTS "Agenda numbers are updatable" ON public.agenda_numbers;
CREATE POLICY "Agenda numbers are updatable"
  ON public.agenda_numbers FOR UPDATE
  USING (true)
  WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE ON public.agenda_numbers TO anon, authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'agenda_numbers'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.agenda_numbers;
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
