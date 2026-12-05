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

-- Copy existing agenda entries out of the legacy JSON settings column.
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
