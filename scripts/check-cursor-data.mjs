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

const [cursorJ] = await conn.query("SELECT COUNT(*) c FROM judgment WHERE subject_id='agent-cursor'");
console.log('agent-cursor judgments:', cursorJ[0].c);

const [cursorDr] = await conn.query("SELECT COUNT(*) c FROM dimension_review WHERE subject_id='agent-cursor'");
console.log('agent-cursor dimension_reviews:', cursorDr[0].c);

const [cursorRuns] = await conn.query("SELECT COUNT(*) c FROM eval_run WHERE subject_id='agent-cursor'");
console.log('agent-cursor eval_runs:', cursorRuns[0].c);

const [grokJ] = await conn.query("SELECT COUNT(*) c FROM judgment WHERE subject_id='agent-grok-build'");
console.log('\nagent-grok-build judgments:', grokJ[0].c);

const [grokDr] = await conn.query("SELECT COUNT(*) c FROM dimension_review WHERE subject_id='agent-grok-build'");
console.log('agent-grok-build dimension_reviews:', grokDr[0].c);

const [grokRuns] = await conn.query("SELECT COUNT(*) c FROM eval_run WHERE subject_id='agent-grok-build'");
console.log('agent-grok-build eval_runs:', grokRuns[0].c);

const [grokInfo] = await conn.query("SELECT * FROM subject WHERE id='agent-grok-build'");
console.log('\nagent-grok-build info:', JSON.stringify(grokInfo[0], null, 2));

// Check for potential duplicates - name containment or same vendor similar name
const [similar] = await conn.query(`
  SELECT a.id as id1, a.name as name1, a.vendor as vendor1, a.type,
         b.id as id2, b.name as name2, b.vendor as vendor2
  FROM subject a
  JOIN subject b ON a.id < b.id AND a.type = b.type
  WHERE (a.name LIKE CONCAT('%', b.name, '%') OR b.name LIKE CONCAT('%', a.name, '%'))
     OR (a.vendor = b.vendor AND SOUNDEX(a.name) = SOUNDEX(b.name))
`);
console.log('\n=== 潜在重复对象 ===');
for (const s of similar) {
  console.log(`  [${s.type}] ${s.name1} (${s.vendor1}) vs ${s.name2} (${s.vendor2})`);
}

conn.release();
await pool.end();
