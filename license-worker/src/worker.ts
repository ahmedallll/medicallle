/**
 * MediFlow DZ — Cloudflare Licensing Worker & D1 Database Backend
 *
 * Manages commercial licenses for two independent product editions:
 *  - SINGLE_USER -> MediFlow DZ SOLO
 *  - MULTI_USER  -> MediFlow DZ CLINIC
 *
 * Commercial properties (edition, licenseType, maxDevices) are strictly independent:
 *  - Trial or Lifetime can be issued for either SINGLE_USER or MULTI_USER.
 *  - maxDevices is independently configurable on both editions.
 *
 * Security:
 *  - Admin routes (/admin/licenses*) require LICENSE_ADMIN_SECRET header auth.
 *  - LICENSE_ADMIN_SECRET must ONLY live in Cloudflare Worker secrets (`wrangler secret put LICENSE_ADMIN_SECRET`).
 *  - Never embed LICENSE_ADMIN_SECRET in the desktop app or public frontend.
 */

export type ProductEdition = 'SINGLE_USER' | 'MULTI_USER';
export type LicenseType = 'trial' | 'lifetime';
export type LicenseStatus = 'active' | 'revoked' | 'suspended' | 'expired';

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

export interface LicenseWorkerEnv {
  DB: D1DatabaseLike;
  LICENSE_ADMIN_SECRET?: string;
}

export const EDITION_NAMES: Record<ProductEdition, string> = {
  SINGLE_USER: 'MediFlow DZ SOLO',
  MULTI_USER: 'MediFlow DZ CLINIC',
};

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Secret',
};

function jsonResponse(
  payload: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
  });
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    },
  });
}

export function normalizeProductEdition(raw: unknown): ProductEdition {
  if (typeof raw === 'string') {
    const clean = raw.trim().toUpperCase();
    if (clean === 'SINGLE_USER') return 'SINGLE_USER';
    if (clean === 'MULTI_USER') return 'MULTI_USER';
  }
  // Legacy licenses created before edition support default cleanly to MULTI_USER
  return 'MULTI_USER';
}

export function parseStrictProductEdition(raw: unknown): ProductEdition | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().toUpperCase();
  if (clean === 'SINGLE_USER' || clean === 'MULTI_USER') {
    return clean;
  }
  return null;
}

export function parseExpiryTimestamp(expiresAt: string | null | undefined): number | null {
  if (!expiresAt) return null;
  let s = String(expiresAt).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}[\sT]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  } else if (s.includes(' ') && !s.endsWith('Z') && !/[+\-]\d{2}:?\d{2}$/.test(s)) {
    s = s.replace(' ', 'T') + 'Z';
  }
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : ms;
}

function constantTimeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const bytesA = enc.encode(a);
  const bytesB = enc.encode(b);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i++) {
    const ba = i < bytesA.length ? bytesA[i] : 0;
    const bb = i < bytesB.length ? bytesB[i] : 0;
    diff |= ba ^ bb;
  }
  return diff === 0;
}

function verifyAdminAuthorization(request: Request, env: LicenseWorkerEnv): { ok: boolean; status?: number; error?: string } {
  const expectedSecret = typeof env.LICENSE_ADMIN_SECRET === 'string' ? env.LICENSE_ADMIN_SECRET.trim() : '';
  if (!expectedSecret) {
    return {
      ok: false,
      status: 503,
      error: 'LICENSE_ADMIN_SECRET is not configured on the Worker.',
    };
  }

  const authHeader = request.headers.get('Authorization') || '';
  const bearerToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const xSecret = (request.headers.get('X-Admin-Secret') || '').trim();
  const candidate = bearerToken || xSecret;

  if (!candidate || !constantTimeEqual(candidate, expectedSecret)) {
    return {
      ok: false,
      status: 401,
      error: 'Unauthorized: valid admin secret required.',
    };
  }

  return { ok: true };
}

function generateFormattedLicenseKey(edition: ProductEdition): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const group = (offset: number) =>
    Array.from(bytes.slice(offset, offset + 4))
      .map((b) => alphabet[b % alphabet.length])
      .join('');
  const prefix = edition === 'SINGLE_USER' ? 'SOLO' : 'CLNC';
  return `MFDZ-${prefix}-${group(0)}-${group(4)}-${group(8)}`;
}

