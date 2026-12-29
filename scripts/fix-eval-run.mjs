import { readFileSync } from 'fs';
import mysql from 'mysql2/promise';

const env = {};
for (const line of readFileSync('.env.local', 'utf-8').split('\n')) {
  const m = line.match(/^([A-Z_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}

const pool = mysql.createPool({
  host: env.DB_HOST, port: Number(env.DB_PORT || 3306),
  user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME,
  charset: 'utf8mb4',
});

const conn = await pool.getConnection();

const [sample] = await conn.query("SELECT id, dataset_id, dataset_version, rubric_version, source_type, status, config_snapshot, note FROM eval_run WHERE source_type='human' LIMIT 3");
console.log(JSON.stringify(sample, null, 2));

conn.release();
await pool.end();
