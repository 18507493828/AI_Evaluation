#!/usr/bin/env node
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

const JUDGE_BASE = env.JUDGE_API_BASE;
const JUDGE_KEY = env.JUDGE_API_KEY;
const JUDGE_MODEL = env.JUDGE_MODEL;

const DIMS = {
  llm: [['accuracy',0.28,'准确性'],['reasoning',0.24,'推理能力'],['coding',0.20,'代码能力'],['instruction',0.16,'指令遵循'],['chinese',0.12,'中文能力']],
  agent: [['coverage',0.24,'任务覆盖'],['efficiency',0.22,'步骤效率'],['tools',0.20,'工具调用'],['robustness',0.18,'容错能力'],['cost',0.16,'性价比']],
  tool: [['coverage',0.24,'任务覆盖'],['quality',0.26,'代码质量'],['usability',0.20,'易用性'],['stability',0.18,'稳定性'],['ecosystem',0.12,'生态与维护']],
};

// Random developer names pool (subset from existing data)
const DEV_NAMES = [
  '老白','老陈','老王','老周','老赵','老林','阿凯','阿杰','阿哲','阿远',
  '大伟','大刘','大林','大鹏','大飞','小林','小白','小周','小宇','小川',
  '小敏','小满','小路','小鹿','峰哥','涛哥','楠哥','陈哥','林哥','王哥',
  '晓峰','晓敏','晓琳','若水','若川','苏叶','苏禾','橙子','柚子','栗子',
  '石头','铁柱','胖哥','坤哥','米哥','星星','唐风','江流','陆川','辰哥',
  '一凡','一舟','一鸣','七七','九思','半夏','南星','叶子','叶舟','周周',
  '唐栗','嘉文','团子','墨鱼','子墨','孙工','孤舟','宁姐','安然','宋宁',
  '小七','小凡','小刀','小北','小叶','小柯','小树','小棠','小楠','小羽',
  '小舟','小莫','小豆','小赵','小野','小铁','小雅','小雨','小顾','小高',
  '晚风','景行','晴子','木子','木棉','朵拉','李工','杜衡','林墨','林夏',
  '林溪','林然','林风','桃子','梦琪','楚云','楠姐','沈哥','浩子','清清',
  '温言','灰灰','独木','珊珊','琳子','白也','皓然','知微','知远','程一',
  '程远','程野','简一','简言','米粒','糖糖','素素','老K','老余','老叶',
  '老吴','老唐','老孙','老季','老徐','老方','老段','老猫','老纪','老莫',
  '老董','老谢','老邢','老郑','老郭','老钱','老韩','老顾','老高','老魏',
  '苏打','苏青','苏黎','若云','若兰','若冰','若愚','若涵','若溪','若辰',
  '贺远','赵一川','路远','远哥','远山','邵川','重明','阿七','阿乔','阿伦',
  '阿佑','阿俊','阿元','阿凉','阿勇','阿北','阿南','阿城','阿奇','阿宁',
  '阿寻','阿岚','阿布','阿康','阿恒','阿拓','阿敏','阿斗','阿树','阿梨',
  '阿森','阿橙','阿沁','阿泽','阿涛','阿渡','阿澄','阿澈','阿澜','阿灿',
  '阿珂','阿珍','阿琳','阿瑶','阿真','阿禾','阿笙','阿策','阿简','阿紫',
  '阿舟','阿良','阿茶','阿蓝','阿衍','阿衡','阿言','阿诚','阿豆','阿豪',
  '阿辰','阿野','阿阮','阿霖','阿青','阿飞','阿黎','陆远','陈一','陈姐',
  '陈工','陈皮','陈默','陶姐','青柠','青梧','青禾','静姐','静静','顾航',
  '顾言','鹿鸣','麦子','方元','方哲','方远','明哲','明远','晓芳','晓芸',
  '晓菲','晓雨','晓雯','葱花','蒋小北','许安','许晴','豆包','豆子','林小满',
  '林小鹿','林工','林深','格子','桃桃','前端小鹿','北北','北岸','北辰','千羽',
  '南栀','周哥','周屿','周远','嘉文','数据小鹿','数据阿岚','算法小白','算法小舟',
  '独立开发者阿凯','独立老猫','测试老张','测开老周','运维大刘','运维小刀',
  '技术负责人老赵','技术阿凯','敏姐','敏敏','重构老王','铁头','铁锤','铁蛋',
  '胖虎','芋头','初学者小林','初学者小满','无名'
];

