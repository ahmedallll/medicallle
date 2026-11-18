import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

const WINDOW_MS = 10 * 60 * 1000;
const LOCK_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 8;

export async function checkRateLimit(
  supabaseAdmin: SupabaseClient,
  bucketKey: string
): Promise<{ allowed: boolean; retryAfterSeconds?: number }> {
  try {
    const { data } = await supabaseAdmin
      .from('clinic_auth_rate_limits')
      .select('*')
      .eq('bucket_key', bucketKey)
      .maybeSingle();

    if (!data) return { allowed: true };

    if (data.locked_until) {
      const lockMs = Date.parse(data.locked_until);
      if (!Number.isNaN(lockMs) && lockMs > Date.now()) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((lockMs - Date.now()) / 1000)),
        };
      }
    }
    return { allowed: true };
  } catch {
    return { allowed: true };
  }
}

export async function recordAuthFailure(
  supabaseAdmin: SupabaseClient,
  bucketKey: string
): Promise<void> {
  try {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const { data } = await supabaseAdmin
      .from('clinic_auth_rate_limits')
      .select('*')
      .eq('bucket_key', bucketKey)
      .maybeSingle();

    let attempts = 1;
    let windowStartedAt = nowIso;
    if (data && data.window_started_at) {
      const winStart = Date.parse(data.window_started_at);
      if (!Number.isNaN(winStart) && now - winStart <= WINDOW_MS) {
        attempts = (data.attempts || 0) + 1;
        windowStartedAt = data.window_started_at;
      }
    }

    const lockedUntil = attempts >= MAX_ATTEMPTS ? new Date(now + LOCK_MS).toISOString() : null;
    await supabaseAdmin.from('clinic_auth_rate_limits').upsert({
      bucket_key: bucketKey,
      attempts,
      window_started_at: windowStartedAt,
      locked_until: lockedUntil,
    });
  } catch {
    // Non-fatal
  }
}

export async function clearRateLimit(
  supabaseAdmin: SupabaseClient,
  bucketKey: string
): Promise<void> {
  try {
    await supabaseAdmin.from('clinic_auth_rate_limits').delete().eq('bucket_key', bucketKey);
  } catch {
    // Non-fatal
  }
}
