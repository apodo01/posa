-- Add the ticket owner column to installations created before the canonical
-- tickets schema was applied. Legacy rows store the owner in `code`.
ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS user_code TEXT;

UPDATE public.tickets AS ticket
SET user_code = ticket.code
FROM public.users AS app_user
WHERE ticket.user_code IS NULL
  AND ticket.code = app_user.code;

CREATE INDEX IF NOT EXISTS idx_tickets_user_code
  ON public.tickets(user_code);

NOTIFY pgrst, 'reload schema';
