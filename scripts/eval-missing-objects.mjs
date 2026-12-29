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
  llm: [['accuracy',0.28],['reasoning',0.24],['coding',0.20],['instruction',0.16],['chinese',0.12]],
  agent: [['coverage',0.24],['efficiency',0.22],['tools',0.20],['robustness',0.18],['cost',0.16]],
  tool: [['coverage',0.24],['quality',0.26],['usability',0.20],['stability',0.18],['ecosystem',0.12]],
};

const DIM_LABELS = {
  accuracy:'准确性',reasoning:'推理能力',coding:'代码能力',instruction:'指令遵循',chinese:'中文能力',
  coverage:'任务覆盖',efficiency:'步骤效率',tools:'工具调用',robustness:'容错能力',cost:'性价比',
  quality:'代码质量',usability:'易用性',stability:'稳定性',ecosystem:'生态与维护',
};

async function judgeChat(messages, temperature=0) {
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

async function evaluateSubject(conn, subject, datasetItem) {
  const dims = DIMS[subject.type];
  const rubric = dims.map(([k,w]) => `${DIM_LABELS[k]||k}(${Math.round(w*100)}%)`).join(', ');

  const prompt = datasetItem?.prompt || '综合评估该产品在所属赛道的能力表现';
  const refAnswer = datasetItem?.reference_answer || '';
  const rubricNotes = datasetItem?.rubric_notes || '';

  const content = await judgeChat([
    {
      role: 'system',
      content: `你是严谨的 AI 产品测评裁判。请基于你对产品「${subject.name}」的了解（可检索公开资料），预测它完成下面这道测评题时各维度的表现，打 0-100 分。维度：${rubric}。只输出 JSON：{"scores":{"维度名":分数},"rationale":"简短理由"}。头部优秀 88-95，主流合格 70-85，平庸 55-70，差 40-55。不要虚构证据。`,
    },
    {
      role: 'user',
      content: `题目：${prompt}\n参考要点：${refAnswer}\n评分说明：${rubricNotes}\n被测对象：${subject.name}（${subject.vendor}，${subject.type==='llm'?'大模型':subject.type==='agent'?'AI Agent':'开源工具'}）`,
    },
  ], 0);

  const parsed = parseJson(content);
  const scores = dims.map(([key, weight]) => ({
    dimension: key,
    score: Number(parsed.scores?.[key] ?? parsed.scores?.[DIM_LABELS[key]] ?? 0),
    weight,
  }));

  const totalScore = scores.reduce((a, s) => a + s.score * s.weight, 0);

  // 删除旧 AI 判分
  await conn.query("DELETE FROM judgment_score WHERE judgment_id IN (SELECT id FROM judgment WHERE subject_id=? AND source_type='ai_auto')", [subject.id]);
  await conn.query("DELETE FROM judgment WHERE subject_id=? AND source_type='ai_auto'", [subject.id]);

  // 写入新判分
  const judgeId = `ai-eval:${subject.id}:${Date.now()}`;
  const judgeName = `AI 测评 · ${JUDGE_MODEL}`;
  const [result] = await conn.query(
    `INSERT INTO judgment (id, run_item_id, subject_id, dataset_item_id, source_type, judge_id, judge_name, total_score, rationale, evidence_url, created_at)
     VALUES (?, '', ?, ?, 'ai_auto', ?, ?, ?, ?, '', NOW())`,
    [judgeId, subject.id, datasetItem?.id || '', judgeId, judgeName, Number(totalScore.toFixed(2)), String(parsed.rationale || '裁判未给出理由')]
  );
  const judgmentId = judgeId;

  for (const s of scores) {
    await conn.query(
      'INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES (?,?,?,?)',
      [judgmentId, s.dimension, s.score, s.weight]
    );
  }

  return { totalScore: totalScore.toFixed(1), scores };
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

  // 获取题库
  const [datasets] = await conn.query('SELECT id, subject_type FROM dataset');
  const itemCache = {};
  for (const ds of datasets) {
    const [items] = await conn.query('SELECT id, title, prompt, reference_answer, rubric_notes FROM dataset_item WHERE dataset_id=?', [ds.id]);
    itemCache[ds.subject_type] = items;
  }

  let ok = 0, fail = 0;
  for (let i = 0; i < newIds.length; i++) {
    const id = newIds[i];
    const [rows] = await conn.query('SELECT id, name, vendor, type FROM subject WHERE id=?', [id]);
    if (!rows.length) { console.log(`[${i+1}/${newIds.length}] ${id} NOT FOUND`); fail++; continue; }
    const subject = rows[0];
    const items = itemCache[subject.type] || [];
    // 用第一道题
    const item = items[0];
    process.stdout.write(`[${i+1}/${newIds.length}] ${subject.name}... `);
    try {
      const result = await evaluateSubject(conn, subject, item);
      console.log(`${result.totalScore}`);
      ok++;
    } catch(e) {
      console.log(`FAIL: ${e.message}`);
      fail++;
    }
  }

  console.log(`\nAI 测评完成: ${ok} ok, ${fail} failed`);

  // 统计最终数量
  const [counts] = await conn.query('SELECT type, COUNT(*) c FROM subject GROUP BY type');
  console.log('对象总数:', counts);
  const [jcount] = await conn.query("SELECT COUNT(*) c FROM judgment WHERE source_type='ai_auto'");
  console.log('AI 判分总数:', jcount[0].c);

  conn.release();
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
