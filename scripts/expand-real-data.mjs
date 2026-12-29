import fs from 'node:fs';
import crypto from 'node:crypto';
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
const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [k, v = 'true'] = arg.replace(/^--/, '').split('=');
  return [k, v];
}));
const plan = JSON.parse(fs.readFileSync(path.join(root, 'scripts/data/expand-plan.json'), 'utf8'));
const DATE = plan.generated_at;
const JUDGE_ID = `model-eval:${env.JUDGE_MODEL}`;
const JUDGE_NAME = `模型测评 · ${env.JUDGE_MODEL}`;
const DIMENSIONS = {
  llm: [['accuracy', 0.28], ['reasoning', 0.22], ['coding', 0.20], ['instruction', 0.17], ['chinese', 0.13]],
  agent: [['completion', 0.30], ['efficiency', 0.20], ['tool_use', 0.22], ['robustness', 0.16], ['cost', 0.12]],
  tool: [['coverage', 0.24], ['quality', 0.26], ['usability', 0.20], ['stability', 0.18], ['ecosystem', 0.12]],
};
const DATASET = {
  llm: { datasetId: 'ds-llm', version: 'v5.1.1', rubric: 'v5.1.1', itemId: 'item-llm-1' },
  agent: { datasetId: 'ds-agent', version: 'v1.0', rubric: 'v1', itemId: 'item-agent-1' },
  tool: { datasetId: 'ds-tool', version: 'v1.0', rubric: 'v1', itemId: 'item-tool-1' },
};
const CONCURRENCY = Number(args.concurrency || 6);

const conn = await mysql.createConnection({
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
});

const fmt = (n) => Number(n).toLocaleString('en-US');
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;

async function subjectExists(id) {
  const [rows] = await conn.query('SELECT id FROM subject WHERE id=? LIMIT 1', [id]);
  return rows.length > 0;
}

async function insertSubject(s) {
  if (await subjectExists(s.id)) return false;
  await conn.query(
    `INSERT INTO subject (id,type,name,vendor,version,tagline,description,logo_text,accent,tags,website,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,NOW(3))`,
    [s.id, s.type, s.name, s.vendor, s.version, s.tagline, s.description, s.logo_text, s.accent,
      JSON.stringify(s.tags || []), s.website]
  );
  return true;
}

async function insertPublicJudgment(subject, payload, createdAt) {
  const ds = DATASET[subject.type];
  const runId = `run-${payload.judge_id}-${subject.id}`;
  const riId = `ri-${payload.judge_id}-${subject.id}`;
  const jId = `j-${payload.judge_id}-${subject.id}`;
  const sourceLabel = payload.judge_id.startsWith('aa-')
    ? 'Artificial Analysis Intelligence Index v5.1.1'
    : payload.judge_id.startsWith('terminal-bench')
      ? 'Terminal-Bench 4.1 官方验证榜'
      : 'GitHub 公开仓库指标';
  await conn.query(
    `INSERT INTO eval_run (id,subject_id,dataset_id,dataset_version,rubric_version,source_type,status,config_snapshot,note,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE config_snapshot=VALUES(config_snapshot), created_at=VALUES(created_at)`,
    [runId, subject.id, ds.datasetId, ds.version, ds.rubric, 'public', 'completed',
      JSON.stringify({ source: sourceLabel, read_date: DATE }), '公开数据引用', createdAt]
  );
  await conn.query(
    `INSERT INTO run_item (id,run_id,dataset_item_id,output_text,latency_ms,prompt_tokens,completion_tokens,cost_cny,error_message,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE created_at=VALUES(created_at)`,
    [riId, runId, ds.itemId, '', 0, 0, 0, 0, '', createdAt]
  );
  await conn.query(
    `INSERT INTO judgment (id,run_item_id,subject_id,dataset_item_id,source_type,judge_id,judge_name,total_score,rationale,evidence_url,confidence,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE total_score=VALUES(total_score), rationale=VALUES(rationale), evidence_url=VALUES(evidence_url), created_at=VALUES(created_at)`,
    [jId, riId, subject.id, ds.itemId, 'public', payload.judge_id, payload.judge_name,
      payload.total_score, payload.rationale, payload.evidence_url, null, createdAt]
  );
  await conn.query('DELETE FROM judgment_score WHERE judgment_id=?', [jId]);
  for (const sc of payload.scores || []) {
    await conn.query(
      'INSERT INTO judgment_score (judgment_id,dimension,score,weight) VALUES (?,?,?,?)',
      [jId, sc.dimension, sc.score, sc.weight]
    );
  }
  return jId;
}

