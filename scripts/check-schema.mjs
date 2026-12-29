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

// dimension_review schema
const [drCols] = await conn.query("DESCRIBE dimension_review");
console.log('=== dimension_review 表结构 ===');
console.log(drCols.map(c => `${c.Field}(${c.Type})`).join(', '));

// Sample dimension_review
const [drSample] = await conn.query("SELECT * FROM dimension_review LIMIT 3");
console.log('\n=== dimension_review 样本 ===');
console.log(JSON.stringify(drSample, null, 2));

// judgment table columns for human
const [jCols] = await conn.query("DESCRIBE judgment");
console.log('\n=== judgment 表结构 ===');
console.log(jCols.map(c => `${c.Field}(${c.Type})`).join(', '));

// Sample human judgment
const [hjSample] = await conn.query("SELECT * FROM judgment WHERE source_type='human' LIMIT 2");
console.log('\n=== 人工评测样本 ===');
console.log(JSON.stringify(hjSample, null, 2));

// judgment_score sample
const [jsSample] = await conn.query("SELECT * FROM judgment_score LIMIT 5");
console.log('\n=== judgment_score 样本 ===');
console.log(JSON.stringify(jsSample, null, 2));

// eval_run table - check for existing runs
const [runs] = await conn.query("SELECT id, subject_id, status FROM eval_run LIMIT 5");
console.log('\n=== eval_run 样本 ===');
console.log(JSON.stringify(runs, null, 2));

conn.release();
await pool.end();
