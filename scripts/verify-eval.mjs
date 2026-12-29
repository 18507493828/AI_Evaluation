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

const [js] = await conn.query("SELECT COUNT(*) c FROM judgment_score WHERE judgment_id LIKE 'ai-eval:%'");
console.log('judgment_score (ai-eval) 记录数:', js[0].c);

const [j] = await conn.query("SELECT COUNT(*) c FROM judgment WHERE source_type='ai_auto'");
console.log('judgment (ai_auto) 记录数:', j[0].c);

const [dimCheck] = await conn.query("SELECT dimension, COUNT(*) c FROM judgment_score WHERE judgment_id LIKE 'ai-eval:%' GROUP BY dimension ORDER BY c DESC LIMIT 15");
console.log('维度分布:', dimCheck);

conn.release();
await pool.end();
