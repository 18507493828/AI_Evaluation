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
const CONCURRENCY = Number(args.concurrency || 6);
const MODEL = env.JUDGE_MODEL;
const OUT_FILE = path.join(root, 'scripts/data/public-outputs.json');

const conn = await mysql.createConnection({
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
});

const DIM_LABELS = {
  coding_index: '代码能力得分',
  price_out: '输出价格（美元/百万 token）',
  tbench_tokens_b: '整套评测消耗 Tokens（十亿）',
  tbench_cost_usd: '整套评测成本（千美元）',
  github_stars_k: 'GitHub Stars（千）',
  github_forks_k: 'GitHub Forks（千）',
};

const TYPE_ANGLES = {
  llm: '大模型：能力水平、代码能力、价格是否值得用',
  agent: '编码 Agent：能独立完成多少真实开发任务、跑完一次评测的耗时/Token/成本',
  tool: '开源工具：社区活跃度与维护情况、语言与协议是否好接入、适合什么团队',
};

async function chat(messages) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${env.JUDGE_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.JUDGE_API_KEY}` },
        body: JSON.stringify({ model: MODEL, messages, temperature: 0.4 }),
        signal: AbortSignal.timeout(120000),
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

function clean(text) {
  return text
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/^\s*[-*•]\s*/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const [rows] = await conn.query(`
  SELECT j.id AS judgment_id, j.subject_id, j.judge_id, j.total_score, j.rationale,
         s.name, s.vendor, s.type, s.tagline, s.description
  FROM judgment j JOIN subject s ON s.id = j.subject_id
  WHERE j.source_type='public'
  ORDER BY s.type, j.total_score DESC
`);

const [scoreRows] = await conn.query(`
  SELECT js.judgment_id, js.dimension, js.score
  FROM judgment_score js JOIN judgment j ON j.id=js.judgment_id
  WHERE j.source_type='public' AND js.weight = 0
`);
const scoresByJudgment = new Map();
for (const r of scoreRows) {
  if (!DIM_LABELS[r.dimension]) continue;
  if (!scoresByJudgment.has(r.judgment_id)) scoresByJudgment.set(r.judgment_id, []);
  scoresByJudgment.get(r.judgment_id).push({ name: DIM_LABELS[r.dimension], value: Number(r.score) });
}

const saved = fs.existsSync(OUT_FILE) ? JSON.parse(fs.readFileSync(OUT_FILE, 'utf8')) : {};
let jobs = rows.filter((r) => !saved[r.judgment_id]);
const only = (args.only || '').split(',').filter(Boolean);
if (only.length) jobs = rows.filter((r) => only.includes(r.subject_id));
if (args.limit) jobs = jobs.slice(0, Number(args.limit));

async function runOne(row) {
  const scores = scoresByJudgment.get(row.judgment_id) || [];
  const facts = {
    名称: row.name,
    厂商: row.vendor,
    类型: TYPE_ANGLES[row.type] || row.type,
    一句话定位: row.tagline,
    介绍: row.description,
    指标: scores,
    综合得分: `${Number(row.total_score).toFixed(1)} 分（满分 100）`,
    已有结论: row.rationale,
  };
  const sanitize = (v) => String(v || '').replace(/综合智能指数|智能指数/g, '综合评分').replace(/公开榜单|公开指标/g, '');
  facts.一句话定位 = sanitize(facts.一句话定位);
  facts.介绍 = sanitize(facts.介绍);
  facts.已有结论 = sanitize(facts.已有结论);
  const prompt = `你是一名资深开发工程师，正在给同事准备一份候选方案的评估说明，帮助同事在两个方案中判断哪个更适合交给团队使用。

请根据下面的客观事实写一段评估说明：
1. 长度 200-280 字，用 3 个小段：第一段讲整体表现（分数和关键指标说明了什么）；第二段讲优势（具体体现在哪，对开发者意味着什么）；第三段讲局限或需要留意的地方（没有给出数据的方面直接说明目前没有该方面数据，不要猜测）。
2. 只能用下面给出的事实和数字，不得编造任何未给出的信息（例如增速、安全性、社区口碑、具体功能列表）。
3. 第三段必须从已有指标里推出实际的取舍点（例如价格偏高、缺少细项能力维度、未关闭 Issue 偏多、最近提交时间较早、许可证对商用有限制、只能覆盖某一类任务等），不要写"尚未录入测评结果""暂无测评数据""缺少数据无法判断""等待后续评测"这类话。
4. 用平实的中文书面语，像同事之间的经验分享；不要出现"公开榜单""数据来源""摘录""GitHub 公开指标""智能指数"这类字眼，统一说"综合评分"；也不要提数据是哪天抓取的。
5. 不要用 Markdown 标记或项目符号，直接分段输出纯文本，每段之间空一行。
6. 不要用"需要留意的是""从优势来看""对开发者来说""总的来说"这类固定套话，直接陈述事实和判断。

客观事实：
${JSON.stringify(facts, null, 2)}`;
  const raw = await chat([
    { role: 'system', content: '你只根据用户提供的客观事实撰写评估说明，不编造数据，输出纯文本。' },
    { role: 'user', content: prompt },
  ]);
  return clean(raw);
}

let done = 0;
let failed = 0;
const queue = [...jobs];
async function worker() {
  while (queue.length) {
    const row = queue.shift();
    try {
      const text = await runOne(row);
      saved[row.judgment_id] = { subject_id: row.subject_id, name: row.name, text };
      done += 1;
      console.log(`[${done}/${jobs.length}] ok ${row.subject_id} (${text.length}字)`);
      if (done % 5 === 0) fs.writeFileSync(OUT_FILE, JSON.stringify(saved, null, 2));
    } catch (err) {
      failed += 1;
      console.error(`FAIL ${row.subject_id}: ${err.message}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
fs.writeFileSync(OUT_FILE, JSON.stringify(saved, null, 2));
console.log(`generated ${done}, failed ${failed}, total cached ${Object.keys(saved).length}`);

if (!args['skip-apply']) {
  let updated = 0;
  for (const row of rows) {
    const text = saved[row.judgment_id]?.text;
    if (!text) continue;
    await conn.query(
      `UPDATE run_item ri JOIN judgment j ON j.run_item_id = ri.id
       SET ri.output_text = ? WHERE j.id = ?`,
      [text, row.judgment_id]
    );
    updated += 1;
  }
  const [check] = await conn.query(`
    SELECT COUNT(*) c FROM run_item ri JOIN eval_run r ON r.id=ri.run_id
    WHERE r.source_type='public' AND (ri.output_text IS NULL OR ri.output_text='')
  `);
  console.log(`run_item updated ${updated}, empty public outputs left ${check[0].c}`);
}
await conn.end();
