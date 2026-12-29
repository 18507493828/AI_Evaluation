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

const toDelete = [
  { id: 'agent-marscode', reason: '已更名为 TRAE' },
  { id: 'agent-comate', reason: '已并入百度搭子 DuMate' },
  { id: 'agent-miaoda', reason: '已并入百度搭子 DuMate' },
];

for (const { id, reason } of toDelete) {
  console.log(`\n=== 删除 ${id}（${reason}）===`);

  // judgment_score
  const [js] = await conn.query("SELECT id FROM judgment WHERE subject_id=?", [id]);
  const jIds = js.map(j => j.id);
  if (jIds.length) {
    await conn.query("DELETE FROM judgment_score WHERE judgment_id IN (?)", [jIds]);
    console.log(`  删除 ${jIds.length} 组 judgment_score`);
  }

  // judgments
  const [dj] = await conn.query("DELETE FROM judgment WHERE subject_id=?", [id]);
  console.log(`  删除 ${dj.affectedRows} 条 judgment`);

  // run_items
  const [runs] = await conn.query("SELECT id FROM eval_run WHERE subject_id=?", [id]);
  const rIds = runs.map(r => r.id);
  if (rIds.length) {
    await conn.query("DELETE FROM run_item WHERE run_id IN (?)", [rIds]);
    console.log(`  删除 ${rIds.length} 组 run_item`);
  }

  // eval_runs
  const [dr] = await conn.query("DELETE FROM eval_run WHERE subject_id=?", [id]);
  console.log(`  删除 ${dr.affectedRows} 条 eval_run`);

  // dimension_review
  const [ddr] = await conn.query("DELETE FROM dimension_review WHERE subject_id=?", [id]);
  console.log(`  删除 ${ddr.affectedRows} 条 dimension_review`);

  // subject
  const [ds] = await conn.query("DELETE FROM subject WHERE id=?", [id]);
  console.log(`  删除 subject: ${ds.affectedRows}`);
}

// Final counts
console.log('\n========== 最终统计 ==========');
const [counts] = await conn.query('SELECT type, COUNT(*) c FROM subject GROUP BY type ORDER BY type');
for (const c of counts) console.log(`  ${c.type}: ${c.c}`);
console.log(`  总计: ${counts.reduce((a, c) => a + c.c, 0)}`);

const [jStats] = await conn.query("SELECT source_type, COUNT(*) c FROM judgment GROUP BY source_type");
console.log('\n评测数据:');
for (const s of jStats) console.log(`  ${s.source_type}: ${s.c}`);

conn.release();
await pool.end();
