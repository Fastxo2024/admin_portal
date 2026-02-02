// src/app/api/activity/daily/route.ts
import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import mysql from 'mysql2/promise';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const TENANTS_DIR = process.env.TENANTS_DIR || '/data/vivace-vivace-api';
const ENV_PREFIX = '.env.';

type TenantConfig = {
  tenantId: string;
  companyName: string;
  db: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
  };
};

type DailyActivity = {
  user_id: number;
  activity_date: string;
  active_minutes: number;
  session_count: number;
  first_activity_at: string;
  last_activity_at: string;
};

type TenantActivityResult = {
  tenantId: string;
  companyName: string;
  activities: DailyActivity[];
  summary: {
    totalUsers: number;
    totalMinutes: number;
    totalSessions: number;
  };
  error?: string;
};

function parseDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 0) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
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
      .filter(
        (e) =>
          e.isFile() &&
          e.name.startsWith(ENV_PREFIX) &&
          e.name.length > ENV_PREFIX.length,
      )
      .map((e) => path.join(dir, e.name));
  } catch (e: any) {
    if (e?.code === 'ENOENT') return [];
    throw e;
  }
}

async function readTenantConfig(file: string): Promise<TenantConfig | null> {
  try {
    const base = path.basename(file);
    const tenantId = base.slice(ENV_PREFIX.length);
    const content = await fs.readFile(file, 'utf8');
    const env = parseDotenv(content);

    const realName = (env.REAL_NAME || env.NEXT_PUBLIC_REAL_NAME || '').trim();
    const appName = (env.APP_NAME || env.NEXT_PUBLIC_APP_NAME || '').trim();
    const companyName = realName || appName || tenantId;

    const host = env.DB_HOST;
    const port = Number(env.DB_PORT || 3306);
    const database = env.DB_DATABASE;
    const user = env.DB_USERNAME;
    const password = env.DB_PASSWORD;

    if (!host || !database || !user) return null;

    return {
      tenantId,
      companyName,
      db: { host, port, database, user, password },
    };
  } catch {
    return null;
  }
}

async function getTenantActivities(
  config: TenantConfig,
  startDate?: string,
  endDate?: string,
): Promise<TenantActivityResult> {
  let conn: mysql.Connection | null = null;

  try {
    conn = await mysql.createConnection({
      host: config.db.host,
      port: config.db.port,
      database: config.db.database,
      user: config.db.user,
      password: config.db.password,
      connectTimeout: 8000,
    });

    let query = `
      SELECT
        user_id,
        activity_date,
        active_minutes,
        session_count,
        first_activity_at,
        last_activity_at
      FROM user_daily_activities
    `;

    const params: any[] = [];

    if (startDate || endDate) {
      const conditions = [];
      if (startDate) {
        conditions.push('activity_date >= ?');
        params.push(startDate);
      }
      if (endDate) {
        conditions.push('activity_date <= ?');
        params.push(endDate);
      }
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    query += ' ORDER BY activity_date DESC, user_id ASC';

    const [rows] = await conn.query(query, params);
    const activities = rows as DailyActivity[];

    const summary = {
      totalUsers: new Set(activities.map((a) => a.user_id)).size,
      totalMinutes: activities.reduce((sum, a) => sum + a.active_minutes, 0),
      totalSessions: activities.reduce((sum, a) => sum + a.session_count, 0),
    };

    return {
      tenantId: config.tenantId,
      companyName: config.companyName,
      activities,
      summary,
    };
  } catch (e: any) {
    return {
      tenantId: config.tenantId,
      companyName: config.companyName,
      activities: [],
      summary: { totalUsers: 0, totalMinutes: 0, totalSessions: 0 },
      error: e?.message || 'Unknown error',
    };
  } finally {
    try {
      await conn?.end();
    } catch {}
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const tenant = searchParams.get('tenant');
    const startDate = searchParams.get('startDate'); // YYYY-MM-DD
    const endDate = searchParams.get('endDate'); // YYYY-MM-DD

    // Discover tenant configs
    let files = await listEnvFiles(TENANTS_DIR);
    if (tenant) {
      const expected = `.env.${tenant}`;
      files = files.filter((f) => path.basename(f) === expected);
    }

    const configs: TenantConfig[] = [];
    for (const file of files) {
      const config = await readTenantConfig(file);
      if (config) configs.push(config);
    }

    if (configs.length === 0) {
      return NextResponse.json(
        { error: 'No tenants found or configured' },
        { status: 404 },
      );
    }

    // Fetch activities from each tenant
    const results = await Promise.all(
      configs.map((config) =>
        getTenantActivities(config, startDate || undefined, endDate || undefined),
      ),
    );

    const response = {
      tenants: results,
      totalTenants: results.length,
      params: {
        tenant: tenant || 'all',
        startDate: startDate || 'none',
        endDate: endDate || 'none',
      },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(response);
  } catch (error: any) {
    console.error('Error fetching daily activities:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal server error' },
      { status: 500 },
    );
  }
}
