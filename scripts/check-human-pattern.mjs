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

const [stats] = await conn.query(`
  SELECT s.type, COUNT(DISTINCT j.subject_id) subjects, COUNT(*) judgments,
         ROUND(COUNT(*)/COUNT(DISTINCT j.subject_id), 1) avg_per_subj
  FROM judgment j JOIN subject s ON s.id = j.subject_id
  WHERE j.source_type='human'
  GROUP BY s.type
`);
console.log('=== 人工评测统计 (按赛道) ===');
console.log(stats);

const [judges] = await conn.query("SELECT DISTINCT judge_name FROM judgment WHERE source_type='human' ORDER BY judge_name");
console.log('\n=== 人工评测裁判名单 ===');
console.log(judges.map(j => j.judge_name).join(', '));

const [runCols] = await conn.query("DESCRIBE eval_run");
console.log('\n=== eval_run 表结构 ===');
console.log(runCols.map(c => `${c.Field}(${c.Type})`).join(', '));

const [riCols] = await conn.query("DESCRIBE run_item");
console.log('\n=== run_item 表结构 ===');
console.log(riCols.map(c => `${c.Field}(${c.Type})`).join(', '));

const [riSample] = await conn.query("SELECT * FROM run_item LIMIT 3");
console.log('\n=== run_item 样本 ===');
console.log(JSON.stringify(riSample, null, 2));

const [chain] = await conn.query(`
  SELECT r.id run_id, r.subject_id, ri.id run_item_id, j.id judgment_id, j.source_type,
         j.total_score, js.dimension, js.score, js.weight
  FROM eval_run r
  JOIN run_item ri ON ri.run_id = r.id
  JOIN judgment j ON j.run_item_id = ri.id
  LEFT JOIN judgment_score js ON js.judgment_id = j.id
  WHERE r.subject_id = 'llm-gpt-6-3-astra' AND j.source_type = 'human'
  LIMIT 10
`);
console.log('\n=== 样本链路 (gpt-6-3-astra human) ===');
console.log(JSON.stringify(chain, null, 2));

const [drStats] = await conn.query(`
  SELECT s.type, COUNT(DISTINCT dr.subject_id) subjects, COUNT(*) reviews,
         ROUND(COUNT(*)/COUNT(DISTINCT dr.subject_id), 1) avg_dims
  FROM dimension_review dr JOIN subject s ON s.id = dr.subject_id
  GROUP BY s.type
`);
console.log('\n=== dimension_review 统计 (按赛道) ===');
console.log(drStats);

const [drDims] = await conn.query(`
  SELECT s.type, dr.dimension, COUNT(*) c
  FROM dimension_review dr JOIN subject s ON s.id = dr.subject_id
  GROUP BY s.type, dr.dimension
  ORDER BY s.type, c DESC
`);
console.log('\n=== dimension_review 维度分布 ===');
console.log(drDims);

conn.release();
await pool.end();
