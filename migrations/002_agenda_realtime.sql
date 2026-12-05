-- Enable Postgres Changes notifications for agenda settings updates.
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
