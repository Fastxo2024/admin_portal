// src/lib/activity.ts
import mysql, { Connection } from 'mysql2/promise';

export type ActivityCounts = {
  activeUserDays: number; // Total de usuario-días activos en el mes
  uniqueUsers: number; // Usuarios únicos que estuvieron activos
  totalMinutes: number; // Total de minutos activos
  totalDays: number; // Días con actividad registrada
  avgUsersPerDay: number; // Promedio de usuarios activos por día
};

/**
 * Obtiene las métricas de actividad mensual para un tenant
 * consultando directamente su tabla user_daily_activities
 */
export async function getMonthlyActivityCounts(
  db: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
  },
  year: number,
  month: number,
): Promise<ActivityCounts> {
  let conn: Connection | null = null;

  try {
    if (!db.host || !db.database || !db.user) {
      throw new Error('Missing database connection parameters');
    }

    conn = await mysql.createConnection({
      host: db.host,
      port: db.port,
      database: db.database,
      user: db.user,
      password: db.password,
      connectTimeout: 8000,
    });

    // Query para obtener métricas agregadas del mes
    const [rows] = await conn.query(
      `
      SELECT
        COUNT(DISTINCT activity_date) as total_days,
        COUNT(DISTINCT user_id) as unique_users,
        SUM(active_minutes) as total_minutes
      FROM user_daily_activities
      WHERE YEAR(activity_date) = ? AND MONTH(activity_date) = ?
    `,
      [year, month],
    );

    const result = rows as any[];
    const totalDays = Number(result[0]?.total_days || 0);
    const uniqueUsers = Number(result[0]?.unique_users || 0);
    const totalMinutes = Number(result[0]?.total_minutes || 0);

    // Query para contar total de usuario-días activos (para facturación)
    const [dailyRows] = await conn.query(
      `
      SELECT activity_date, COUNT(DISTINCT user_id) as daily_users
      FROM user_daily_activities
      WHERE YEAR(activity_date) = ? AND MONTH(activity_date) = ?
      GROUP BY activity_date
    `,
      [year, month],
    );

    const dailyData = dailyRows as any[];
    const activeUserDays = dailyData.reduce(
      (sum, row) => sum + Number(row.daily_users || 0),
      0,
    );

    const avgUsersPerDay = totalDays > 0 ? activeUserDays / totalDays : 0;

    return {
      activeUserDays,
      uniqueUsers,
      totalMinutes,
      totalDays,
      avgUsersPerDay: Math.round(avgUsersPerDay * 100) / 100,
    };
  } catch (e: any) {
    // Si la tabla no existe o hay error de conexión, retornar ceros
    console.warn(`Activity query failed: ${e?.message || 'unknown'}`);
    return {
      activeUserDays: 0,
      uniqueUsers: 0,
      totalMinutes: 0,
      totalDays: 0,
      avgUsersPerDay: 0,
    };
  } finally {
    try {
      await conn?.end();
    } catch {}
  }
}

/**
 * Verifica si la tabla user_daily_activities existe en la DB del tenant
 */
export async function hasActivityTracking(db: {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}): Promise<boolean> {
  let conn: Connection | null = null;

  try {
    conn = await mysql.createConnection({
      host: db.host,
      port: db.port,
      database: db.database,
      user: db.user,
      password: db.password,
      connectTimeout: 5000,
    });

    const [rows] = await conn.query(
      `
      SELECT COUNT(*) as count
      FROM information_schema.tables
      WHERE table_schema = ? AND table_name = 'user_daily_activities'
    `,
      [db.database],
    );

    const result = rows as any[];
    return Number(result[0]?.count || 0) > 0;
  } catch {
    return false;
  } finally {
    try {
      await conn?.end();
    } catch {}
  }
}
