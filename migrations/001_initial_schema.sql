-- ==============================================================================
-- 001_initial_schema.sql
-- Canonical database schema for S (Emeter POS Lottery System)
-- ==============================================================================

-- 1. Helper function for updated_at timestamps
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = timezone('utc'::text, now());
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 2. Session Context Functions for User Code
CREATE OR REPLACE FUNCTION get_current_user_code()
RETURNS TEXT AS $$
BEGIN
    RETURN NULLIF(current_setting('app.current_user_code', TRUE), '')::TEXT;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION set_current_user_code(user_code_param TEXT)
RETURNS VOID AS $$
BEGIN
    PERFORM set_config('app.current_user_code', user_code_param, FALSE);
END;
$$ LANGUAGE plpgsql;

-- 3. Users Table (Salt/Hash Authentication)
CREATE TABLE IF NOT EXISTS public.users (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    code VARCHAR(3) UNIQUE NOT NULL CHECK (code ~ '^\d{3}$'),
    pin_salt VARCHAR(255) NOT NULL,
    pin_hash VARCHAR(255) NOT NULL,
    user_name VARCHAR(255),
    phone VARCHAR(50),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    sync_version INTEGER DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_users_code ON public.users(code);
CREATE INDEX IF NOT EXISTS idx_users_active ON public.users(is_active);
CREATE INDEX IF NOT EXISTS idx_users_updated_at ON public.users(updated_at);

-- Trigger to update updated_at on users
DROP TRIGGER IF EXISTS update_users_updated_at ON public.users;
CREATE TRIGGER update_users_updated_at
    BEFORE UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- 4. Tickets Table
CREATE TABLE IF NOT EXISTS public.tickets (
    ticket_id TEXT PRIMARY KEY,
    user_code TEXT,
    date DATE NOT NULL,
    time TEXT,
    user_name TEXT,
    code TEXT,
    phone TEXT,
    numbers TEXT[],
    prices TEXT[],
    total NUMERIC(10, 2) NOT NULL DEFAULT 0,
    timestamp BIGINT NOT NULL,
    qr_data TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tickets_ticket_id ON public.tickets(ticket_id);
CREATE INDEX IF NOT EXISTS idx_tickets_user_code ON public.tickets(user_code);
CREATE INDEX IF NOT EXISTS idx_tickets_date ON public.tickets(date);
CREATE INDEX IF NOT EXISTS idx_tickets_timestamp ON public.tickets(timestamp DESC);

-- Trigger to update updated_at on tickets
DROP TRIGGER IF EXISTS update_tickets_updated_at ON public.tickets;
CREATE TRIGGER update_tickets_updated_at
    BEFORE UPDATE ON public.tickets
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- 5. Agenda Settings Table
CREATE TABLE IF NOT EXISTS public.agenda_settings (
    id TEXT PRIMARY KEY DEFAULT 'default',
    settings JSONB NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 6. Row Level Security (RLS)
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agenda_settings ENABLE ROW LEVEL SECURITY;

-- Users RLS policies
DROP POLICY IF EXISTS "Active users are readable" ON public.users;
CREATE POLICY "Active users are readable" ON public.users
    FOR SELECT USING (is_active = true);

DROP POLICY IF EXISTS "Admin can manage users" ON public.users;
CREATE POLICY "Admin can manage users" ON public.users
    FOR ALL USING (get_current_user_code() = '001');

-- Tickets RLS policies
DROP POLICY IF EXISTS "Users can view own tickets or admin can view all" ON public.tickets;
CREATE POLICY "Users can view own tickets or admin can view all" ON public.tickets
    FOR SELECT USING (
        get_current_user_code() = '001' OR
        user_code = get_current_user_code() OR
        code = get_current_user_code()
    );

DROP POLICY IF EXISTS "Users can insert own tickets" ON public.tickets;
CREATE POLICY "Users can insert own tickets" ON public.tickets
    FOR INSERT WITH CHECK (
        get_current_user_code() = '001' OR
        user_code = get_current_user_code() OR
        code = get_current_user_code()
    );

DROP POLICY IF EXISTS "Users can update own tickets or admin can update all" ON public.tickets;
CREATE POLICY "Users can update own tickets or admin can update all" ON public.tickets
    FOR UPDATE USING (
        get_current_user_code() = '001' OR
        user_code = get_current_user_code() OR
        code = get_current_user_code()
    );

DROP POLICY IF EXISTS "Admin can delete tickets" ON public.tickets;
CREATE POLICY "Admin can delete tickets" ON public.tickets
    FOR DELETE USING (
        get_current_user_code() = '001' OR
        user_code = get_current_user_code()
    );

-- Agenda Settings RLS
DROP POLICY IF EXISTS "Anyone can read agenda settings" ON public.agenda_settings;
CREATE POLICY "Anyone can read agenda settings" ON public.agenda_settings
    FOR SELECT USING (true);

DROP POLICY IF EXISTS "Admin can modify agenda settings" ON public.agenda_settings;
CREATE POLICY "Admin can modify agenda settings" ON public.agenda_settings
    FOR ALL USING (get_current_user_code() = '001');

-- 7. Grant Permissions
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.users TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tickets TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agenda_settings TO anon, authenticated;
GRANT EXECUTE ON FUNCTION get_current_user_code() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION set_current_user_code(TEXT) TO anon, authenticated;
