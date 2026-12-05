CREATE TABLE IF NOT EXISTS public.ticket_sync_pin_attempts (
  user_code TEXT PRIMARY KEY,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until TIMESTAMPTZ
);

ALTER TABLE public.ticket_sync_pin_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ticket_sync_pin_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.ticket_sync_pin_attempts TO service_role;

CREATE OR REPLACE FUNCTION public.record_ticket_sync_pin_attempt(
  p_user_code TEXT,
  p_succeeded BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  attempt_row public.ticket_sync_pin_attempts%ROWTYPE;
  next_attempt_count INTEGER;
  next_window_started_at TIMESTAMPTZ;
BEGIN
  IF p_user_code !~ '^(001|00[2-9]|0[1-9][0-9])$' OR p_succeeded IS NULL THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.ticket_sync_pin_attempts (user_code)
  VALUES (p_user_code)
  ON CONFLICT (user_code) DO NOTHING;

  SELECT *
  INTO attempt_row
  FROM public.ticket_sync_pin_attempts
  WHERE user_code = p_user_code
  FOR UPDATE;

  IF attempt_row.locked_until IS NOT NULL AND attempt_row.locked_until > pg_catalog.now() THEN
    RETURN FALSE;
  END IF;

  IF p_succeeded THEN
    UPDATE public.ticket_sync_pin_attempts
    SET failed_attempts = 0,
        window_started_at = pg_catalog.now(),
        locked_until = NULL
    WHERE user_code = p_user_code;
    RETURN TRUE;
  END IF;

  IF attempt_row.window_started_at <= pg_catalog.now() - INTERVAL '15 minutes' THEN
    next_attempt_count := 1;
    next_window_started_at := pg_catalog.now();
  ELSE
    next_attempt_count := attempt_row.failed_attempts + 1;
    next_window_started_at := attempt_row.window_started_at;
  END IF;

  UPDATE public.ticket_sync_pin_attempts
  SET failed_attempts = next_attempt_count,
      window_started_at = next_window_started_at,
      locked_until = CASE
        WHEN next_attempt_count >= 5 THEN pg_catalog.now() + INTERVAL '15 minutes'
        ELSE NULL
      END
  WHERE user_code = p_user_code;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ticket_sync_pin_attempt(TEXT, BOOLEAN)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ticket_sync_pin_attempt(TEXT, BOOLEAN)
  TO service_role;

NOTIFY pgrst, 'reload schema';