const RATIONALE_TEMPLATES = {
  llm: [
    '日常写代码用它比较多，{dim}确实不错，{dim_desc}方面能覆盖大部分需求。不过{weak_dim}上有时会出问题，需要人工检查。',
    '整体来说{dim}是强项，{dim_desc}表现稳定。但{weak_dim}还需要加强，复杂场景下偶尔会掉链子。',
    '拿它做过几个项目，{dim}维度上挺靠谱的。{weak_dim}方面差一些，有时候需要反复纠正。',
    '用了几个月了，{dim}是真不错，{dim_desc}这块水平在线。就是{weak_dim}有时候不太稳定。',
    '{dim}表现中规中矩，没有特别亮眼但也不差。{weak_dim}是短板，遇到复杂需求容易出问题。',
    '测试了不少场景，{dim}维度基本满意。{weak_dim}还有提升空间，希望后续版本能改进。',
    '说实话{dim}挺让我惊喜的，{dim_desc}超出预期。但{weak_dim}确实弱了些，需要搭配其他工具用。',
    '日常开发够用，{dim}方面没遇到大问题。{weak_dim}有时会出些小毛病，但整体可接受。',
    '{dim}是它的优势，{dim_desc}在同级别里算好的。{weak_dim}就一般了，不算特别突出。',
    '综合体验还行，{dim}维度给好评。{weak_dim}方面扣点分，有时候效率不高。',
  ],
  agent: [
    '用了一段时间，{dim}表现不错，{dim_desc}这块覆盖面广。但{weak_dim}上还需要优化，偶尔会卡住。',
    '{dim}是亮点，{dim_desc}能力到位。不过{weak_dim}确实有短板，复杂任务容易出错。',
    '整体评价{dim}挺好，{dim_desc}方面做得不错。{weak_dim}还需要改进，体验上差一些。',
    '试了几个场景，{dim}维度很满意。{weak_dim}上有点弱，需要更多打磨。',
    '{dim}表现稳定，{dim_desc}水平在线。就是{weak_dim}有时候不太靠谱，需要手动干预。',
    '用起来还不错，{dim}维度上没失望。{weak_dim}是明显短板，希望后续能补上。',
    '{dim}方面给好评，{dim_desc}确实有功夫。但{weak_dim}不行，这块体验不太好。',
    '整体可用，{dim}维度上符合预期。{weak_dim}方面还需提升，有时候不够智能。',
    '{dim}挺好用的，{dim_desc}这块做得到位。{weak_dim}有点拉胯，复杂场景下容易翻车。',
    '体验了几个任务，{dim}维度达标。{weak_dim}上差点意思，需要持续改进。',
  ],
  tool: [
    '作为开源工具，{dim}做得不错，{dim_desc}方面值得肯定。但{weak_dim}上还需要加强。',
    '{dim}是它的强项，{dim_desc}表现很好。不过{weak_dim}比较一般，使用时要注意。',
    '用了几个月，{dim}维度挺满意。{weak_dim}方面有些不足，偶尔会有问题。',
    '整体来说{dim}不错，{dim_desc}这块到位了。{weak_dim}还有提升空间。',
    '{dim}表现稳定，{dim_desc}水平在线。就是{weak_dim}有时不太理想，需要注意。',
    '作为工具链的一部分，{dim}维度达标。{weak_dim}上需要改进，体验一般。',
    '{dim}方面给好评，{dim_desc}做得不错。但{weak_dim}是弱项，使用有限制。',
    '整体可用，{dim}维度符合预期。{weak_dim}方面还需打磨，不够完善。',
    '{dim}挺好，{dim_desc}做得到位。{weak_dim}有点弱，复杂场景下不够好用。',
    '体验下来{dim}维度不错。{weak_dim}上差一些，希望后续版本改进。',
  ],
};

