import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { env } from '../config/env';

let adminClient: SupabaseClient | null = null;
let anonClient: SupabaseClient | null = null;

/**
 * Server-only Supabase admin client using the service role key.
 * NEVER sent to the browser. Used for authoritative quota checks,
 * cross-table transactions, storage cleanup, and expiring share validation.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (!adminClient) {
    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error(
        'Supabase admin client is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
      );
    }
    adminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return adminClient;
}

/**
 * Public Supabase client (anon key) used strictly for password sign-in/up
 * verification on behalf of the user.
 */
export function getSupabaseAnon(): SupabaseClient {
  if (!anonClient) {
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      throw new Error(
        'Supabase anon client is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY.'
      );
    }
    anonClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return anonClient;
}

/** Allow injecting mocks in automated tests without changing production code */
export function setSupabaseClientsForTesting(
  mockAdmin: SupabaseClient | null,
  mockAnon?: SupabaseClient | null
): void {
  adminClient = mockAdmin;
  if (mockAnon !== undefined) {
    anonClient = mockAnon;
  }
}
