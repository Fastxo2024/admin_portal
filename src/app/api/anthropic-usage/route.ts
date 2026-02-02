import { NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import mysql from 'mysql2/promise';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TENANTS_DIR = process.env.TENANTS_DIR || '/data/vivace-vivace-api';
const ENV_PREFIX = '.env.';

type Tenant = {
  tenantId: string;
  companyName: string;
  db: { host: string; port: number; database: string; user: string; password: string };
};

/* =========================
   Helpers (Copied from billing logic)
   ========================= */
function trim(s: string) {
  return s.replace(/^\s+|\s+$/g, '');
}
function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = trim(raw);
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = trim(line.slice(0, i));
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out[key] = val;
  }
  return out;
}

async function listEnvFiles(dir: string) {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.startsWith(ENV_PREFIX) && e.name.length > ENV_PREFIX.length)
      .map((e) => path.join(dir, e.name));
  } catch (e: any) {
    if (e?.code === 'ENOENT') return [];
    throw e;
  }
}

async function readTenantEnv(file: string): Promise<Tenant> {
  const base = path.basename(file);
  const tenantId = base.slice(ENV_PREFIX.length);
  const env = parseDotenv(await fs.readFile(file, 'utf8'));

  const realName = (env['REAL_NAME'] || env['NEXT_PUBLIC_REAL_NAME'] || '').trim();
  const appNameRaw = (env['APP_NAME'] || env['NEXT_PUBLIC_APP_NAME'] || '').trim();
  const companyName = realName || env['COMPANY_NAME'] || env['TENANT_NAME'] || env['APP_TENANT_NAME'] || appNameRaw || tenantId;

  return {
    tenantId,
    companyName,
    db: {
      host: env['DB_HOST'] || '',
      port: Number(env['DB_PORT'] || 3306),
      database: env['DB_DATABASE'] || '',
      user: env['DB_USERNAME'] || '',
      password: env['DB_PASSWORD'] || '',
    },
  };
}

export async function GET() {
  try {
    const files = await listEnvFiles(TENANTS_DIR);
    const tenants: Tenant[] = [];
    for (const f of files) tenants.push(await readTenantEnv(f));

    let allRows: any[] = [];

    for (const t of tenants) {
      if (!t.db.host || !t.db.database) continue;

      let conn;
      try {
        conn = await mysql.createConnection({
          host: t.db.host,
          port: t.db.port,
          database: t.db.database,
          user: t.db.user,
          password: t.db.password, // IMPORTANT: password might be empty if not needed/configured
          connectTimeout: 5000,
        });

        // Query the local usage table
        const [rows] = await conn.query(
          'SELECT * FROM ai_usage_logs ORDER BY created_at DESC LIMIT 100' // Limit per tenant to safely inspect
        );

        // Map to expected UI format
        const mapped = (rows as any[]).map(r => ({
          executionId: r.request_id || r.id,
          tenant: t.companyName,
          inputTokens: 0, // Not tracked in this simple table yet
          outputTokens: 0,
          date: r.created_at,
          // Extra fields if needed by UI? UI uses inputTokens/outputTokens, 
          // but we bill by request. We can leave tokens as 0 or maybe set 1.
        }));

        allRows = allRows.concat(mapped);
        await conn.end();
      } catch (e) {
        // Ignore connection errors or missing table errors (migration might not be run on all tenants)
        console.error(`Error querying tenant ${t.tenantId}:`, e);
      }
    }

    // sort combined results by date desc
    allRows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return NextResponse.json({
      ok: true,
      rows: allRows,
    });

  } catch (e: any) {
    console.error('[ANTHROPIC_USAGE][API] Unexpected error:', e);
    return NextResponse.json(
      { ok: false, error: e?.message || 'Failed to fetch local usage' },
      { status: 500 },
    );
  }
}
