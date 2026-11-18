import { createAdminClient, createPublicAuthClient } from '../_shared/supabaseAdmin.ts';
import { createClinicApiHandler } from './handler.ts';

const handler = createClinicApiHandler({
  createAdminClient,
  createPublicAuthClient,
});

Deno.serve(handler);
