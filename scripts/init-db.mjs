import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const root = process.cwd();
const conn = await mysql.createConnection({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'eval_user',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'ai_eval_hub',
  multipleStatements: true,
  charset: 'utf8mb4',
});

try {
  const schema = fs.readFileSync(path.join(root, 'db', 'schema.sql'), 'utf8');
  await conn.query(schema);
  console.log('schema ok');

  const seed = JSON.parse(fs.readFileSync(path.join(root, 'data', 'seed.json'), 'utf8'));
  for (const s of seed.subjects) {
    await conn.execute(
      'INSERT IGNORE INTO subject (id,type,name,vendor,version,tagline,description,logo_text,accent,tags,website) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [s.id, s.type, s.name, s.vendor, s.version, s.tagline, s.description, s.logo_text, s.accent, JSON.stringify(s.tags), s.website]
    );
  }
  for (const d of seed.datasets) {
    await conn.execute(
      'INSERT IGNORE INTO dataset (id,name,subject_type,version,description) VALUES (?,?,?,?,?)',
      [d.id, d.name, d.subject_type, d.version, d.description]
    );
  }
  for (const i of seed.dataset_items) {
    await conn.execute(
      'INSERT IGNORE INTO dataset_item (id,dataset_id,dataset_version,title,prompt,reference_answer,rubric_notes,dimensions,difficulty) VALUES (?,?,?,?,?,?,?,?,?)',
      [i.id, i.dataset_id, i.dataset_version, i.title, i.prompt, i.reference_answer, i.rubric_notes, JSON.stringify(i.dimensions), i.difficulty]
    );
  }
  for (const r of seed.runs) {
    await conn.execute(
      'INSERT IGNORE INTO eval_run (id,subject_id,dataset_id,dataset_version,rubric_version,source_type,status,config_snapshot,note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [r.id, r.subject_id, r.dataset_id, r.dataset_version, r.rubric_version, r.source_type, r.status, JSON.stringify(r.config_snapshot), r.note, r.created_at]
    );
  }
  for (const r of seed.run_items) {
    await conn.execute(
      'INSERT IGNORE INTO run_item (id,run_id,dataset_item_id,output_text,trace_url,latency_ms,prompt_tokens,completion_tokens,cost_cny,error_message,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [r.id, r.run_id, r.dataset_item_id, r.output_text, r.trace_url, r.latency_ms, r.prompt_tokens, r.completion_tokens, r.cost_cny, r.error_message, r.created_at]
    );
  }
  for (const j of seed.judgments) {
    await conn.execute(
      'INSERT IGNORE INTO judgment (id,run_item_id,subject_id,dataset_item_id,source_type,judge_id,judge_name,total_score,rationale,evidence_url,confidence,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      [j.id, j.run_item_id, j.subject_id, j.dataset_item_id, j.source_type, j.judge_id, j.judge_name, j.total_score, j.rationale, j.evidence_url, j.confidence, j.created_at]
    );
    for (const s of j.scores) {
      await conn.execute(
        'INSERT IGNORE INTO judgment_score (judgment_id,dimension,score,weight) VALUES (?,?,?,?)',
        [j.id, s.dimension, s.score, s.weight]
      );
    }
  }
  for (const t of seed.review_tasks) {
    await conn.execute(
      'INSERT IGNORE INTO review_task (id,dataset_item_id,left_run_item_id,right_run_item_id,status,reviewer,winner,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [t.id, t.dataset_item_id, t.left_run_item_id, t.right_run_item_id, t.status, t.reviewer, t.winner, t.note, t.created_at, t.updated_at]
    );
  }
  const { randomBytes, scryptSync } = await import('node:crypto');
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync('admin123456', salt, 64).toString('hex');
  await conn.execute(
    'INSERT IGNORE INTO app_user (id,phone,nickname,password_hash,role) VALUES (?,?,?,?,?)',
    ['u-builtin-admin', '13800000000', 'admin', `${salt}:${hash}`, 'admin']
  );
  console.log('seed import ok, builtin admin ready');
} finally {
  await conn.end();
}
