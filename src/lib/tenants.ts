// src/lib/tenants.ts
import fs from 'fs/promises'
import path from 'path'
import mysql from 'mysql2/promise'

export type TenantConfig = {
  id: string
  name: string
  envPath: string
  db: {
    host: string
    port: number
    database: string
    user: string
    password: string
  }
  tables: {
    users: string      // opcionalmente se puede usar si quieres otra lógica después
    providers: string  // aquí viven admins/providers (type)
  }
  management: {
    status: string
    date: string
  }
  aiReportsEnabled: boolean // Control if AI reports feature is enabled for this tenant
}

export type TenantCounts = {
  tenantId: string
  tenantName: string
  users: number        // SOLO billables = admins + providers
  admins: number
  providers: number
  clients: number      // For display purposes
  ai_templates: number // ALL AI-generated reports (for billing)
  management?: {
    status: string
    date: string
  }
  aiReportsEnabled?: boolean // Control if AI reports feature is enabled
  error?: string
}

const TENANTS_DIR = '/root/vivace-api/'

function parseDotEnv(content: string) {
  const out: Record<string, string> = {}
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || line.startsWith('#')) continue
    const i = line.indexOf('=')
    if (i === -1) continue
    const key = line.slice(0, i).trim()
    let val = line.slice(i + 1).trim()
    const m = val.match(/^(['"])(.*)\1$/)
    if (m) val = m[2]
    out[key] = val
  }
  return out
}

export async function loadTenants(): Promise<TenantConfig[]> {
  const entries = await fs.readdir(path.resolve(TENANTS_DIR)).catch(() => [])
  const envFiles = entries.filter((f) => f.startsWith('.env.') && f !== '.env')
  const tenants: TenantConfig[] = []

  for (const file of envFiles) {
    try {
      const envPath = path.join(TENANTS_DIR, file)
      const content = await fs.readFile(envPath, 'utf8')
      const env = parseDotEnv(content)

      const id = file.slice('.env.'.length)

      const realName = (env.REAL_NAME || env.NEXT_PUBLIC_REAL_NAME || '').trim()
      const appName = (env.APP_NAME || env.NEXT_PUBLIC_APP_NAME || '').trim()
      const name = realName || appName || id

      const host = env.DB_HOST
      const port = Number(env.DB_PORT || 3306)
      const database = env.DB_DATABASE
      const user = env.DB_USERNAME
      const password = env.DB_PASSWORD

      if (!host || !database || !user) continue

      tenants.push({
        id,
        name,
        envPath,
        db: { host, port, database, user, password },
        tables: {
          users: env.USERS_TABLE || 'users',
          providers: env.PROVIDERS_TABLE || 'providers',
        },
        management: {
          status: env.MANAGEMENT_STATUS || '',
          date: env.MANAGEMENT_DATE || '',
        },
        aiReportsEnabled: env.AI_REPORTS_ENABLED === 'true', // Default false if not set
      })
    } catch {
      // silencio: tenant inválido no rompe a los demás
    }
  }

  return tenants
}

export async function getTenantCounts(t: TenantConfig): Promise<TenantCounts> {
  let conn: mysql.Connection | null = null
  try {
    conn = await mysql.createConnection(t.db)

    let admins = 0
    let providers = 0
    let clients = 0
    let ai_templates = 0

    try {
      // Contamos desde la tabla de providers (configurable)
      const [rows] = await conn.query(
        `SELECT type, COUNT(*) AS c FROM \`${t.tables.providers}\` GROUP BY type`,
      )
      const map = new Map<string, number>()
        ; (rows as any[]).forEach((r) =>
          map.set(String(r.type).toLowerCase(), Number(r.c)),
        )
      admins = map.get('admin') || 0
      providers = map.get('provider') || 0
    } catch {
      // Si no existe la tabla, se quedan en 0/0
    }

    try {
      // Count clients (for display)
      const [clientRows] = await conn.query(`SELECT COUNT(*) AS c FROM clients`)
      clients = Number((clientRows as any)[0]?.c || 0)
    } catch {
      // ignore if table missing
    }

    try {
      // Count ALL AI-generated reports (for billing)
      // Billing applies to all AI reports generated, not just templates
      const [aiRows] = await conn.query(
        `SELECT COUNT(*) AS c FROM ai_usage_logs WHERE session_type = 'report_query'`
      )
      ai_templates = Number((aiRows as any)[0]?.c || 0)
    } catch {
      // ignore if table missing or column doesn't exist yet
    }

    const users = admins + providers // 👈 SOLO billables

    return {
      tenantId: t.id,
      tenantName: t.name,
      users,
      admins,
      providers,
      clients,
      ai_templates,
      management: t.management,
      aiReportsEnabled: t.aiReportsEnabled,
    }
  } catch (e: any) {
    return {
      tenantId: t.id,
      tenantName: t.name,
      users: 0,
      admins: 0,
      providers: 0,
      clients: 0,
      ai_templates: 0,
      management: t.management,
      aiReportsEnabled: t.aiReportsEnabled,
      error: e?.code || e?.message,
    }
  } finally {
    try {
      await conn?.end()
    } catch { }
  }
}
