import { createAdminClient, createPublicAuthClient } from '../_shared/supabaseAdmin.ts';
import { createClinicPublicHandler } from './handler.ts';

const handler = createClinicPublicHandler({
  createAdminClient,
  createPublicAuthClient,
});

Deno.serve(handler);
