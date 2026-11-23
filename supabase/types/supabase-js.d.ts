export interface SupabaseQueryError {
  message: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
  status?: number;
}

export interface SupabaseQueryResult<T = any> {
  data: T;
  error: SupabaseQueryError | null;
  count?: number | null;
}

export interface SupabaseQueryBuilder<T = any> extends PromiseLike<SupabaseQueryResult<T>> {
  select(columns?: string, options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }): SupabaseQueryBuilder<T>;
  insert(values: Record<string, any> | Array<Record<string, any>>, options?: Record<string, any>): SupabaseQueryBuilder<T>;
  update(values: Record<string, any>, options?: Record<string, any>): SupabaseQueryBuilder<T>;
  upsert(values: Record<string, any> | Array<Record<string, any>>, options?: Record<string, any>): SupabaseQueryBuilder<T>;
  delete(options?: Record<string, any>): SupabaseQueryBuilder<T>;
  eq(column: string, value: any): SupabaseQueryBuilder<T>;
  neq(column: string, value: any): SupabaseQueryBuilder<T>;
  gt(column: string, value: any): SupabaseQueryBuilder<T>;
  gte(column: string, value: any): SupabaseQueryBuilder<T>;
  lt(column: string, value: any): SupabaseQueryBuilder<T>;
  lte(column: string, value: any): SupabaseQueryBuilder<T>;
  like(column: string, pattern: string): SupabaseQueryBuilder<T>;
  ilike(column: string, pattern: string): SupabaseQueryBuilder<T>;
  is(column: string, value: any): SupabaseQueryBuilder<T>;
  in(column: string, values: any[]): SupabaseQueryBuilder<T>;
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): SupabaseQueryBuilder<T>;
  limit(count: number): SupabaseQueryBuilder<T>;
  single(): Promise<SupabaseQueryResult<T>>;
  maybeSingle(): Promise<SupabaseQueryResult<T | null>>;
}

export interface SupabaseAuthUser {
  id: string;
  email?: string;
  user_metadata?: Record<string, any>;
  app_metadata?: Record<string, any>;
  banned_until?: string | null;
  [key: string]: any;
}

export interface SupabaseAuthSession {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  user: SupabaseAuthUser;
}

export interface SupabaseStorageBucket {
  createSignedUploadUrl(path: string, options?: { upsert?: boolean }): Promise<{
    data: { signedUrl: string; token: string; path: string } | null;
    error: SupabaseQueryError | null;
  }>;
  createSignedUrl(path: string, expiresIn: number): Promise<{
    data: { signedUrl: string } | null;
    error: SupabaseQueryError | null;
  }>;
  remove(paths: string[]): Promise<{
    data: any[] | null;
    error: SupabaseQueryError | null;
  }>;
}

export interface SupabaseClient {
  from<T = any>(table: string): SupabaseQueryBuilder<T>;
  rpc<T = any>(fn: string, params?: Record<string, any>): Promise<SupabaseQueryResult<T>>;
  storage: {
    from(bucket: string): SupabaseStorageBucket;
  };
  auth: {
    getUser(jwt?: string): Promise<{ data: { user: SupabaseAuthUser | null }; error: SupabaseQueryError | null }>;
    signInWithPassword(credentials: { email: string; password: string }): Promise<{
      data: { user: SupabaseAuthUser | null; session: SupabaseAuthSession | null };
      error: SupabaseQueryError | null;
    }>;
    admin: {
      createUser(attributes: Record<string, any>): Promise<{ data: { user: SupabaseAuthUser | null }; error: SupabaseQueryError | null }>;
      deleteUser(id: string, shouldSoftDelete?: boolean): Promise<{ data: { user: SupabaseAuthUser | null }; error: SupabaseQueryError | null }>;
      getUserById(uid: string): Promise<{ data: { user: SupabaseAuthUser | null }; error: SupabaseQueryError | null }>;
      updateUserById(uid: string, attributes: Record<string, any>): Promise<{ data: { user: SupabaseAuthUser | null }; error: SupabaseQueryError | null }>;
      signOut(jwt: string, scope?: 'global' | 'local' | 'others'): Promise<{ data: null; error: SupabaseQueryError | null }>;
    };
  };
}

export function createClient(
  supabaseUrl: string,
  supabaseKey: string,
  options?: Record<string, any>,
): SupabaseClient;
