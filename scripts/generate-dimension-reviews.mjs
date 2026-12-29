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
const args = Object.fromEntries(process.argv.slice(2).map((arg) => {
  const [k, v = 'true'] = arg.replace(/^--/, '').split('=');
  return [k, v];
}));
const CONCURRENCY = Number(args.concurrency || 8);
const MODEL = env.JUDGE_MODEL;
const OUT_FILE = path.join(root, 'scripts/data/dimension-reviews.json');

const DIMS = {
  llm: [['accuracy', '准确性'], ['reasoning', '推理能力'], ['coding', '代码能力'], ['instruction', '指令遵循'], ['chinese', '中文能力']],
  agent: [['completion', '任务完成率'], ['efficiency', '步骤效率'], ['tool_use', '工具调用'], ['robustness', '容错能力'], ['cost', '性价比']],
  tool: [['coverage', '功能覆盖'], ['quality', '输出质量'], ['usability', '易用性'], ['stability', '稳定性'], ['ecosystem', '生态与维护']],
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

await conn.query(`
CREATE TABLE IF NOT EXISTS dimension_review (
  subject_id VARCHAR(64) NOT NULL,
  dimension VARCHAR(48) NOT NULL,
  ai_score DECIMAL(6,2) NULL,
  ai_text TEXT,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (subject_id, dimension)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`);

const [subjects] = await conn.query('SELECT id, type, name, vendor, tagline, description FROM subject ORDER BY type, id');
const [dimRows] = await conn.query(`
  SELECT j.subject_id, js.dimension, AVG(js.score) avg_score, AVG(j.total_score) avg_total
  FROM judgment j JOIN judgment_score js ON js.judgment_id = j.id
  WHERE j.source_type = 'ai_auto' AND js.weight > 0
  GROUP BY j.subject_id, js.dimension
`);
const scoresBySubject = new Map();
for (const r of dimRows) {
  if (!scoresBySubject.has(r.subject_id)) scoresBySubject.set(r.subject_id, {});
  scoresBySubject.get(r.subject_id)[r.dimension] = Number(r.avg_score);
}
const [totals] = await conn.query(`
  SELECT subject_id, AVG(total_score) avg_total FROM judgment WHERE source_type='ai_auto' GROUP BY subject_id
`);
const totalBySubject = new Map(totals.map((r) => [r.subject_id, Number(r.avg_total)]));

// 每个对象的原始评测依据（JSON output_text 里的 evidence 字段），作为撰写"为什么是这个分"的事实来源
const [evRows] = await conn.query(`
  SELECT r.subject_id, ri.output_text
  FROM eval_run r JOIN run_item ri ON ri.run_id = r.id
  WHERE r.source_type = 'ai_auto' AND ri.output_text LIKE '%"evidence"%'
`);
const evidenceBySubject = new Map();
for (const r of evRows) {
  if (evidenceBySubject.has(r.subject_id)) continue;
  try {
    const obj = JSON.parse(r.output_text);
    const ev = String(obj.evidence || '').trim();
    if (ev) evidenceBySubject.set(r.subject_id, ev);
  } catch {}
}

async function chat(messages) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${env.JUDGE_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.JUDGE_API_KEY}` },
        body: JSON.stringify({ model: MODEL, messages, temperature: 0.3 }),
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

const saved = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')) : {};
const jobs = [...subjects];
if (args.only) {
  const only = args.only.split(',');
  jobs.length = 0;
  jobs.push(...subjects.filter((s) => only.includes(s.id)));
}

async function runOne(row) {
  const dims = args.dimension ? DIMS[row.type].filter(([k]) => k === args.dimension) : DIMS[row.type];
  if (!dims.length) throw new Error(`该赛道没有维度 ${args.dimension}`);
  const scores = scoresBySubject.get(row.id) || {};
  const facts = {
    名称: row.name,
    厂商: row.vendor,
    类型: TYPE_LABEL[row.type],
    一句话定位: String(row.tagline || '').replace(/综合智能指数|智能指数/gi, '综合评分'),
    介绍: String(row.description || '').replace(/综合智能指数|智能指数/gi, '综合评分'),
    综合评分: (totalBySubject.get(row.id) ?? 0).toFixed(1),
    各维度分数: Object.fromEntries(dims.map(([k, label]) => [label, scores[k] != null ? Number(scores[k].toFixed(1)) : null])),
  };
  const dimList = dims.map(([k, label]) => `${k}（${label}）`).join('、');
  const evidence = evidenceBySubject.get(row.id) || '';
  const prompt = `你是资深开发工程师，正在为开发者测评页面撰写 AI 测评结论。请针对下面这个${facts.类型}，分别为它的 5 个维度各写一段维度评测结论。

每个维度的写法（3-4 句，120-180 字，纯文本）：
1. 讲清这个对象在该维度上具体有什么能力：能处理什么任务、支持什么机制或技术特点、覆盖哪些场景，写得具体充实，不要空话。
2. 说明这种能力从哪来：从给出的客观事实和已有依据里提取支撑点（如模型定位与训练方向、上下文长度、定价、部署方式、依赖与架构、开源许可、Star 数、更新频率、评测覆盖项等），能用具体事实就用具体事实。
3. 再说清使用边界或限制：能力适合什么场景、不适合什么场景、还有什么没被验证。
4. 正文里绝对不能出现任何评分数字，也不要出现"评分为""得分为""分数为""该分数""综合评分""维度分""得分 X"这类说法；左边已经显示分数，正文只讲能力和原因，不解释分数。

要求：
1. 只输出一个 JSON 对象，key 必须是：${dims.map(([k]) => k).join('、')}，value 是对应维度的纯文本结论。
2. 只能使用给定事实里的数字和内容，不得编造未给出的数据（如没有提及增速、安全、社区评价、具体功能列表就绝对不要写）。客观事实里的 综合评分、各维度分数 仅供你判断水平高低，禁止写进正文，也不要用"综合评分"这个词，需要指代整体水平时用"综合表现"。
3. 用平实的中文书面语，像技术同事的评价；不要出现"公开榜单""数据来源""摘录""智能指数""根据数据"这类字眼；不要出现"作为AI"之类措辞；不要用 Markdown、不要项目符号、不要换行。
4. 评价要与分数方向一致：分数高则写强项能力与支撑点，分数低则写实际限制。
${args.dimension === 'ecosystem' ? '5. 本次只评价生态与维护：社区活跃度、更新维护、扩展生态、文档与问题响应；不要评价价格、性价比、免费或成本。' : ''}

客观事实：
${JSON.stringify(facts, null, 2)}${evidence ? `\n已有依据：${evidence}` : ''}`;
  const raw = await chat([
    { role: 'system', content: '你只根据用户提供的客观事实撰写评测结论，严格输出合法 JSON，不编造数据。' },
    { role: 'user', content: prompt },
  ]);
  const obj = parseJson(raw);
  const out = {};
  for (const [k] of dims) {
    const v = String(obj[k] || '')
      .replace(/[\r\n]+/g, ' ')
      .replace(/^[-•\s]+/, '')
      .replace(/综合智能指数|智能指数/g, '综合表现')
      .replace(/(\d{4,}) Stars/g, (_, n) => Number(n).toLocaleString('en-US') + ' Stars')
      .trim();
    if (!v) throw new Error(`缺少维度 ${k}`);
    out[k] = v;
  }
  return out;
}

// 正文禁止出现分数表述；命中则重新生成该对象
const FORBIDDEN = /综合评分|综合得分|维度得分|维度分|该分数|分数为|评分为|得分为|评分是|写进|分项得分|总分/;
async function runOneChecked(row) {
  let lastTexts;
  for (let i = 0; i < 4; i++) {
    lastTexts = await runOne(row);
    if (!Object.values(lastTexts).some((t) => FORBIDDEN.test(t))) return lastTexts;
  }
  return lastTexts;
}

let done = 0;
let failed = 0;
const queue = [...jobs];
async function worker() {
  while (queue.length) {
    const row = queue.shift();
    try {
      const texts = await runOneChecked(row);
      const scores = scoresBySubject.get(row.id) || {};
      const previous = saved[row.id] || { type: row.type, name: row.name, scores: {}, texts: {} };
      saved[row.id] = { ...previous, type: row.type, name: row.name, scores: { ...previous.scores, ...Object.fromEntries(DIMS[row.type].map(([k]) => [k, scores[k] ?? null])) }, texts: { ...previous.texts, ...texts } };
      done += 1;
      console.log(`[${done}/${jobs.length}] ok ${row.id}`);
      if (done % 5 === 0) fs.writeFileSync(OUT_FILE, JSON.stringify(saved, null, 2));
    } catch (err) {
      failed += 1;
      console.error(`FAIL ${row.id}: ${err.message}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
fs.writeFileSync(OUT_FILE, JSON.stringify(saved, null, 2));
console.log(`generated ${done}, failed ${failed}, cached ${Object.keys(saved).length}`);

if (!args['skip-apply']) {
  let upserted = 0;
  for (const [subjectId, entry] of Object.entries(saved)) {
    for (const [dimension, text] of Object.entries(entry.texts)) {
      await conn.query(
        `INSERT INTO dimension_review (subject_id, dimension, ai_score, ai_text)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE ai_score = VALUES(ai_score), ai_text = VALUES(ai_text)`,
        [subjectId, dimension, entry.scores?.[dimension] ?? null, text]
      );
      upserted += 1;
    }
  }
  console.log(`dimension_review upserted ${upserted}`);
}
await conn.end();
