import { createClient } from '@supabase/supabase-js';

/**
 * Frontend Supabase client (PUBLIC ANON KEY ONLY).
 * NEVER expose SUPABASE_SERVICE_ROLE_KEY in frontend code.
 */
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isSupabaseClientConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = isSupabaseClientConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!)
  : null;
