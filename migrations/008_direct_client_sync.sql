-- Direct client sync uses the publishable key and app-level PIN checks.
-- These policies intentionally do not enforce user ownership in the database.

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Active users are readable" ON public.users;
DROP POLICY IF EXISTS "Admin can manage users" ON public.users;
DROP POLICY IF EXISTS "Admin full access on users" ON public.users;
DROP POLICY IF EXISTS "User reads own row" ON public.users;
DROP POLICY IF EXISTS "Allow user reads" ON public.users;
DROP POLICY IF EXISTS "Allow user writes" ON public.users;
DROP POLICY IF EXISTS "Direct client access for users" ON public.users;

CREATE POLICY "Direct client access for users"
  ON public.users FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Users can view own tickets or admin can view all" ON public.tickets;
DROP POLICY IF EXISTS "Users can insert own tickets" ON public.tickets;
DROP POLICY IF EXISTS "Users can update own tickets or admin can update all" ON public.tickets;
DROP POLICY IF EXISTS "Admin can delete tickets" ON public.tickets;
DROP POLICY IF EXISTS "Admin full access on tickets" ON public.tickets;
DROP POLICY IF EXISTS "User manages own tickets" ON public.tickets;
DROP POLICY IF EXISTS "Allow ticket inserts" ON public.tickets;
DROP POLICY IF EXISTS "Allow ticket updates" ON public.tickets;
DROP POLICY IF EXISTS "Allow ticket deletes" ON public.tickets;
DROP POLICY IF EXISTS "Allow ticket reads" ON public.tickets;
DROP POLICY IF EXISTS "Direct client access for tickets" ON public.tickets;

CREATE POLICY "Direct client access for tickets"
  ON public.tickets FOR ALL
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.users TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tickets TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
