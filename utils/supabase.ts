import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Database types
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      tickets: {
        Relationships: [];
        Row: {
          ticket_id: string;
          user_code: string | null;
          date: string;
          time: string | null;
          user_name: string | null;
          code: string | null;
          phone: string | null;
          numbers: string[] | null;
          prices: string[] | null;
          total: number;
          timestamp: number;
          qr_data: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<
          Database['public']['Tables']['tickets']['Row'],
          'created_at' | 'updated_at'
        >;
        Update: Partial<Database['public']['Tables']['tickets']['Row']> & {
          updated_at?: string;
        };
      };
      users: {
        Relationships: [];
        Row: {
          id: string;
          code: string;
          pin_salt: string;
          pin_hash: string;
          user_name: string | null;
          phone: string | null;
          is_active: boolean;
          created_at: string;
          updated_at: string;
          sync_version: number;
        };
        Insert: Omit<
          Database['public']['Tables']['users']['Row'],
          'id' | 'created_at' | 'updated_at'
        >;
        Update: Partial<Database['public']['Tables']['users']['Row']> & {
          updated_at?: string;
        };
      };
      agenda_settings: {
        Relationships: [];
        Row: {
          id: string;
          settings: Json;
          updated_at: string;
        };
        Insert: Database['public']['Tables']['agenda_settings']['Row'];
        Update: Partial<Database['public']['Tables']['agenda_settings']['Row']>;
      };
      agenda_numbers: {
        Relationships: [];
        Row: {
          id: string;
          date: string;
          number: string;
        };
        Insert: {
          id?: string;
          date: string;
          number: string;
        };
        Update: {
          id?: string;
          date?: string;
          number?: string;
        };
      };
    };
    Views: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
    Functions: {
      set_current_user_code: {
        Args: {
          user_code_param: string;
        };
        Returns: void;
      };
      get_current_user_code: {
        Args: Record<string, never>;
        Returns: string | null;
      };
    };
  };
};

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabasePublishableKey =
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl) {
  throw new Error('Missing required environment variable: EXPO_PUBLIC_SUPABASE_URL');
}

if (!supabasePublishableKey) {
  throw new Error(
    'Missing required environment variable: EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  );
}

if (!supabasePublishableKey.startsWith('sb_publishable_')) {
  throw new Error(
    'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY must contain a Supabase publishable key. Never use a secret key in the mobile app.',
  );
}

let clientInstance: SupabaseClient<Database> | null = null;

export const getSupabaseClient = (): SupabaseClient<Database> => {
  if (!clientInstance) {
    clientInstance = createClient<Database>(supabaseUrl, supabasePublishableKey, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  }
  return clientInstance;
};

export const supabase = getSupabaseClient();

/**
 * Set the user context in the session for PostgreSQL RLS policies
 */
export async function setCurrentUserCode(userCode: string): Promise<void> {
  const { error } = await supabase.rpc('set_current_user_code', {
    user_code_param: userCode,
  } as any);

  if (error) {
    console.error('[Supabase] Error setting user code for RLS:', error);
    throw error;
  }
}

export async function getCurrentSession() {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error) throw error;
  return session;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}
