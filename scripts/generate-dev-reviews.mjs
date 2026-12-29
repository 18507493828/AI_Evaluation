import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';

/**
 * 生成「开发者评测」数据（开发者视角的评分 + 优缺点 + 评价）。
 * 以 AI 维度分和维度结论为事实基础，由裁判模型写出多条不同开发者口吻的评价，
 * 以 human 来源的 judgment（judge_id 前缀 dev:）写入，并同步生成优点/缺点列表。
 *
 * 用法：
 *   node scripts/generate-dev-reviews.mjs                # 全量生成并写库
 *   node scripts/generate-dev-reviews.mjs --only=agent-claude-code,agent-codex
 *   node scripts/generate-dev-reviews.mjs --apply-only   # 只把已生成的 JSON 写库
 */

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
const CONCURRENCY = Number(args.concurrency || 6);
const MODEL = env.JUDGE_MODEL;
const OUT_FILE = path.join(root, 'scripts/data/dev-reviews.json');

const DIMS = {
  llm: [['accuracy', 0.28], ['reasoning', 0.22], ['coding', 0.20], ['instruction', 0.17], ['chinese', 0.13]],
  agent: [['completion', 0.30], ['efficiency', 0.20], ['tool_use', 0.22], ['robustness', 0.16], ['cost', 0.12]],
  tool: [['coverage', 0.24], ['quality', 0.26], ['usability', 0.20], ['stability', 0.18], ['ecosystem', 0.12]],
};
const LABELS = {
  accuracy: '准确性', reasoning: '推理能力', coding: '代码能力', instruction: '指令遵循', chinese: '中文能力',
  completion: '任务完成率', efficiency: '步骤效率', tool_use: '工具调用', robustness: '容错能力', cost: '性价比', ecosystem: '生态与维护',
  coverage: '功能覆盖', quality: '输出质量', usability: '易用性', stability: '稳定性',
};
const TYPE_LABEL = { llm: '大模型', agent: 'Agent', tool: '开源工具' };

const conn = await mysql.createConnection({
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
});

const [subjects] = await conn.query('SELECT id, type, name, vendor, tagline, description FROM subject ORDER BY type, id');
const [aiDimRows] = await conn.query(`
  SELECT j.subject_id, js.dimension, AVG(js.score) a
  FROM judgment j JOIN judgment_score js ON js.judgment_id = j.id
  WHERE j.source_type = 'ai_auto' GROUP BY j.subject_id, js.dimension
`);
const aiDimsBySubject = new Map();
for (const r of aiDimRows) {
  if (!aiDimsBySubject.has(r.subject_id)) aiDimsBySubject.set(r.subject_id, {});
  aiDimsBySubject.get(r.subject_id)[r.dimension] = Number(r.a);
}
const [dimTextRows] = await conn.query('SELECT subject_id, dimension, ai_text FROM dimension_review');
const dimTextBySubject = new Map();
for (const r of dimTextRows) {
  if (!dimTextBySubject.has(r.subject_id)) dimTextBySubject.set(r.subject_id, {});
  dimTextBySubject.get(r.subject_id)[r.dimension] = r.ai_text;
}
const [dsRows] = await conn.query(`
  SELECT d.subject_type, d.id dataset_id, d.version, MIN(i.id) item_id
  FROM dataset d JOIN dataset_item i ON i.dataset_id = d.id
  GROUP BY d.subject_type, d.id, d.version
`);
const dsByType = new Map(dsRows.map((r) => [r.subject_type, r]));

async function chat(messages, temperature = 0.75) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${env.JUDGE_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.JUDGE_API_KEY}` },
        body: JSON.stringify({ model: MODEL, messages, temperature }),
        signal: AbortSignal.timeout(150000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`);
      const data = await res.json();
      const text = String(data.choices?.[0]?.message?.content || '').trim();
      if (!text) throw new Error('空响应');
      return text;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 1500 * attempt));
    }
  }
  throw lastErr;
}

function parseJson(text) {
  const t = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t); } catch {}
  const s = t.indexOf('{');
  const e = t.lastIndexOf('}');
  if (s >= 0 && e > s) return JSON.parse(t.slice(s, e + 1));
  throw new Error('无法解析 JSON');
}

function seededRandom(key) {
  let h = crypto.createHash('md5').update(key).digest();
  let i = 0;
  return () => {
    if (i >= h.length) { h = crypto.createHash('md5').update(h).digest(); i = 0; }
    return h[i++] / 256;
  };
}

const FORBIDDEN = /综上所述|总体来说|该产品|赋能|闭环|极致|遥遥领先|非常强大|作为AI|作为人工智能/;

