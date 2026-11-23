#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const supabaseTsconfig = path.join(rootDir, 'supabase', 'tsconfig.json');
const requiredFiles = [
  'supabase/functions/clinic-public/index.ts',
  'supabase/functions/clinic-public/handler.ts',
  'supabase/functions/clinic-api/index.ts',
  'supabase/functions/clinic-api/handler.ts',
  'supabase/functions/_shared/authContext.ts',
  'supabase/functions/_shared/supabaseAdmin.ts',
  'supabase/functions/_shared/sanitize.ts',
  'supabase/functions/_shared/rateLimit.ts',
  'supabase/functions/_shared/licenseWorker.ts',
  'supabase/functions/_shared/legacyScrypt.ts',
  'supabase/functions/_shared/cors.ts',
  'supabase/functions/_shared/supabaseEnv.ts',
];

for (const rel of requiredFiles) {
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) {
    console.error(`Missing required Edge Function file: ${rel}`);
    process.exit(1);
  }
}

console.log('===================================================================');
console.log('   MEDIFLOW DZ — SUPABASE EDGE FUNCTIONS TYPE-CHECK                ');
console.log('===================================================================');

const tscBin = path.join(
  rootDir,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'tsc.cmd' : 'tsc'
);

if (!fs.existsSync(tscBin)) {
  console.error('TypeScript compiler binary not found in node_modules/.bin/tsc. Run npm install first.');
  process.exit(1);
}

console.log(`   -> Checking clinic-public, clinic-api & _shared modules via ${path.relative(rootDir, supabaseTsconfig)}`);
execFileSync(tscBin, ['--noEmit', '-p', supabaseTsconfig], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

// Verify session registration and revocation wiring across handlers & authContext
const authCtx = fs.readFileSync(path.join(rootDir, 'supabase/functions/_shared/authContext.ts'), 'utf8');
const publicHandler = fs.readFileSync(path.join(rootDir, 'supabase/functions/clinic-public/handler.ts'), 'utf8');
const apiHandler = fs.readFileSync(path.join(rootDir, 'supabase/functions/clinic-api/handler.ts'), 'utf8');

const authCtxCodeOnly = authCtx.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
if (!authCtxCodeOnly.includes('clinic_member_sessions') || /user_metadata/.test(authCtxCodeOnly)) {
  console.error('Security check failed: authContext.ts must validate clinic_member_sessions and never reference user_metadata.');
  process.exit(1);
}
if (!publicHandler.includes('register_clinic_member_session_tx')) {
  console.error('Integration check failed: clinic-public/handler.ts must invoke register_clinic_member_session_tx.');
  process.exit(1);
}
if (!apiHandler.includes('revoke_clinic_member_session_tx') || !apiHandler.includes('revoke_clinic_device_sessions_tx')) {
  console.error('Integration check failed: clinic-api/handler.ts must invoke session revocation TX RPCs.');
  process.exit(1);
}

// Optionally run native `deno check` if Deno CLI is installed
const denoCheckProbe = spawnSync('deno', ['--version'], { cwd: rootDir, encoding: 'utf8' });
if (denoCheckProbe.status === 0) {
  console.log('   -> Deno CLI detected; running deno check on Edge Function entrypoints...');
  for (const entrypoint of [
    'supabase/functions/clinic-public/index.ts',
    'supabase/functions/clinic-api/index.ts',
    'supabase/functions/_shared/authContext.ts',
  ]) {
    execFileSync('deno', ['check', path.join(rootDir, entrypoint)], {
      cwd: rootDir,
      stdio: 'inherit',
    });
  }
} else {
  console.log('   -> Deno CLI not installed in this environment; verified with strict TypeScript Edge Function config.');
}

console.log('   ✔ PASS: Edge Functions (clinic-public, clinic-api, _shared/authContext, session registration/revocation) type-checked cleanly.');
console.log('===================================================================');