// ---------- 1. 写入新增对象 ----------
const newSubjects = [
  ...plan.llm_aa.map((x) => x.subject),
  ...plan.llm_or,
  ...plan.agents.map((x) => x.subject),
  ...plan.tools.map((x) => x.subject),
];
let inserted = 0;
for (const s of newSubjects) {
  if (await insertSubject(s)) inserted += 1;
}
console.log(`subjects inserted: ${inserted}/${newSubjects.length}`);

// ---------- 2. 公开数据判分：AA 新增大模型 & Terminal-Bench 新 Agent ----------
let publicInserted = 0;
for (const x of plan.llm_aa) {
  await insertPublicJudgment(x.subject, x.public, `${DATE} 10:00:00.000`);
  publicInserted += 1;
}
for (const x of plan.agents) {
  if (!x.public) continue;
  await insertPublicJudgment(x.subject, x.public, `${DATE} 10:00:00.000`);
  publicInserted += 1;
}

// ---------- 3. GitHub 仓库指标刷新（全部 46 个开源工具统一口径） ----------
const anchor = Math.max(...plan.github_refresh.map((g) => g.stars));
let githubCount = 0;
for (const g of plan.github_refresh) {
  const total = round1((g.stars / anchor) * 100);
  const rationale = `GitHub 公开指标（${DATE} 实时抓取）：Stars ${fmt(g.stars)} · Forks ${fmt(g.forks)} · Open Issues ${fmt(g.issues)} · 最近提交 ${g.pushed_at} · 主语言 ${g.language} · 许可 ${g.license}。Stars 相对分值 = ${fmt(g.stars)} / ${fmt(anchor)} × 100 = ${total}。`;
  const createdAt = `${DATE} 10:00:00.000`;
  const subject = await conn.query('SELECT id,type FROM subject WHERE id=?', [g.subject_id]).then(([r]) => r[0]);
  if (!subject) {
    console.log('SKIP github missing subject', g.subject_id);
    continue;
  }
  const judgeId = 'github-public-metrics';
  await insertPublicJudgment(
    subject,
    {
      judge_id: judgeId,
      judge_name: 'GitHub 公开仓库指标',
      total_score: total,
      rationale,
      evidence_url: g.url,
      scores: [
        { dimension: 'github_stars_k', score: round2(g.stars / 1000), weight: 0 },
        { dimension: 'github_forks_k', score: round2(g.forks / 1000), weight: 0 },
      ],
    },
    createdAt
  );
  githubCount += 1;
}
console.log(`public judgments written: ${publicInserted} (AA/TBench) + ${githubCount} (GitHub, anchor=${anchor})`);

if (args['skip-judge'] === 'true') {
  await conn.end();
  console.log('skip judge, done');
  process.exit(0);
}

// ---------- 4. 裁判模型 AI 测评（新增对象） ----------
function parseJson(content) {
  const text = String(content || '').trim();
  try { return JSON.parse(text); } catch {}
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
  throw new Error('模型未返回有效 JSON');
}

