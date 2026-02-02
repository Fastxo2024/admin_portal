// src/app/api/activity/monthly/route.ts
import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs/promises';
import path from 'path';
import mysql from 'mysql2/promise';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const TENANTS_DIR = process.env.TENANTS_DIR || '/root/vivace-api/';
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

type DailyUserCount = {
  activity_date: string;
  active_users: number;
};

type MonthlyActivityResult = {
  tenantId: string;
  companyName: string;
  year: number;
  month: number;
  dailyBreakdown: DailyUserCount[];
  summary: {
    totalDays: number;
    totalActiveUserDays: number; // Sum of active users per day (for billing)
    avgActiveUsersPerDay: number;
    uniqueUsersInMonth: number;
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

async function getTenantMonthlyActivity(
  config: TenantConfig,
  year: number,
  month: number,
): Promise<MonthlyActivityResult> {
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

    // Get daily breakdown: count of active users per day
    const [dailyRows] = await conn.query(
      `
      SELECT
        activity_date,
        COUNT(DISTINCT user_id) as active_users
      FROM user_daily_activities
      WHERE YEAR(activity_date) = ? AND MONTH(activity_date) = ?
      GROUP BY activity_date
      ORDER BY activity_date ASC
    `,
      [year, month],
    );

    const dailyBreakdown = dailyRows as DailyUserCount[];

    // Get overall summary for the month
    const [summaryRows] = await conn.query(
      `
      SELECT
        COUNT(DISTINCT activity_date) as total_days,
        COUNT(DISTINCT user_id) as unique_users,
        SUM(active_minutes) as total_minutes,
        SUM(session_count) as total_sessions
      FROM user_daily_activities
      WHERE YEAR(activity_date) = ? AND MONTH(activity_date) = ?
    `,
      [year, month],
    );

    const summary = summaryRows as any[];
    const totalDays = Number(summary[0]?.total_days || 0);
    const uniqueUsersInMonth = Number(summary[0]?.unique_users || 0);
    const totalMinutes = Number(summary[0]?.total_minutes || 0);
    const totalSessions = Number(summary[0]?.total_sessions || 0);

    // Calculate total active user-days (for billing)
    const totalActiveUserDays = dailyBreakdown.reduce(
      (sum, day) => sum + day.active_users,
      0,
    );

    const avgActiveUsersPerDay =
      totalDays > 0 ? totalActiveUserDays / totalDays : 0;

    return {
      tenantId: config.tenantId,
      companyName: config.companyName,
      year,
      month,
      dailyBreakdown,
      summary: {
        totalDays,
        totalActiveUserDays,
        avgActiveUsersPerDay: Math.round(avgActiveUsersPerDay * 100) / 100,
        uniqueUsersInMonth,
        totalMinutes,
        totalSessions,
      },
    };
  } catch (e: any) {
    return {
      tenantId: config.tenantId,
      companyName: config.companyName,
      year,
      month,
      dailyBreakdown: [],
      summary: {
        totalDays: 0,
        totalActiveUserDays: 0,
        avgActiveUsersPerDay: 0,
        uniqueUsersInMonth: 0,
        totalMinutes: 0,
        totalSessions: 0,
      },
      error: e?.message || 'Unknown error',
    };
  } finally {
    try {
      await conn?.end();
    } catch { }
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const tenant = searchParams.get('tenant');
    const yearParam = searchParams.get('year');
    const monthParam = searchParams.get('month');

    // Default to current month (EST timezone)
    const now = new Date();
    const estDate = new Date(
      now.toLocaleString('en-US', { timeZone: 'America/New_York' }),
    );
    const year = yearParam ? parseInt(yearParam) : estDate.getFullYear();
    const month = monthParam ? parseInt(monthParam) : estDate.getMonth() + 1;

    if (month < 1 || month > 12) {
      return NextResponse.json(
        { error: 'Invalid month. Must be between 1 and 12' },
        { status: 400 },
      );
    }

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

    // Fetch monthly activities from each tenant
    const results = await Promise.all(
      configs.map((config) => getTenantMonthlyActivity(config, year, month)),
    );

    // Calculate grand totals
    const grandTotals = results.reduce(
      (acc, r) => ({
        totalActiveUserDays: acc.totalActiveUserDays + r.summary.totalActiveUserDays,
        uniqueUsersAcrossAllTenants: acc.uniqueUsersAcrossAllTenants + r.summary.uniqueUsersInMonth,
        totalMinutes: acc.totalMinutes + r.summary.totalMinutes,
        totalSessions: acc.totalSessions + r.summary.totalSessions,
      }),
      { totalActiveUserDays: 0, uniqueUsersAcrossAllTenants: 0, totalMinutes: 0, totalSessions: 0 },
    );

    const response = {
      tenants: results,
      totalTenants: results.length,
      period: {
        year,
        month,
        monthName: new Date(year, month - 1).toLocaleString('en-US', {
          month: 'long',
        }),
      },
      grandTotals,
      params: {
        tenant: tenant || 'all',
      },
      timestamp: new Date().toISOString(),
    };

    return NextResponse.json(response);
  } catch (error: any) {
    console.error('Error fetching monthly activities:', error);
    return NextResponse.json(
      { error: error?.message || 'Internal server error' },
      { status: 500 },
    );
  }
}