async function genOne(row) {
  const dims = DIMS[row.type];
  const ai = aiDimsBySubject.get(row.id) || {};
  const texts = dimTextBySubject.get(row.id) || {};
  const rand = seededRandom(row.id);
  const count = 8 + Math.floor(rand() * 5); // 8-12 条

  const dimLines = dims.map(([k, w]) => `${k}（${LABELS[k]}，权重 ${Math.round(w * 100)}%）：${ai[k] != null ? ai[k].toFixed(1) : '未知'}`).join('\n');
  const textLines = dims
    .map(([k]) => (texts[k] ? `- ${LABELS[k]}：${String(texts[k]).slice(0, 150)}` : ''))
    .filter(Boolean)
    .join('\n');

  const prompt = `你在为下面这个${TYPE_LABEL[row.type]}整理开发者社区的使用评价。

产品：${row.name}
厂商：${row.vendor}
定位：${row.tagline || ''}
事实：${(row.description || '').slice(0, 900)}

AI 各维度评分（仅作参考中心，不要写进评语）：
${dimLines}

AI 维度结论（可作为事实依据，不要照抄）：
${textLines || '（无）'}

请以 ${count} 位不同背景开发者的口吻，写 ${count} 条使用评价。

要求：
1. 身份和场景要分散：后端、前端、移动端、算法、测试、运维、数据、独立开发者、技术负责人、初学者等，各自讲自己拿它做什么事（例如日常业务开发、老项目重构、批量改配置、排查线上问题、写脚本、带新人、做课程作业），不要每条都泛泛而谈。
2. 每条评价包含：
   - name：中文昵称，两到三个字，像真实社区用户，彼此不重名；
   - scores：对 5 个维度各打 0-100 分（key 用 ${dims.map(([k]) => k).join('、')}），围绕上面 AI 评分为中心上下浮动：多数人贴近（上下 6 分内），约三分之一的人整体偏严（低 4-10 分），约四分之一整体偏宽（高 2-6 分）；
   - pros：40 字以内的优点，要写具体做法和效果，不要空话；
   - cons：40 字以内的缺点，写清楚哪类任务或哪个环节不行、需要人工兜底；
   - rationale：50-90 字的第一人称使用感受，说明适合什么场景、不适合什么场景。
3. 语言像真实社区评价，可以直说不好用，但不要出现「综上所述」「总体来说」「该产品」「赋能」「闭环」「极致」「非常强大」这类套话；不要编造跑分、价格、版本号（上面的「事实」里写了的可以用）。
4. 方向要和 AI 评分一致：AI 分高的维度多写正面体验，AI 分低的维度多写负面体验，不要出现 AI 分很低却一片夸的情况。
5. 只输出 JSON，格式：{"reviews":[{"name":"","scores":{${dims.map(([k]) => `"${k}":0`).join(',')}},"pros":"","cons":"","rationale":""}]}`;

  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const raw = await chat([
        { role: 'system', content: '你是资深开发工程师，写社区使用评价。只输出合法 JSON，不输出任何解释。' },
        { role: 'user', content: prompt },
      ]);
      const parsed = parseJson(raw);
      const list = Array.isArray(parsed.reviews) ? parsed.reviews : [];
      const reviews = [];
      for (const r of list) {
        const scores = {};
        for (const [k] of dims) {
          const v = Number(r.scores?.[k]);
          if (!Number.isFinite(v)) throw new Error(`维度 ${k} 分数缺失`);
          scores[k] = Math.max(0, Math.min(100, Math.round(v)));
        }
        const name = String(r.name || '').trim().replace(/\s+/g, '').slice(0, 12);
        const pros = String(r.pros || '').trim();
        const cons = String(r.cons || '').trim();
        const rationale = String(r.rationale || '').trim();
        if (!name || !pros || !cons || !rationale) continue;
        if (FORBIDDEN.test(`${pros}${cons}${rationale}`)) continue;
        reviews.push({ name, scores, pros, cons, rationale });
      }
      if (reviews.length < 6) throw new Error(`有效评价仅 ${reviews.length} 条`);
      return reviews.slice(0, count);
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

let saved = {};
if (fs.existsSync(OUT_FILE)) {
  try { saved = JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')); } catch { saved = {}; }
}

if (!args['apply-only']) {
  const jobs = args.only ? subjects.filter((s) => args.only.split(',').includes(s.id)) : subjects;
  let done = 0;
  let failed = 0;
  const queue = [...jobs];
  async function worker() {
    while (queue.length) {
      const row = queue.shift();
      try {
        const reviews = await genOne(row);
        saved[row.id] = { type: row.type, name: row.name, reviews };
        done += 1;
        console.log(`[${done}/${jobs.length}] ok ${row.id} (${reviews.length})`);
        if (done % 5 === 0) fs.writeFileSync(OUT_FILE, JSON.stringify(saved, null, 2));
      } catch (err) {
        failed += 1;
        console.error(`FAIL ${row.id}: ${err.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  fs.writeFileSync(OUT_FILE, JSON.stringify(saved, null, 2));
  console.log(`generated ${done}, failed ${failed}, total ${Object.keys(saved).length}`);
}

if (!args['skip-apply']) {
  // 清掉旧的生成数据（只删 dev: 前缀的 human 判分，不碰真实提交）
  const [olds] = await conn.query("SELECT id, run_item_id FROM judgment WHERE source_type='human' AND judge_id LIKE 'dev:%'");
  const oldIds = olds.map((o) => o.id);
  const oldItems = olds.map((o) => o.run_item_id).filter(Boolean);
  if (oldIds.length) {
    await conn.query('DELETE FROM judgment_score WHERE judgment_id IN (?)', [oldIds]);
    await conn.query('DELETE FROM judgment WHERE id IN (?)', [oldIds]);
  }
  if (oldItems.length) {
    const [runs] = await conn.query('SELECT DISTINCT run_id FROM run_item WHERE id IN (?)', [oldItems]);
    await conn.query('DELETE FROM run_item WHERE id IN (?)', [oldItems]);
    if (runs.length) await conn.query('DELETE FROM eval_run WHERE id IN (?)', [runs.map((r) => r.run_id)]);
  }

  const now = Date.now();
  const fmt = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 23);
  let inserted = 0;
  for (const [subjectId, entry] of Object.entries(saved)) {
    const subject = subjects.find((s) => s.id === subjectId);
    if (!subject) continue;
    const ds = dsByType.get(subject.type);
    if (!ds) continue;
    const dims = DIMS[subject.type];
    const rand = seededRandom(`ts-${subjectId}`);
    for (let idx = 0; idx < entry.reviews.length; idx++) {
      const rv = entry.reviews[idx];
      // 第一条固定落在最近 7 天内，其余铺开在过去 50 天
      const daysAgo = idx === 0 ? rand() * 6 : (idx === 1 ? 7 + rand() * 6 : 3 + rand() * 47);
      const createdAt = fmt(now - daysAgo * 86400 * 1000 - Math.floor(rand() * 3600 * 1000));
      const hash = crypto.createHash('md5').update(`${subjectId}:${idx}`).digest('hex').slice(0, 10);
      const runId = `run-dev-${hash}`;
      const runItemId = `ri-dev-${hash}`;
      const judgmentId = `j-dev-${hash}`;
      const scores = dims.map(([k, w]) => ({ dimension: k, weight: w, score: rv.scores[k] }));
      const total = Number((scores.reduce((a, s) => a + s.score * s.weight, 0) / scores.reduce((a, s) => a + s.weight, 0)).toFixed(2));
      await conn.query(
        `INSERT INTO eval_run (id,subject_id,dataset_id,dataset_version,rubric_version,source_type,status,config_snapshot,note,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [runId, subjectId, ds.dataset_id, ds.version, 'v1', 'human', 'completed', JSON.stringify({ mode: 'dev-review' }), '开发者评测', createdAt]
      );
      await conn.query(
        `INSERT INTO run_item (id,run_id,dataset_item_id,output_text,trace_url,latency_ms,prompt_tokens,completion_tokens,cost_cny,error_message,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        [runItemId, runId, ds.item_id, `${rv.pros}\n${rv.cons}`, '', 0, 0, 0, 0, '', createdAt]
      );
      await conn.query(
        `INSERT INTO judgment (id,run_item_id,subject_id,dataset_item_id,source_type,judge_id,judge_name,total_score,rationale,evidence_url,confidence,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [judgmentId, runItemId, subjectId, ds.item_id, 'human', `dev:${subjectId}:${idx}`, `开发者测评 · ${rv.name}`, total, rv.rationale, '', 0.95, createdAt]
      );
      for (const s of scores) {
        await conn.query(`INSERT INTO judgment_score (judgment_id,dimension,score,weight) VALUES (?,?,?,?)`, [judgmentId, s.dimension, s.score, s.weight]);
      }
      inserted += 1;
    }
  }
  console.log(`judgments inserted ${inserted}`);

  // 优点与缺点：只给还没有任何反馈的对象补，补 2-3 条
  const [fbCounts] = await conn.query('SELECT subject_id, COUNT(*) c FROM subject_feedback GROUP BY subject_id');
  const hasFb = new Set(fbCounts.map((r) => r.subject_id));
  let fbInserted = 0;
  for (const [subjectId, entry] of Object.entries(saved)) {
    if (hasFb.has(subjectId)) continue;
    const rand = seededRandom(`fb-${subjectId}`);
    const picks = entry.reviews.slice(0, 2 + Math.floor(rand() * 2));
    for (let i = 0; i < picks.length; i++) {
      const rv = picks[i];
      const daysAgo = 2 + rand() * 45;
      const createdAt = fmt(now - daysAgo * 86400 * 1000);
      const hash = crypto.createHash('md5').update(`fb:${subjectId}:${i}`).digest('hex').slice(0, 10);
      await conn.query(
        `INSERT INTO subject_feedback (id,subject_id,user_id,nickname,pros,cons,created_at) VALUES (?,?,?,?,?,?,?)`,
        [`fb-dev-${hash}`, subjectId, `dev-user-${hash.slice(0, 4)}`, rv.name, rv.pros, rv.cons, createdAt]
      );
      fbInserted += 1;
    }
  }
  console.log(`feedback inserted ${fbInserted}`);
}

await conn.end();