async function chat(messages) {
  const started = Date.now();
  const response = await fetch(`${env.JUDGE_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.JUDGE_API_KEY}` },
    body: JSON.stringify({ model: env.JUDGE_MODEL, messages, temperature: 0.2 }),
    signal: AbortSignal.timeout(180000),
  });
  if (!response.ok) throw new Error(`模型接口 HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  const data = await response.json();
  return {
    content: data.choices?.[0]?.message?.content || '',
    latency: Date.now() - started,
    promptTokens: Number(data.usage?.prompt_tokens || 0),
    completionTokens: Number(data.usage?.completion_tokens || 0),
  };
}

async function withRetry(fn, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try { return await fn(); } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw lastErr;
}

const [datasetItems] = await conn.query(
  `SELECT i.id, i.dataset_id, i.dataset_version, i.title, i.prompt, i.reference_answer, i.rubric_notes, i.difficulty
   FROM dataset_item i JOIN dataset d ON d.id=i.dataset_id ORDER BY i.id`
);
const itemsByType = { llm: [], agent: [], tool: [] };
for (const it of datasetItems) {
  if (it.dataset_id === 'ds-llm') itemsByType.llm.push(it);
  else if (it.dataset_id === 'ds-agent') itemsByType.agent.push(it);
  else if (it.dataset_id === 'ds-tool') itemsByType.tool.push(it);
}
const [preExistingRows] = await conn.query("SELECT id FROM subject WHERE created_at < ?", [`${DATE} 00:00:00`]);
const preExisting = new Set(preExistingRows.map((r) => r.id));
const judgeSubjects = newSubjects.filter((s) => !preExisting.has(s.id));
console.log(`judge subjects: ${judgeSubjects.length} (skipped pre-existing: ${newSubjects.length - judgeSubjects.length})`);
const tasks = [];
for (const s of judgeSubjects) {
  for (const item of itemsByType[s.type]) tasks.push({ subject: s, item });
}
console.log(`judge tasks: ${tasks.length} across ${judgeSubjects.length} subjects`);

const resultsBySubject = new Map();
let cursor = 0;
let done = 0;
async function runTask(task) {
  const { subject, item } = task;
  const dims = DIMENSIONS[subject.type];
  return withRetry(async () => {
    const result = await chat([
      {
        role: 'system',
        content: '你是 AI 产品测评裁判。根据产品公开能力、定位、技术特点和给定题目，给出具体测评反馈。只输出 JSON：' +
          '{"scores":{"维度key":0到100的数字},"rationale":"120字以内的具体评价，指出优势、不足和判断依据",' +
          '"evidence":"公开资料、产品能力或题目要求等判断依据"}。没有该题的原始输出不等于产品能力为0；请结合产品公开能力给出暂定分数，' +
          '并在 rationale 中说明这是基于公开能力的判断。不要因缺少单题输出而把所有维度评为0；信息不足时给出30到50的暂定分并说明限制。' +
          '不要编造不存在的产品、功能或测试结果。',
      },
      {
        role: 'user',
        content: `产品：${subject.name}\n厂商：${subject.vendor}\n版本：${subject.version || '未标注'}\n定位：${subject.tagline || subject.description}\n` +
          `简介：${subject.description}\n题目：${item.title}\n${item.prompt}\n参考要点：${item.reference_answer || '无'}\n` +
          `评分说明：${item.rubric_notes || '无'}\n难度：${item.difficulty}\n评分维度及权重：${dims.map(([k, w]) => `${k} ${Math.round(w * 100)}%`).join('、')}`,
      },
    ]);
    const parsed = parseJson(result.content);
    const scores = dims.map(([dimension, weight]) => ({
      dimension,
      weight,
      score: Math.max(0, Math.min(100, Number(parsed.scores?.[dimension] ?? 0))),
    }));
    if (scores.some((s) => !Number.isFinite(s.score) || (s.score === 0 && parsed.scores?.[s.dimension] == null))) {
      throw new Error('模型返回的维度分数不完整');
    }
    const total = Number((scores.reduce((sum, s) => sum + s.score * s.weight, 0)).toFixed(2));
    return {
      subject, item, scores, total,
      rationale: String(parsed.rationale || '模型未给出评价').slice(0, 1000),
      evidence: String(parsed.evidence || '').slice(0, 500),
      content: String(result.content || ''),
      latency: result.latency, promptTokens: result.promptTokens, completionTokens: result.completionTokens,
    };
  });
}
async function worker() {
  while (cursor < tasks.length) {
    const idx = cursor;
    cursor += 1;
    const task = tasks[idx];
    try {
      const out = await runTask(task);
      if (!resultsBySubject.has(task.subject.id)) resultsBySubject.set(task.subject.id, []);
      resultsBySubject.get(task.subject.id).push(out);
      done += 1;
      if (done % 10 === 0) console.log(`judge progress ${done}/${tasks.length}`);
    } catch (e) {
      console.error(`FAIL ${task.subject.name} / ${task.item.title}: ${e.message}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

// ---------- 5. 写入 AI 判分（整主题完整才写入） ----------
let aiJudgments = 0;
let aiSubjects = 0;
for (const s of judgeSubjects) {
  const outs = resultsBySubject.get(s.id) || [];
  const need = itemsByType[s.type].length;
  if (outs.length < need) {
    console.log(`INCOMPLETE ${s.name}: ${outs.length}/${need}`);
    continue;
  }
  await conn.query(
    `DELETE js FROM judgment_score js JOIN judgment j ON j.id=js.judgment_id WHERE j.subject_id=? AND j.judge_id=?`,
    [s.id, JUDGE_ID]
  );
  await conn.query(
    `DELETE ri FROM run_item ri JOIN judgment j ON j.run_item_id=ri.id WHERE j.subject_id=? AND j.judge_id=?`,
    [s.id, JUDGE_ID]
  );
  await conn.query('DELETE FROM judgment WHERE subject_id=? AND judge_id=?', [s.id, JUDGE_ID]);
  await conn.query(
    'DELETE er FROM eval_run er LEFT JOIN judgment j ON j.subject_id=er.subject_id WHERE er.subject_id=? AND er.note=? AND j.id IS NULL',
    [s.id, JUDGE_NAME]
  );
  for (const out of outs) {
    const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const runId = `run-model-${stamp}`;
    const runItemId = `ri-model-${stamp}`;
    const judgmentId = `j-model-${stamp}`;
    const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 23);
    await conn.query(
      `INSERT INTO eval_run (id,subject_id,dataset_id,dataset_version,rubric_version,source_type,status,config_snapshot,note,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [runId, s.id, out.item.dataset_id, out.item.dataset_version, 'v1', 'ai_auto', 'completed',
        JSON.stringify({ mode: 'model-feedback', model: env.JUDGE_MODEL }), JUDGE_NAME, createdAt]
    );
    await conn.query(
      `INSERT INTO run_item (id,run_id,dataset_item_id,output_text,latency_ms,prompt_tokens,completion_tokens,cost_cny,error_message,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [runItemId, runId, out.item.id, out.content, out.latency, out.promptTokens, out.completionTokens, 0, '', createdAt]
    );
    await conn.query(
      `INSERT INTO judgment (id,run_item_id,subject_id,dataset_item_id,source_type,judge_id,judge_name,total_score,rationale,evidence_url,confidence,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [judgmentId, runItemId, s.id, out.item.id, 'ai_auto', JUDGE_ID, JUDGE_NAME, out.total, out.rationale, out.evidence, 0.85, createdAt]
    );
    for (const sc of out.scores) {
      await conn.query('INSERT INTO judgment_score (judgment_id,dimension,score,weight) VALUES (?,?,?,?)',
        [judgmentId, sc.dimension, sc.score, sc.weight]);
    }
    aiJudgments += 1;
  }
  aiSubjects += 1;
}

console.log(JSON.stringify({ subjectsInserted: inserted, publicJudgments: publicInserted + githubCount, aiSubjects, aiJudgments }));
await conn.end();
