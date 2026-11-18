import { createClient, SupabaseClient } from 'npm:@supabase/supabase-js@2';
import {
  getSupabaseAdminEnv,
  getSupabaseEnv,
  getSupabasePublicEnv,
} from './supabaseEnv.ts';
import { generateInternalAuthEmail } from './sanitize.ts';

export { getSupabaseAdminEnv, getSupabaseEnv, getSupabasePublicEnv, generateInternalAuthEmail };

export function createAdminClient(): SupabaseClient {
  const { url, serviceRoleKey } = getSupabaseAdminEnv();
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export function createPublicAuthClient(): SupabaseClient {
  const { url, publicKey } = getSupabasePublicEnv();
  return createClient(url, publicKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