interface LicenseRow {
  license_key: string;
  license_type: LicenseType;
  edition?: string | null;
  status: LicenseStatus;
  max_devices: number;
  duration_hours?: number | null;
  activated_at?: string | null;
  expires_at?: string | null;
  customer_name?: string | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
}

function formatLicenseSummary(row: LicenseRow, activeDevices: number) {
  const edition = normalizeProductEdition(row.edition);
  return {
    licenseKey: row.license_key,
    edition,
    editionName: EDITION_NAMES[edition],
    licenseType: row.license_type,
    status: row.status,
    maxDevices: Number(row.max_devices) || 1,
    activeDevices,
    durationHours: row.duration_hours ?? null,
    activatedAt: row.activated_at ?? null,
    expiresAt: row.expires_at ?? null,
    customerName: row.customer_name ?? null,
    notes: row.notes ?? null,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

function renderAdminConsoleHtml(): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MediFlow DZ — Administration des Licences</title>
  <style>
    :root { color-scheme: dark; --bg: #0b1120; --card: #111827; --border: #1e293b; --text: #f8fafc; --muted: #94a3b8; --blue: #2563eb; --emerald: #10b981; --amber: #f59e0b; --rose: #ef4444; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { margin: 0; background: var(--bg); color: var(--text); padding: 24px; line-height: 1.5; }
    .container { max-width: 1080px; margin: 0 auto; display: grid; gap: 20px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 20px; }
    h1 { margin: 0 0 6px; font-size: 20px; font-weight: 800; }
    h2 { margin: 0 0 14px; font-size: 15px; font-weight: 700; color: #e2e8f0; }
    .muted { color: var(--muted); font-size: 13px; margin: 0; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; }
    label { display: block; font-size: 12px; font-weight: 600; color: #cbd5e1; margin-bottom: 6px; }
    input, select, button { width: 100%; border-radius: 10px; border: 1px solid #334155; background: #0f172a; color: var(--text); padding: 10px 12px; font-size: 13px; }
    button { cursor: pointer; font-weight: 700; border: none; background: var(--blue); color: white; transition: opacity 0.15s; }
    button:hover { opacity: 0.92; }
    button.secondary { background: #1e293b; border: 1px solid #334155; }
    button.warn { background: #92400e; }
    button.danger { background: #991b1b; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { padding: 10px 8px; border-bottom: 1px solid var(--border); text-align: left; }
    th { color: var(--muted); font-weight: 700; text-transform: uppercase; font-size: 11px; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 6px; font-weight: 700; font-size: 11px; }
    .solo { background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.35); }
    .clinic { background: rgba(37, 99, 235, 0.18); color: #60a5fa; border: 1px solid rgba(37, 99, 235, 0.4); }
    .active { background: rgba(16, 185, 129, 0.15); color: #34d399; }
    .revoked { background: rgba(239, 68, 68, 0.15); color: #f87171; }
    .banner { padding: 12px 14px; border-radius: 10px; font-size: 13px; display: none; }
    .banner.ok { display: block; background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(16, 185, 129, 0.4); color: #6ee7b7; }
    .banner.err { display: block; background: rgba(239, 68, 68, 0.14); border: 1px solid rgba(239, 68, 68, 0.4); color: #fca5a5; }
    .actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .actions button { width: auto; padding: 5px 10px; font-size: 11px; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  </style>
</head>
<body>
  <div class="container">
    <div class="card">
      <h1>MediFlow DZ — Console Administrateur des Licences</h1>
      <p class="muted">Émission sécurisée et gestion d'édition (MediFlow DZ SOLO vs MediFlow DZ CLINIC). Secret conservé uniquement en mémoire de session.</p>
      <div style="margin-top:14px; display:flex; gap:10px; align-items:end; flex-wrap:wrap;">
        <div style="flex:1; min-width:260px;">
          <label for="adminSecret">LICENSE_ADMIN_SECRET</label>
          <input id="adminSecret" type="password" placeholder="Saisissez le secret administrateur du Worker" />
        </div>
        <div style="width:180px;">
          <button type="button" onclick="loadLicenses()">Charger les licences</button>
        </div>
      </div>
    </div>

    <div id="statusBanner" class="banner"></div>

    <div class="card">
      <h2>Générer une nouvelle clé de licence</h2>
      <form id="createForm" onsubmit="createLicense(event)">
        <div class="grid">
          <div>
            <label for="edition">Édition commerciale *</label>
            <select id="edition" required>
              <option value="SINGLE_USER">SINGLE_USER — MediFlow DZ SOLO</option>
              <option value="MULTI_USER" selected>MULTI_USER — MediFlow DZ CLINIC</option>
            </select>
          </div>
          <div>
            <label for="licenseType">Type de licence *</label>
            <select id="licenseType" onchange="toggleDuration()" required>
              <option value="lifetime" selected>À vie (lifetime)</option>
              <option value="trial">Essai (trial)</option>
            </select>
          </div>
          <div>
            <label for="maxDevices">Postes autorisés (maxDevices) *</label>
            <input id="maxDevices" type="number" min="1" max="500" value="1" required />
          </div>
          <div id="durationGroup" style="display:none;">
            <label for="durationHours">Durée d'essai (heures)</label>
            <input id="durationHours" type="number" min="1" max="8760" value="72" />
          </div>
          <div>
            <label for="customKey">Clé personnalisée (optionnel)</label>
            <input id="customKey" type="text" placeholder="Auto-générée si vide" />
          </div>
          <div>
            <label for="customerName">Médecin / Clinique (optionnel)</label>
            <input id="customerName" type="text" placeholder="Dr. / Cabinet..." />
          </div>
        </div>
        <div style="margin-top:14px; max-width:260px;">
          <button type="submit">Créer la licence</button>
        </div>
      </form>
    </div>

    <div class="card">
      <h2>Licences enregistrées</h2>
      <div style="overflow-x:auto;">
        <table>
          <thead>
            <tr>
              <th>Clé</th>
              <th>Édition</th>
              <th>Type</th>
              <th>Appareils</th>
              <th>Statut</th>
              <th>Expiration</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="licensesBody">
            <tr><td colspan="7" class="muted">Saisissez LICENSE_ADMIN_SECRET et cliquez sur « Charger les licences ».</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
    function showBanner(msg, ok) {
      const el = document.getElementById('statusBanner');
      el.className = 'banner ' + (ok ? 'ok' : 'err');
      el.textContent = msg;
    }
    function toggleDuration() {
      const t = document.getElementById('licenseType').value;
      document.getElementById('durationGroup').style.display = t === 'trial' ? 'block' : 'none';
    }
    function getSecret() {
      return document.getElementById('adminSecret').value.trim();
    }
    async function loadLicenses() {
      const secret = getSecret();
      if (!secret) return showBanner('Veuillez saisir LICENSE_ADMIN_SECRET.', false);
      const res = await fetch('/admin/licenses', { headers: { Authorization: 'Bearer ' + secret } });
      const data = await res.json();
      if (!res.ok || !data.success) return showBanner(data.error || 'Erreur chargement licences.', false);
      const tbody = document.getElementById('licensesBody');
      if (!data.licenses || data.licenses.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="muted">Aucune licence enregistrée.</td></tr>';
        return;
      }
      tbody.innerHTML = data.licenses.map((l) => {
        const nextEd = l.edition === 'SINGLE_USER' ? 'MULTI_USER' : 'SINGLE_USER';
        const nextEdLabel = l.edition === 'SINGLE_USER' ? 'Passer CLINIC' : 'Passer SOLO';
        const nextStatus = l.status === 'active' ? 'revoked' : 'active';
        const nextStatusLabel = l.status === 'active' ? 'Révoquer' : 'Réactiver';
        return '<tr>' +
          '<td><code>' + l.licenseKey + '</code>' + (l.customerName ? '<div class="muted">' + l.customerName + '</div>' : '') + '</td>' +
          '<td><span class="pill ' + (l.edition === 'SINGLE_USER' ? 'solo' : 'clinic') + '">' + l.edition + '</span></td>' +
          '<td>' + l.licenseType + '</td>' +
          '<td>' + l.activeDevices + ' / ' + l.maxDevices + '</td>' +
          '<td><span class="pill ' + (l.status === 'active' ? 'active' : 'revoked') + '">' + l.status + '</span></td>' +
          '<td>' + (l.expiresAt || 'À vie') + '</td>' +
          '<td class="actions">' +
            '<button class="secondary" onclick="updateLicense(\\'' + l.licenseKey + '\\', { edition: \\'' + nextEd + '\\' })">' + nextEdLabel + '</button>' +
            '<button class="' + (l.status === 'active' ? 'danger' : 'secondary') + '" onclick="updateLicense(\\'' + l.licenseKey + '\\', { status: \\'' + nextStatus + '\\' })">' + nextStatusLabel + '</button>' +
          '</td>' +
        '</tr>';
      }).join('');
    }
    async function createLicense(e) {
      e.preventDefault();
      const secret = getSecret();
      if (!secret) return showBanner('Veuillez saisir LICENSE_ADMIN_SECRET.', false);
      const payload = {
        edition: document.getElementById('edition').value,
        licenseType: document.getElementById('licenseType').value,
        maxDevices: Number(document.getElementById('maxDevices').value || 1),
        durationHours: document.getElementById('licenseType').value === 'trial' ? Number(document.getElementById('durationHours').value || 72) : undefined,
        licenseKey: document.getElementById('customKey').value.trim() || undefined,
        customerName: document.getElementById('customerName').value.trim() || undefined,
      };
      const res = await fetch('/admin/licenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) return showBanner(data.error || 'Création échouée.', false);
      showBanner('Licence créée : ' + data.license.licenseKey + ' (' + data.license.editionName + ')', true);
      document.getElementById('customKey').value = '';
      loadLicenses();
    }
    async function updateLicense(licenseKey, patch) {
      const secret = getSecret();
      if (!secret) return showBanner('Veuillez saisir LICENSE_ADMIN_SECRET.', false);
      const res = await fetch('/admin/licenses/' + encodeURIComponent(licenseKey), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok || !data.success) return showBanner(data.error || 'Mise à jour échouée.', false);
      showBanner('Licence ' + licenseKey + ' mise à jour (' + data.license.editionName + ' / ' + data.license.status + ')', true);
      loadLicenses();
    }
  </script>
</body>
</html>`;
}

export function createLicenseWorkerHandler() {
  return async function handleLicenseWorkerRequest(
    request: Request,
    env: LicenseWorkerEnv
  ): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/health' && request.method === 'GET') {
      return jsonResponse({ status: 'ok', service: 'mediflow-license-worker', time: new Date().toISOString() });
    }

    // Administrator-only License Generator & Edition Console (hosted strictly on Worker)
    if (pathname === '/admin' && request.method === 'GET') {
      return htmlResponse(renderAdminConsoleHtml());
    }

    // Admin API: Create license (edition is REQUIRED)
    if (pathname === '/admin/licenses' && request.method === 'POST') {
      const authCheck = verifyAdminAuthorization(request, env);
      if (!authCheck.ok) {
        return jsonResponse({ success: false, error: authCheck.error }, authCheck.status || 401);
      }

      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ success: false, error: 'Corps JSON invalide.' }, 400);
      }

      const edition = parseStrictProductEdition(body?.edition);
      if (!edition) {
        return jsonResponse(
          {
            success: false,
            code: 'INVALID_EDITION',
            error: "Le champ 'edition' est obligatoire et doit être 'SINGLE_USER' ou 'MULTI_USER'.",
          },
          400
        );
      }

      const rawType = typeof body?.licenseType === 'string' ? body.licenseType.trim().toLowerCase() : '';
      if (rawType !== 'trial' && rawType !== 'lifetime') {
        return jsonResponse(
          {
            success: false,
            code: 'INVALID_LICENSE_TYPE',
            error: "Le champ 'licenseType' doit être 'trial' ou 'lifetime'.",
          },
          400
        );
      }
      const licenseType: LicenseType = rawType;

      const maxDevices = Number(body?.maxDevices ?? 1);
      if (!Number.isInteger(maxDevices) || maxDevices < 1 || maxDevices > 500) {
        return jsonResponse(
          {
            success: false,
            code: 'INVALID_MAX_DEVICES',
            error: "Le champ 'maxDevices' doit être un entier entre 1 et 500.",
          },
          400
        );
      }

      let durationHours: number | null = null;
      if (licenseType === 'trial') {
        durationHours = Number(body?.durationHours ?? 72);
        if (!Number.isFinite(durationHours) || durationHours <= 0) {
          return jsonResponse(
            {
              success: false,
              code: 'INVALID_DURATION',
              error: 'Une licence trial nécessite une durée en heures positive.',
            },
            400
          );
        }
      }

      const licenseKey =
        typeof body?.licenseKey === 'string' && body.licenseKey.trim()
          ? body.licenseKey.trim().toUpperCase()
          : generateFormattedLicenseKey(edition);

      if (!/^[A-Z0-9-]{6,64}$/.test(licenseKey)) {
        return jsonResponse(
          {
            success: false,
            error: 'Format de clé de licence invalide (6 à 64 caractères alphanumériques et tirets).',
          },
          400
        );
      }

      const existing = await env.DB.prepare('SELECT license_key FROM licenses WHERE license_key = ?')
        .bind(licenseKey)
        .first<{ license_key: string }>();

      if (existing) {
        return jsonResponse(
          { success: false, conflict: true, error: 'Cette clé de licence existe déjà.' },
          409
        );
      }

      const nowIso = new Date().toISOString();
      const explicitExpiresAt =
        typeof body?.expiresAt === 'string' && body.expiresAt.trim()
          ? body.expiresAt.trim()
          : null;
      const customerName =
        typeof body?.customerName === 'string' && body.customerName.trim()
          ? body.customerName.trim()
          : null;
      const notes =
        typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim() : null;

      await env.DB.prepare(
        `INSERT INTO licenses (
          license_key, license_type, edition, status, max_devices, duration_hours,
          activated_at, expires_at, customer_name, notes, created_at, updated_at
        ) VALUES (?, ?, ?, 'active', ?, ?, NULL, ?, ?, ?, ?, ?)`
      )
        .bind(
          licenseKey,
          licenseType,
          edition,
          maxDevices,
          durationHours,
          explicitExpiresAt,
          customerName,
          notes,
          nowIso,
          nowIso
        )
        .run();

      await env.DB.prepare(
        `INSERT INTO license_audit_logs (license_key, action, details, created_at)
         VALUES (?, 'LICENSE_CREATED', ?, ?)`
      )
        .bind(
          licenseKey,
          `edition=${edition}, type=${licenseType}, maxDevices=${maxDevices}`,
          nowIso
        )
        .run();

      const createdRow = await env.DB.prepare('SELECT * FROM licenses WHERE license_key = ?')
        .bind(licenseKey)
        .first<LicenseRow>();

      return jsonResponse(
        {
          success: true,
          license: formatLicenseSummary(
            createdRow || {
              license_key: licenseKey,
              license_type: licenseType,
              edition,
              status: 'active',
              max_devices: maxDevices,
              duration_hours: durationHours,
              expires_at: explicitExpiresAt,
              customer_name: customerName,
              notes,
              created_at: nowIso,
              updated_at: nowIso,
            },
            0
          ),
        },
        201
      );
    }

    // Admin API: List licenses
    if (pathname === '/admin/licenses' && request.method === 'GET') {
      const authCheck = verifyAdminAuthorization(request, env);
      if (!authCheck.ok) {
        return jsonResponse({ success: false, error: authCheck.error }, authCheck.status || 401);
      }

      const editionFilter = parseStrictProductEdition(url.searchParams.get('edition'));
      const statusFilter = url.searchParams.get('status')?.trim().toLowerCase() || '';
      const search = url.searchParams.get('search')?.trim().toUpperCase() || '';

      const { results: licenseRows } = await env.DB.prepare(
        'SELECT * FROM licenses ORDER BY created_at DESC'
      ).all<LicenseRow>();

      const { results: countRows } = await env.DB.prepare(
        "SELECT license_key, COUNT(*) AS cnt FROM license_devices WHERE status = 'active' GROUP BY license_key"
      ).all<{ license_key: string; cnt: number }>();

      const activeCounts = new Map<string, number>();
      for (const c of countRows || []) {
        activeCounts.set(String(c.license_key).toUpperCase(), Number(c.cnt) || 0);
      }

      const filtered = (licenseRows || [])
        .map((row) =>
          formatLicenseSummary(row, activeCounts.get(String(row.license_key).toUpperCase()) || 0)
        )
        .filter((item) => {
          if (editionFilter && item.edition !== editionFilter) return false;
          if (statusFilter && item.status !== statusFilter) return false;
          if (
            search &&
            !item.licenseKey.includes(search) &&
            !(item.customerName || '').toUpperCase().includes(search)
          ) {
            return false;
          }
          return true;
        });

      return jsonResponse({ success: true, licenses: filtered });
    }

    // Admin API: Controlled upgrade/downgrade / update of existing license
    const patchMatch = pathname.match(/^\/admin\/licenses\/([^/]+)$/);
    if ((patchMatch && request.method === 'PATCH') || (pathname === '/admin/licenses/edition' && request.method === 'POST')) {
      const authCheck = verifyAdminAuthorization(request, env);
      if (!authCheck.ok) {
        return jsonResponse({ success: false, error: authCheck.error }, authCheck.status || 401);
      }

      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ success: false, error: 'Corps JSON invalide.' }, 400);
      }

      const licenseKey = decodeURIComponent(
        patchMatch ? patchMatch[1] : String(body?.licenseKey || '')
      )
        .trim()
        .toUpperCase();
      if (!licenseKey) {
        return jsonResponse({ success: false, error: 'Clé de licence requise.' }, 400);
      }

      const existing = await env.DB.prepare('SELECT * FROM licenses WHERE license_key = ?')
        .bind(licenseKey)
        .first<LicenseRow>();

      if (!existing) {
        return jsonResponse({ success: false, error: 'Licence introuvable.' }, 404);
      }

      const prevEdition = normalizeProductEdition(existing.edition);
      let nextEdition = prevEdition;
      if (body?.edition !== undefined) {
        const parsedEd = parseStrictProductEdition(body.edition);
        if (!parsedEd) {
          return jsonResponse(
            {
              success: false,
              code: 'INVALID_EDITION',
              error: "Édition invalide. Valeurs autorisées : 'SINGLE_USER' ou 'MULTI_USER'.",
            },
            400
          );
        }
        nextEdition = parsedEd;
      }

      let nextMaxDevices = Number(existing.max_devices) || 1;
      if (body?.maxDevices !== undefined) {
        const parsedMax = Number(body.maxDevices);
        if (!Number.isInteger(parsedMax) || parsedMax < 1 || parsedMax > 500) {
          return jsonResponse(
            { success: false, error: "'maxDevices' doit être un entier entre 1 et 500." },
            400
          );
        }
        nextMaxDevices = parsedMax;
      }

      let nextStatus: LicenseStatus = existing.status;
      if (body?.status !== undefined) {
        const s = String(body.status).trim().toLowerCase();
        if (s !== 'active' && s !== 'revoked' && s !== 'suspended' && s !== 'expired') {
          return jsonResponse({ success: false, error: 'Statut de licence invalide.' }, 400);
        }
        nextStatus = s;
      }

      let nextType: LicenseType = existing.license_type;
      if (body?.licenseType !== undefined) {
        const lt = String(body.licenseType).trim().toLowerCase();
        if (lt !== 'trial' && lt !== 'lifetime') {
          return jsonResponse({ success: false, error: 'Type de licence invalide.' }, 400);
        }
        nextType = lt;
      }

      let nextExpiresAt = existing.expires_at ?? null;
      if (body?.expiresAt !== undefined) {
        nextExpiresAt = body.expiresAt === null ? null : String(body.expiresAt).trim() || null;
      } else if (nextType === 'lifetime' && body?.licenseType === 'lifetime') {
        nextExpiresAt = null;
      }

      const nowIso = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE licenses
         SET edition = ?, license_type = ?, max_devices = ?, status = ?, expires_at = ?, updated_at = ?
         WHERE license_key = ?`
      )
        .bind(nextEdition, nextType, nextMaxDevices, nextStatus, nextExpiresAt, nowIso, licenseKey)
        .run();

      await env.DB.prepare(
        `INSERT INTO license_audit_logs (license_key, action, details, created_at)
         VALUES (?, ?, ?, ?)`
      )
        .bind(
          licenseKey,
          prevEdition !== nextEdition ? 'EDITION_CHANGED' : 'LICENSE_UPDATED',
          `edition:${prevEdition}->${nextEdition}, maxDevices:${nextMaxDevices}, status:${nextStatus}, type:${nextType}`,
          nowIso
        )
        .run();

      const updatedRow = await env.DB.prepare('SELECT * FROM licenses WHERE license_key = ?')
        .bind(licenseKey)
        .first<LicenseRow>();

      const activeCountRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM license_devices WHERE license_key = ? AND status = 'active'"
      )
        .bind(licenseKey)
        .first<{ cnt: number }>();

      return jsonResponse({
        success: true,
        previousEdition: prevEdition,
        license: formatLicenseSummary(
          updatedRow || existing,
          Number(activeCountRow?.cnt) || 0
        ),
      });
    }

    // Client Endpoint: POST /activate (idempotent device binding up to maxDevices)
    if (pathname === '/activate' && request.method === 'POST') {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ valid: false, error: 'Corps de requête JSON invalide.' }, 400);
      }

      const cleanKey = String(body?.licenseKey || '').trim().toUpperCase();
      const cleanDevId = String(body?.deviceId || '').trim();
      if (!cleanKey) {
        return jsonResponse({ valid: false, error: 'Clé de licence requise.' }, 400);
      }
      if (!cleanDevId) {
        return jsonResponse({ valid: false, error: "Identifiant d'appareil requis." }, 400);
      }

      const license = await env.DB.prepare('SELECT * FROM licenses WHERE license_key = ?')
        .bind(cleanKey)
        .first<LicenseRow>();

      if (!license) {
        return jsonResponse(
          { valid: false, code: 'LICENSE_NOT_FOUND', error: 'Clé de licence introuvable ou invalide.' },
          404
        );
      }

      const edition = normalizeProductEdition(license.edition);

      if (license.status !== 'active') {
        return jsonResponse(
          {
            valid: false,
            code: 'LICENSE_INACTIVE',
            edition,
            status: license.status,
            error: `Licence ${license.status === 'revoked' ? 'révoquée' : 'désactivée'}.`,
          },
          403
        );
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      let activatedAt = license.activated_at || null;
      let expiresAt = license.expires_at || null;

      if (!activatedAt) {
        activatedAt = nowIso;
        if (license.license_type === 'trial' && !expiresAt) {
          const hours = Number(license.duration_hours) > 0 ? Number(license.duration_hours) : 72;
          expiresAt = new Date(nowMs + hours * 3600 * 1000).toISOString();
        }
        await env.DB.prepare(
          'UPDATE licenses SET activated_at = ?, expires_at = ?, updated_at = ? WHERE license_key = ?'
        )
          .bind(activatedAt, expiresAt, nowIso, cleanKey)
          .run();
      }

      if (expiresAt) {
        const expMs = parseExpiryTimestamp(expiresAt);
        if (expMs !== null && nowMs > expMs) {
          return jsonResponse(
            {
              valid: false,
              code: 'LICENSE_EXPIRED',
              edition,
              licenseType: license.license_type,
              expiresAt,
              error: 'Cette licence a expiré.',
            },
            403
          );
        }
      }

      const existingDev = await env.DB.prepare(
        'SELECT * FROM license_devices WHERE license_key = ? AND device_id = ?'
      )
        .bind(cleanKey, cleanDevId)
        .first<{ id: number; status: string }>();

      const activeCountRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM license_devices WHERE license_key = ? AND status = 'active'"
      )
        .bind(cleanKey)
        .first<{ cnt: number }>();

      let activeDevices = Number(activeCountRow?.cnt) || 0;
      const maxDevices = Number(license.max_devices) || 1;

      if (existingDev) {
        if (existingDev.status === 'revoked') {
          return jsonResponse(
            {
              valid: false,
              isRevoked: true,
              edition,
              error: 'Cet appareil a été révoqué pour cette licence.',
            },
            403
          );
        }
        await env.DB.prepare(
          'UPDATE license_devices SET last_verified_at = ? WHERE license_key = ? AND device_id = ?'
        )
          .bind(nowIso, cleanKey, cleanDevId)
          .run();
      } else {
        if (activeDevices >= maxDevices) {
          return jsonResponse(
            {
              valid: false,
              code: 'DEVICE_LIMIT_REACHED',
              isDeviceLimitReached: true,
              edition,
              maxDevices,
              activeDevices,
              error: `Nombre maximum d'appareils atteint (${activeDevices}/${maxDevices}) pour cette licence.`,
            },
            403
          );
        }

        await env.DB.prepare(
          `INSERT INTO license_devices (license_key, device_id, activated_at, last_verified_at, status)
           VALUES (?, ?, ?, ?, 'active')`
        )
          .bind(cleanKey, cleanDevId, nowIso, nowIso)
          .run();
        activeDevices += 1;
      }

      return jsonResponse({
        valid: true,
        licenseKey: cleanKey,
        edition,
        editionName: EDITION_NAMES[edition],
        licenseType: license.license_type,
        status: license.status,
        activatedAt,
        expiresAt,
        maxDevices,
        activeDevices,
      });
    }

    // Client Endpoint: POST /verify (read-only verification for already-activated device)
    if (pathname === '/verify' && request.method === 'POST') {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ valid: false, error: 'Corps de requête JSON invalide.' }, 400);
      }

      const cleanKey = String(body?.licenseKey || '').trim().toUpperCase();
      const cleanDevId = String(body?.deviceId || '').trim();
      if (!cleanKey) {
        return jsonResponse({ valid: false, error: 'Clé de licence requise.' }, 400);
      }
      if (!cleanDevId) {
        return jsonResponse({ valid: false, error: "Identifiant d'appareil requis." }, 400);
      }

      const license = await env.DB.prepare('SELECT * FROM licenses WHERE license_key = ?')
        .bind(cleanKey)
        .first<LicenseRow>();

      if (!license) {
        return jsonResponse(
          { valid: false, code: 'LICENSE_NOT_FOUND', error: 'Clé de licence introuvable ou invalide.' },
          404
        );
      }

      const edition = normalizeProductEdition(license.edition);

      if (license.status !== 'active') {
        return jsonResponse(
          {
            valid: false,
            code: 'LICENSE_INACTIVE',
            edition,
            status: license.status,
            error: `Licence ${license.status === 'revoked' ? 'révoquée' : 'désactivée'}.`,
          },
          403
        );
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();

      if (license.expires_at) {
        const expMs = parseExpiryTimestamp(license.expires_at);
        if (expMs !== null && nowMs > expMs) {
          return jsonResponse(
            {
              valid: false,
              code: 'LICENSE_EXPIRED',
              edition,
              licenseType: license.license_type,
              expiresAt: license.expires_at,
              error: 'Cette licence a expiré.',
            },
            403
          );
        }
      }

      const devRow = await env.DB.prepare(
        'SELECT * FROM license_devices WHERE license_key = ? AND device_id = ?'
      )
        .bind(cleanKey, cleanDevId)
        .first<{ id: number; status: string }>();

      if (!devRow || devRow.status !== 'active') {
        return jsonResponse(
          {
            valid: false,
            code: devRow?.status === 'revoked' ? 'DEVICE_REVOKED' : 'DEVICE_NOT_ACTIVATED',
            isRevoked: devRow?.status === 'revoked',
            edition,
            error:
              devRow?.status === 'revoked'
                ? 'Cet appareil a été révoqué pour cette licence.'
                : "Cet appareil n'est pas encore activé pour cette licence.",
          },
          403
        );
      }

      await env.DB.prepare(
        'UPDATE license_devices SET last_verified_at = ? WHERE license_key = ? AND device_id = ?'
      )
        .bind(nowIso, cleanKey, cleanDevId)
        .run();

      const activeCountRow = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM license_devices WHERE license_key = ? AND status = 'active'"
      )
        .bind(cleanKey)
        .first<{ cnt: number }>();

      return jsonResponse({
        valid: true,
        licenseKey: cleanKey,
        edition,
        editionName: EDITION_NAMES[edition],
        licenseType: license.license_type,
        status: license.status,
        activatedAt: license.activated_at ?? null,
        expiresAt: license.expires_at ?? null,
        maxDevices: Number(license.max_devices) || 1,
        activeDevices: Number(activeCountRow?.cnt) || 1,
      });
    }

    return jsonResponse({ error: 'Route introuvable.' }, 404);
  };
}

const workerHandler = createLicenseWorkerHandler();

export default {
  fetch(request: Request, env: LicenseWorkerEnv): Promise<Response> {
    return workerHandler(request, env);
  },
};
