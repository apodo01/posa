-- ==============================================================================
-- 009_lock_down_cross_user_access.sql
-- Prevent direct client cross-user data access, PIN hash exposure, and
-- spoofable session RPC calls. All user/ticket/admin writes go through the
-- `sync-tickets` Edge Function using `service_role`.
-- ==============================================================================

-- 1. Drop permissive direct-client policies on users & tickets
DROP POLICY IF EXISTS "Direct client access for users" ON public.users;
DROP POLICY IF EXISTS "Active users are readable" ON public.users;
DROP POLICY IF EXISTS "Admin can manage users" ON public.users;
DROP POLICY IF EXISTS "Direct client access for tickets" ON public.tickets;

-- 2. Lock down public.users and public.tickets to service_role only
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.users TO service_role;

REVOKE ALL ON TABLE public.tickets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.tickets TO service_role;

-- 3. Remove spoofable session-context RPC access from client roles
REVOKE ALL ON FUNCTION public.set_current_user_code(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_current_user_code() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_current_user_code(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_current_user_code() TO service_role;

-- 4. Keep agenda_settings and agenda_numbers readable by clients, writable only by service_role
ALTER TABLE public.agenda_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin can modify agenda settings" ON public.agenda_settings;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.agenda_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.agenda_settings TO anon, authenticated;
GRANT ALL ON TABLE public.agenda_settings TO service_role;

ALTER TABLE public.agenda_numbers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Agenda numbers are writable" ON public.agenda_numbers;
DROP POLICY IF EXISTS "Agenda numbers are updatable" ON public.agenda_numbers;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.agenda_numbers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.agenda_numbers TO anon, authenticated;
GRANT ALL ON TABLE public.agenda_numbers TO service_role;

NOTIFY pgrst, 'reload schema';
