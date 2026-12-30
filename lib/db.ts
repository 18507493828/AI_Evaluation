import mysql from 'mysql2/promise';

export function isMySqlEnabled(): boolean {
  return Boolean(process.env.DB_HOST && process.env.DB_NAME && process.env.DB_USER);
}

declare global {
  // eslint-disable-next-line no-var
  var __evalMysqlPool: mysql.Pool | undefined;
}

export function getPool(): mysql.Pool {
  if (!globalThis.__evalMysqlPool) {
    globalThis.__evalMysqlPool = mysql.createPool({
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
    });
  }
  return globalThis.__evalMysqlPool;
}

export async function queryRows<T = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  const [rows] = await getPool().query(sql, params);
  return rows as T[];
}

const writeListeners: Array<() => void> = [];

/** 注册 SQL 写操作后的回调（用于失效读缓存） */
export function onSqlWrite(fn: () => void): void {
  writeListeners.push(fn);
}

export async function executeSql(sql: string, params: unknown[] = []): Promise<void> {
  await getPool().query(sql, params);
  for (const fn of writeListeners) fn();
}
