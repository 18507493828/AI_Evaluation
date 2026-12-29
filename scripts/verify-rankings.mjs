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

for (const type of ['llm', 'agent', 'tool']) {
  console.log(`\n=== ${type.toUpperCase()} Top 15 ===`);
  const [rows] = await conn.query(`
    SELECT s.name, MAX(j.total_score) as best_score
    FROM judgment j JOIN subject s ON s.id = j.subject_id
    WHERE s.type = ? AND j.source_type = 'ai_auto'
    GROUP BY s.id, s.name
    ORDER BY best_score DESC
    LIMIT 15
  `, [type]);
  rows.forEach((r, i) => console.log(`  ${i+1}. ${r.name}: ${r.best_score}`));
}

conn.release();
await pool.end();