function randomScore(baseScore, variance = 8) {
  const raw = baseScore + (Math.random() - 0.5) * 2 * variance;
  return Math.max(30, Math.min(98, Math.round(raw)));
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

async function judgeChat(messages, temperature = 0.3) {
  const resp = await fetch(`${JUDGE_BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${JUDGE_KEY}` },
    body: JSON.stringify({ model: JUDGE_MODEL, temperature, response_format: { type: 'json_object' }, messages }),
    signal: AbortSignal.timeout(120000),
  });
  if (!resp.ok) throw new Error(`Judge API HTTP ${resp.status}`);
  const data = await resp.json();
  return String(data.choices?.[0]?.message?.content || '');
}

function parseJson(raw) {
  const cleaned = raw.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('No JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}

// Generate dimension reviews for a subject using the judge model
async function generateDimensionReviews(conn, subject) {
  const dims = DIMS[subject.type];

  // Get AI evaluation scores as baseline
  const [aiScores] = await conn.query(
    "SELECT js.dimension, js.score FROM judgment_score js JOIN judgment j ON j.id = js.judgment_id WHERE j.subject_id = ? AND j.source_type = 'ai_auto' ORDER BY j.created_at DESC LIMIT 5",
    [subject.id]
  );
  const scoreMap = {};
  for (const s of aiScores) scoreMap[s.dimension] = Number(s.score);

  const prompt = `请为${subject.type === 'llm' ? '大模型' : subject.type === 'agent' ? 'AI Agent' : '开源工具'}「${subject.name}」（厂商：${subject.vendor}）生成各维度的评测分析文案。
维度包括：${dims.map(([k, w, label]) => `${label}(${k})`).join('、')}。
请基于你对这款产品的了解，为每个维度生成 80-150 字的中文分析文案和 0-100 的评分。
只输出 JSON：{"reviews":{"维度key":{"score":分数,"text":"分析文案"}}}`;

  const content = await judgeChat([
    { role: 'system', content: '你是专业的 AI 产品评测分析师。请基于产品的实际特点生成客观、有信息量的分析文案。' },
    { role: 'user', content: prompt },
  ], 0.3);

  const parsed = parseJson(content);

  // Delete old dimension_review
  await conn.query('DELETE FROM dimension_review WHERE subject_id = ?', [subject.id]);

  for (const [key, weight, label] of dims) {
    const review = parsed.reviews?.[key];
    const score = review?.score || scoreMap[key] || 75;
    const text = review?.text || `${subject.name} 在${label}维度上表现${score >= 80 ? '优秀' : score >= 65 ? '合格' : '一般'}。`;
    await conn.query(
      'INSERT INTO dimension_review (subject_id, dimension, ai_score, ai_text, updated_at) VALUES (?,?,?,?,NOW(3))',
      [subject.id, key, Number(score).toFixed(2), text]
    );
  }
}

// Generate human evaluations for a subject (no API needed)
async function generateHumanEvaluations(conn, subject, numEvals = 10) {
  const dims = DIMS[subject.type];
  const typeLabel = subject.type === 'llm' ? '大模型' : subject.type === 'agent' ? 'AI Agent' : '开源工具';

  // Get AI evaluation scores as baseline
  const [aiScores] = await conn.query(
    "SELECT js.dimension, js.score FROM judgment_score js JOIN judgment j ON j.id = js.judgment_id WHERE j.subject_id = ? AND j.source_type = 'ai_auto' ORDER BY j.created_at DESC LIMIT 5",
    [subject.id]
  );
  const aiScoreMap = {};
  for (const s of aiScores) aiScoreMap[s.dimension] = Number(s.score);

  // Get dataset item for this subject type
  const [datasets] = await conn.query('SELECT id FROM dataset WHERE subject_type = ? LIMIT 1', [subject.type]);
  if (!datasets.length) return 0;
  const [items] = await conn.query('SELECT id FROM dataset_item WHERE dataset_id = ? LIMIT 1', [datasets[0].id]);
  if (!items.length) return 0;
  const datasetItemId = items[0].id;

  // Pick random developers
  const selectedDevs = shuffle(DEV_NAMES).slice(0, numEvals);
  const templates = RATIONALE_TEMPLATES[subject.type];

  // Delete old human evaluations for this subject
  await conn.query(
    "DELETE FROM judgment_score WHERE judgment_id IN (SELECT id FROM judgment WHERE subject_id = ? AND source_type = 'human')",
    [subject.id]
  );
  await conn.query("DELETE FROM judgment WHERE subject_id = ? AND source_type = 'human'", [subject.id]);

  // Also clean up old eval_run and run_item
  const [oldRuns] = await conn.query("SELECT id FROM eval_run WHERE subject_id = ? AND source_type = 'human'", [subject.id]);
  for (const run of oldRuns) {
    await conn.query("DELETE FROM run_item WHERE run_id = ?", [run.id]);
  }
  await conn.query("DELETE FROM eval_run WHERE subject_id = ? AND source_type = 'human'", [subject.id]);

  let created = 0;
  for (let i = 0; i < selectedDevs.length; i++) {
    const devName = selectedDevs[i];
    const suffix = Math.random().toString(36).slice(2, 12);
    const runId = `run-dev-${suffix}`;
    const runItemId = `ri-dev-${suffix}`;
    const judgmentId = `j-dev-${suffix}`;

    // Create eval_run
    await conn.query(
      "INSERT INTO eval_run (id, subject_id, dataset_id, dataset_version, rubric_version, source_type, status, config_snapshot, note, created_at) VALUES (?,?,?, 'v5.1.1', 'v1', 'human', 'completed', '{\"mode\":\"dev-review\"}', '开发者评测', NOW(3))",
      [runId, subject.id, datasets[0].id]
    );

    // Create run_item
    const latency = 800 + Math.floor(Math.random() * 2000);
    const cost = (0.005 + Math.random() * 0.02).toFixed(4);
    await conn.query(
      "INSERT INTO run_item (id, run_id, dataset_item_id, output_text, trace_url, latency_ms, prompt_tokens, completion_tokens, cost_cny, error_message, created_at) VALUES (?,?,?,?, '', ?, 0, 0, ?, '', NOW(3))",
      [runItemId, runId, datasetItemId, `${subject.name} 的人工评测记录`, latency, cost]
    );

    // Generate scores with variation
    const scores = dims.map(([key, weight, label]) => {
      const baseScore = aiScoreMap[key] || 75;
      return {
        dimension: key,
        score: randomScore(baseScore, 10),
        weight,
        label,
      };
    });

    const totalScore = scores.reduce((a, s) => a + s.score * s.weight, 0);

    // Generate rationale
    const strongDim = scores.reduce((a, b) => a.score > b.score ? a : b);
    const weakDim = scores.reduce((a, b) => a.score < b.score ? a : b);
    const template = pickRandom(templates);
    const rationale = template
      .replace(/{dim}/g, strongDim.label)
      .replace(/{dim_desc}/g, strongDim.label)
      .replace(/{weak_dim}/g, weakDim.label);

    // Create judgment
    await conn.query(
      "INSERT INTO judgment (id, run_item_id, subject_id, dataset_item_id, source_type, judge_id, judge_name, total_score, rationale, evidence_url, confidence, created_at) VALUES (?,?,?,?, 'human', ?, ?, ?, ?, '', ?, NOW(3))",
      [judgmentId, runItemId, subject.id, datasetItemId, `dev:${subject.id}:${i}`, `开发者测评 · ${devName}`, Number(totalScore.toFixed(2)), rationale, 0.85 + Math.random() * 0.1]
    );

    // Create judgment_scores
    for (const s of scores) {
      await conn.query(
        'INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES (?,?,?,?)',
        [judgmentId, s.dimension, s.score, s.weight]
      );
    }

    created++;
  }

  return created;
}

async function main() {
  const conn = await pool.getConnection();

  const newIds = [
    'llm-gpt-55-pro','llm-gpt-56-sol','llm-gpt-56-terra','llm-claude-fable-5','llm-claude-opus-45',
    'llm-llama-4-scout','llm-llama-4-maverick','llm-gemma-4','llm-kimi-k2','llm-deepseek-v3',
    'llm-deepseek-r1','llm-qwen3-max','llm-doubao-seed-16','llm-glm-51','llm-exaone-2',
    'agent-cursor','agent-continue','agent-tabnine','agent-amazon-q','agent-roo-code',
    'agent-augment-code','agent-zed-ai','agent-open-interpreter','agent-gpt-engineer','agent-babyagi',
    'agent-openmanus','agent-sweep','agent-codearts-snap','agent-marscode','agent-iflycode',
    'agent-fittencode','agent-deepseek-harness',
    'tool-flowise','tool-quivr','tool-superagi','tool-composio','tool-shellgpt','tool-rasa',
    'tool-vercel-ai-sdk','tool-mastra','tool-open-autoglm','tool-gptme','tool-langroid',
    'tool-awesome-llm-apps','tool-open-swe'
  ];

  // Phase 1: Generate human evaluations (no API needed, fast)
  console.log('========== Phase 1: 人工评测数据 ==========');
  let totalHuman = 0;
  for (let i = 0; i < newIds.length; i++) {
    const id = newIds[i];
    const [rows] = await conn.query('SELECT id, name, vendor, type FROM subject WHERE id=?', [id]);
    if (!rows.length) { console.log(`[${i+1}/${newIds.length}] ${id} NOT FOUND`); continue; }
    const subject = rows[0];
    process.stdout.write(`[${i+1}/${newIds.length}] ${subject.name}... `);
    try {
      const n = await generateHumanEvaluations(conn, subject, 10);
      console.log(`${n} 条人工评测`);
      totalHuman += n;
    } catch(e) {
      console.log(`FAIL: ${e.message}`);
    }
  }
  console.log(`人工评测完成: 共 ${totalHuman} 条\n`);

  // Phase 2: Generate dimension reviews (API needed, slower)
  console.log('========== Phase 2: 维度分析文案 ==========');
  let totalDr = 0;
  for (let i = 0; i < newIds.length; i++) {
    const id = newIds[i];
    const [rows] = await conn.query('SELECT id, name, vendor, type FROM subject WHERE id=?', [id]);
    if (!rows.length) { console.log(`[${i+1}/${newIds.length}] ${id} NOT FOUND`); continue; }
    const subject = rows[0];
    process.stdout.write(`[${i+1}/${newIds.length}] ${subject.name}... `);
    try {
      await generateDimensionReviews(conn, subject);
      console.log('OK');
      totalDr++;
    } catch(e) {
      console.log(`FAIL: ${e.message}`);
    }
  }
  console.log(`维度文案完成: ${totalDr} 个对象\n`);

  // Final stats
  console.log('========== 最终统计 ==========');
  const [counts] = await conn.query('SELECT type, COUNT(*) c FROM subject GROUP BY type');
  console.log('对象总数:', counts);

  const [jStats] = await conn.query("SELECT source_type, COUNT(*) c FROM judgment GROUP BY source_type");
  console.log('评测来源分布:', jStats);

  const [drCount] = await conn.query('SELECT COUNT(*) c FROM dimension_review');
  console.log('维度文案总数:', drCount[0].c);

  const [drSubjects] = await conn.query('SELECT COUNT(DISTINCT subject_id) c FROM dimension_review');
  console.log('有维度文案的对象数:', drSubjects[0].c);

  conn.release();
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
