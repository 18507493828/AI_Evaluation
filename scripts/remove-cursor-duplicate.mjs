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
const cursorId = 'agent-cursor';

const [cursorJudgments] = await conn.query("SELECT id FROM judgment WHERE subject_id=?", [cursorId]);
const jIds = cursorJudgments.map(j => j.id);
if (jIds.length) {
  await conn.query("DELETE FROM judgment_score WHERE judgment_id IN (?)", [jIds]);
  console.log(`Deleted judgment_score for ${jIds.length} judgments`);
}

const [delJ] = await conn.query("DELETE FROM judgment WHERE subject_id=?", [cursorId]);
console.log(`Deleted ${delJ.affectedRows} judgments`);

const [cursorRuns] = await conn.query("SELECT id FROM eval_run WHERE subject_id=?", [cursorId]);
const rIds = cursorRuns.map(r => r.id);
if (rIds.length) {
  await conn.query("DELETE FROM run_item WHERE run_id IN (?)", [rIds]);
  console.log(`Deleted run_items for ${rIds.length} runs`);
}

const [delR] = await conn.query("DELETE FROM eval_run WHERE subject_id=?", [cursorId]);
console.log(`Deleted ${delR.affectedRows} eval_runs`);

const [delDr] = await conn.query("DELETE FROM dimension_review WHERE subject_id=?", [cursorId]);
console.log(`Deleted ${delDr.affectedRows} dimension_reviews`);

const [delS] = await conn.query("DELETE FROM subject WHERE id=?", [cursorId]);
console.log(`Deleted subject: ${delS.affectedRows}`);

const [remain] = await conn.query("SELECT COUNT(*) c FROM subject WHERE id=?", [cursorId]);
console.log(`\nVerification: agent-cursor remaining = ${remain[0].c}`);

const [counts] = await conn.query('SELECT type, COUNT(*) c FROM subject GROUP BY type ORDER BY type');
console.log('\nFinal counts:');
for (const c of counts) console.log(`  ${c.type}: ${c.c}`);

const [jStats] = await conn.query("SELECT source_type, COUNT(*) c FROM judgment GROUP BY source_type");
console.log('\nJudgment counts:');
for (const s of jStats) console.log(`  ${s.source_type}: ${s.c}`);

conn.release();
await pool.end();
