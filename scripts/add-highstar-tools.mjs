import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const env = Object.fromEntries(
  fs.readFileSync(path.join(root, '.env.local'), 'utf8')
    .split('\n')
    .filter((line) => line.includes('=') && !line.trim().startsWith('#'))
    .map((line) => {
      const i = line.indexOf('=');
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    })
);
const plan = JSON.parse(fs.readFileSync(path.join(root, 'scripts/data/highstar-tools.json'), 'utf8'));
const DATE = plan.generated_at;
const ANCHOR = plan.anchor;
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const fmt = (n) => Number(n).toLocaleString('en-US');

const conn = await mysql.createConnection({
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
});

let inserted = 0;
let judgments = 0;
const createdAt = `${DATE} 05:00:00.000`;
for (const s of plan.tools) {
  const [exists] = await conn.query('SELECT id FROM subject WHERE id=? LIMIT 1', [s.id]);
  if (!exists.length) {
    await conn.query(
      `INSERT INTO subject (id,type,name,vendor,version,tagline,description,logo_text,accent,tags,website,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,NOW(3))`,
      [s.id, s.type, s.name, s.vendor, s.version, s.tagline, s.description, s.logo_text, s.accent,
        JSON.stringify(s.tags || []), s.website]
    );
    inserted += 1;
  }
  const total = round1((s.gh.stars / ANCHOR) * 100);
  const rationale = `GitHub 公开指标（${DATE} 实时抓取）：Stars ${fmt(s.gh.stars)} · Forks ${fmt(s.gh.forks)} · Open Issues ${fmt(s.gh.issues)} · 最近提交 ${s.gh.pushed_at} · 主语言 ${s.gh.language || '多语言'} · 许可 ${s.gh.license}。Stars 相对分值 = ${fmt(s.gh.stars)} / ${fmt(ANCHOR)} × 100 = ${total}。`;
  const runId = `run-github-public-metrics-${s.id}`;
  const riId = `ri-github-public-metrics-${s.id}`;
  const jId = `j-github-public-metrics-${s.id}`;
  await conn.query(
    `INSERT INTO eval_run (id,subject_id,dataset_id,dataset_version,rubric_version,source_type,status,config_snapshot,note,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE config_snapshot=VALUES(config_snapshot), created_at=VALUES(created_at)`,
    [runId, s.id, 'ds-tool', 'v1.0', 'v1', 'public', 'completed',
      JSON.stringify({ source: 'GitHub 公开仓库指标', read_date: DATE }), '公开数据引用', createdAt]
  );
  await conn.query(
    `INSERT INTO run_item (id,run_id,dataset_item_id,output_text,latency_ms,prompt_tokens,completion_tokens,cost_cny,error_message,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE created_at=VALUES(created_at)`,
    [riId, runId, 'item-tool-1', '', 0, 0, 0, 0, '', createdAt]
  );
  await conn.query(
    `INSERT INTO judgment (id,run_item_id,subject_id,dataset_item_id,source_type,judge_id,judge_name,total_score,rationale,evidence_url,confidence,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE total_score=VALUES(total_score), rationale=VALUES(rationale), evidence_url=VALUES(evidence_url), created_at=VALUES(created_at)`,
    [jId, riId, s.id, 'item-tool-1', 'public', 'github-public-metrics', 'GitHub 公开仓库指标',
      total, rationale, s.website, null, createdAt]
  );
  await conn.query('DELETE FROM judgment_score WHERE judgment_id=?', [jId]);
  await conn.query('INSERT INTO judgment_score (judgment_id,dimension,score,weight) VALUES (?,?,?,?)', [jId, 'github_stars_k', round2(s.gh.stars / 1000), 0]);
  await conn.query('INSERT INTO judgment_score (judgment_id,dimension,score,weight) VALUES (?,?,?,?)', [jId, 'github_forks_k', round2(s.gh.forks / 1000), 0]);
  judgments += 1;
}
console.log(JSON.stringify({ subjectsInserted: inserted, publicJudgments: judgments, total: plan.tools.length }));
await conn.end();
