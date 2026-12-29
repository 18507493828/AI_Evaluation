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

console.log('=== LLM 全部排名 (校准后) ===');
const [rows] = await conn.query(`
  SELECT s.name, MAX(j.total_score) as score
  FROM judgment j JOIN subject s ON s.id = j.subject_id
  WHERE s.type = 'llm' AND j.source_type = 'ai_auto'
  GROUP BY s.id, s.name
  ORDER BY score DESC
`);
const watchList = ['DeepSeek R1','DeepSeek V3','GPT-5.5 Pro','GPT-5.6 Sol','GPT-5.6 Terra','Claude Opus 4.5','Qwen3 Max','GLM 5.1','Kimi K2'];
rows.forEach((r, i) => {
  const flag = watchList.includes(r.name) ? ' <<<' : '';
  console.log(`  ${String(i+1).padStart(2)}. ${r.name}: ${r.score}${flag}`);
});

conn.release();
await pool.end();
