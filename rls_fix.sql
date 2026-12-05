-- ============================================================
-- RLS Fix — replace session-variable policies with working ones
-- The app uses its own PIN auth, not Supabase Auth.
-- Each HTTP call is a separate transaction so set_config()
-- does NOT persist between calls.
-- ============================================================

-- ── tickets: drop old broken policies ────────────────────────
DROP POLICY IF EXISTS "Admin full access on tickets"  ON public.tickets;
DROP POLICY IF EXISTS "User manages own tickets"       ON public.tickets;

-- Allow anon key to INSERT any ticket (app handles its own auth)
CREATE POLICY "Allow ticket inserts"
  ON public.tickets FOR INSERT
  WITH CHECK (true);

-- Allow anon key to UPDATE/DELETE any ticket
CREATE POLICY "Allow ticket updates"
  ON public.tickets FOR UPDATE
  USING (true) WITH CHECK (true);

CREATE POLICY "Allow ticket deletes"
  ON public.tickets FOR DELETE
  USING (true);

-- Allow anon key to SELECT any ticket
-- (admin vs user filtering is done in app code, not DB)
CREATE POLICY "Allow ticket reads"
  ON public.tickets FOR SELECT
  USING (true);

-- ── users: same fix ──────────────────────────────────────────
DROP POLICY IF EXISTS "Admin full access on users" ON public.users;
DROP POLICY IF EXISTS "User reads own row"          ON public.users;

CREATE POLICY "Allow user reads"
  ON public.users FOR SELECT
  USING (true);

CREATE POLICY "Allow user writes"
  ON public.users FOR ALL
  WITH CHECK (true);

-- ── agenda_settings: same fix ────────────────────────────────
DROP POLICY IF EXISTS "Admin writes agenda settings"   ON public.agenda_settings;
DROP POLICY IF EXISTS "Any user reads agenda settings" ON public.agenda_settings;

CREATE POLICY "Allow agenda reads"
  ON public.agenda_settings FOR SELECT
  USING (true);

CREATE POLICY "Allow agenda writes"
  ON public.agenda_settings FOR ALL
  WITH CHECK (true);

-- Store each winning number as its own readable agenda row.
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

INSERT INTO public.agenda_numbers (date, number)
SELECT
  (number_entry.value->>'date')::date,
  number_entry.value->>'number'
FROM public.agenda_settings AS settings_row
CROSS JOIN LATERAL jsonb_each(
  CASE
    WHEN jsonb_typeof(settings_row.settings->'monthlyAgendas') = 'object'
      THEN settings_row.settings->'monthlyAgendas'
    ELSE '{}'::jsonb
  END
) AS month_entry
CROSS JOIN LATERAL jsonb_array_elements(
  CASE
    WHEN jsonb_typeof(month_entry.value->'numbers') = 'array'
      THEN month_entry.value->'numbers'
    ELSE '[]'::jsonb
  END
) AS number_entry
WHERE number_entry.value->>'date' IS NOT NULL
  AND number_entry.value->>'number' ~ '^\d{3}$'
ON CONFLICT (date) DO UPDATE
SET number = EXCLUDED.number;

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
