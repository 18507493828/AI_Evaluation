import mysql from 'mysql2/promise';

export function isMySqlEnabled(): boolean {
  return Boolean(process.env.DB_HOST && process.env.DB_NAME && process.env.DB_USER);
}

declare global {
  // eslint-disable-next-line no-var
  var __evalMysqlPool: mysql.Pool | undefined;
}

export function getPool(): mysql.Pool {
  const fingerprint = `${process.env.DB_HOST}:${process.env.DB_PORT || 3306}:${process.env.DB_NAME}:${process.env.DB_USER}`;
  const existing = globalThis.__evalMysqlPool as (mysql.Pool & { __fp?: string }) | undefined;

  if (existing && existing.__fp === fingerprint) {
    return existing;
  }

  if (existing) {
    void existing.end().catch(() => undefined);
  }

  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
    dateStrings: true,
    allowPublicKeyRetrieval: true,
    ssl: { rejectUnauthorized: false },
  }) as mysql.Pool & { __fp?: string };

  pool.__fp = fingerprint;
  globalThis.__evalMysqlPool = pool;
  return pool;
}

export async function queryRows<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const [rows] = await getPool().query(sql, params);
  return rows as T[];
}

export async function executeSql(sql: string, params: unknown[] = []): Promise<void> {
  await getPool().query(sql, params);
}
