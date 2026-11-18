export type EnvLookup = (name: string) => string | undefined;

export function defaultEnvLookup(name: string): string | undefined {
  const denoEnv = (globalThis as { Deno?: { env?: { get?: (k: string) => string | undefined } } }).Deno?.env;
  if (denoEnv && typeof denoEnv.get === 'function') {
    const val = denoEnv.get(name);
    if (val !== undefined) return val;
  }
  const nodeProc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  if (nodeProc && nodeProc.env) {
    return nodeProc.env[name];
  }
  return undefined;
}

function parseKeyDictionaryValue(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const preferred =
          (typeof parsed.default === 'string' && parsed.default.trim()) ||
          (typeof parsed.current === 'string' && parsed.current.trim()) ||
          (typeof parsed.primary === 'string' && parsed.primary.trim());
        if (preferred) return preferred;
        for (const val of Object.values(parsed)) {
          if (typeof val === 'string' && val.trim()) {
            return val.trim();
          }
        }
      }
    } catch {
      return '';
    }
  }
  return trimmed;
}

function pickFirstConfiguredKey(
  getEnv: EnvLookup,
  directVarNames: string[],
  dictVarNames: string[] = []
): string {
  for (const name of directVarNames) {
    const val = (getEnv(name) || '').trim();
    if (val) return val;
  }
  for (const dictName of dictVarNames) {
    const val = parseKeyDictionaryValue(getEnv(dictName));
    if (val) return val;
  }
  return '';
}

export function isLikelySecretSupabaseKey(key: string): boolean {
  const clean = String(key || '').trim();
  if (!clean) return false;
  if (clean.startsWith('sb_secret_')) return true;

  const parts = clean.split('.');
  if (parts.length === 3) {
    try {
      const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const decoded = atob(padded);
      const payload = JSON.parse(decoded) as { role?: string };
      if (String(payload?.role || '').toLowerCase() === 'service_role') {
        return true;
      }
    } catch {
      // Non-JWT or malformed payload
    }
  }
  return false;
}

export function getSupabaseAdminEnv(getEnv: EnvLookup = defaultEnvLookup): {
  url: string;
  serviceRoleKey: string;
} {
  const url = (getEnv('SUPABASE_URL') || '').trim();
  const serviceRoleKey = pickFirstConfiguredKey(
    getEnv,
    ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY'],
    ['SUPABASE_SECRET_KEYS']
  );

  if (!url || !serviceRoleKey) {
    throw new Error(
      'Configuration serveur Supabase manquante (SUPABASE_URL / SUPABASE_SECRET_KEY ou SUPABASE_SERVICE_ROLE_KEY).'
    );
  }

  return { url, serviceRoleKey };
}

export function getSupabasePublicEnv(getEnv: EnvLookup = defaultEnvLookup): {
  url: string;
  publicKey: string;
} {
  const url = (getEnv('SUPABASE_URL') || '').trim();
  const publicKey = pickFirstConfiguredKey(
    getEnv,
    ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY'],
    ['SUPABASE_PUBLISHABLE_KEYS']
  );

  if (!url || !publicKey) {
    throw new Error(
      'Configuration clé publique Supabase manquante (SUPABASE_PUBLISHABLE_KEY / SUPABASE_ANON_KEY requis pour createPublicAuthClient ; aucun repli vers la clé secrète autorisé).'
    );
  }

  if (isLikelySecretSupabaseKey(publicKey)) {
    throw new Error(
      'Configuration invalide : une clé secrète / service_role ne doit jamais être utilisée comme clé publique dans createPublicAuthClient.'
    );
  }

  return { url, publicKey };
}

export function getSupabaseEnv(getEnv: EnvLookup = defaultEnvLookup): {
  url: string;
  serviceRoleKey: string;
  anonKey: string;
} {
  const { url, serviceRoleKey } = getSupabaseAdminEnv(getEnv);
  const { publicKey } = getSupabasePublicEnv(getEnv);
  return { url, serviceRoleKey, anonKey: publicKey };
}
