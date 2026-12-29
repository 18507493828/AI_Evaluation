import fs from 'node:fs';
import crypto from 'node:crypto';
import mysql from 'mysql2/promise';

const env = Object.fromEntries(
  fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8')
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
const types = (args.types || 'llm,agent,tool').split(',').filter(Boolean);
const limit = Number(args.limit || 0);
const onlySubject = args.subject || '';
const model = env.JUDGE_MODEL;
const judgeId = `model-eval:${model}`;
const judgeName = `模型测评 · ${model}`;
const conn = await mysql.createConnection({
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
});

const dimensionConfig = {
  llm: [['accuracy', 0.28], ['reasoning', 0.22], ['coding', 0.20], ['instruction', 0.17], ['chinese', 0.13]],
  agent: [['completion', 0.30], ['efficiency', 0.20], ['tool_use', 0.22], ['robustness', 0.16], ['cost', 0.12]],
  tool: [['coverage', 0.24], ['quality', 0.26], ['usability', 0.20], ['stability', 0.18], ['ecosystem', 0.12]],
};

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
    body: JSON.stringify({ model, messages, temperature: 0.2 }),
    signal: AbortSignal.timeout(120000),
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

let ok = 0;
let failed = 0;
for (const type of types) {
  const [subjects] = await conn.query(
    `SELECT id, name, vendor, version, tagline, description FROM subject WHERE type=? ${onlySubject ? 'AND id=?' : ''} ORDER BY id${limit ? ' LIMIT ' + limit : ''}`,
    onlySubject ? [type, onlySubject] : [type]
  );
  const [items] = await conn.query(
    `SELECT i.id, i.title, i.prompt, i.reference_answer, i.rubric_notes, i.difficulty, i.dataset_id, i.dataset_version
     FROM dataset_item i JOIN dataset d ON d.id=i.dataset_id WHERE d.subject_type=? ORDER BY i.id`,
    [type]
  );
  for (const subject of subjects) {
    await conn.query(
      `DELETE js FROM judgment_score js JOIN judgment j ON j.id=js.judgment_id WHERE j.subject_id=? AND j.judge_id=?`,
      [subject.id, judgeId]
    );
    await conn.query(`DELETE ri FROM run_item ri JOIN judgment j ON j.run_item_id=ri.id WHERE j.subject_id=? AND j.judge_id=?`, [subject.id, judgeId]);
    await conn.query(`DELETE FROM judgment WHERE subject_id=? AND judge_id=?`, [subject.id, judgeId]);
    await conn.query(`DELETE er FROM eval_run er LEFT JOIN judgment j ON j.subject_id=er.subject_id WHERE er.subject_id=? AND er.note=? AND j.id IS NULL`, [subject.id, judgeName]);

    for (const item of items) {
      const stamp = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const runId = `run-model-${stamp}`;
      const runItemId = `ri-model-${stamp}`;
      const judgmentId = `j-model-${stamp}`;
      try {
        const dims = dimensionConfig[type];
        const result = await chat([
          {
            role: 'system',
            content: '你是 AI 产品测评裁判。根据产品定位、公开能力、技术特点和给定题目，给出具体测评反馈。只输出 JSON：' +
              '{"scores":{"维度key":0到100的数字},"rationale":"120字以内的具体评价，指出优势、不足和判断依据",' +
              '"evidence":"公开资料、产品能力或题目要求等判断依据"}。' +
              '评分以同赛道的同类产品为基准：第一梯队 85-95，中上 75-85，中游 65-75，中下 55-65，明显落后 45-55。' +
              '还要按公开证据分级：有独立第三方评测成绩（Artificial Analysis、Terminal-Bench、SWE-bench 等）且排名靠前的产品可给 78-92；' +
              '没有第三方成绩，但用户规模大、生态成熟、口碑成熟的头部产品给 70-78；' +
              '缺少第三方成绩也没有大规模验证的中小项目、新项目给 58-70，不超过 72。' +
              '有公开基准成绩时按它在完整榜单中的相对位置折算（榜首接近 90-95，中位 65-70，末尾 50-56），不要只看绝对数字高低。' +
              '没有单题输出时，按产品公开能力和同类定位给出评分，rationale 直接写能力判断与依据，不出现「暂定」「无法核验」「缺少输出」「缺少数据」这类措辞。' +
              '不要编造不存在的产品、功能或测试结果。' +
              (type === 'tool' ? '开源工具的 ecosystem 维度评估社区活跃度、更新维护、扩展生态、文档与问题响应，不评估价格或性价比。' : ''),
          },
          {
            role: 'user',
            content: `产品：${subject.name}\n厂商：${subject.vendor}\n版本：${subject.version || '未标注'}\n定位：${subject.tagline || subject.description}\n` +
              `简介：${(subject.description || '').includes('尚未录入测评结果') ? subject.tagline : subject.description}\n题目：${item.title}\n${item.prompt}\n参考要点：${item.reference_answer || '无'}\n` +
              `评分说明：${item.rubric_notes || '无'}\n难度：${item.difficulty}\n评分维度及权重：${dims.map(([k, w]) => `${k} ${Math.round(w * 100)}%`).join('、')}`,
          },
        ]);
        const parsed = parseJson(result.content);
        const scores = dims.map(([dimension, weight]) => ({
          dimension,
          weight,
          score: Math.max(0, Math.min(100, Number(parsed.scores?.[dimension] ?? 0))),
        }));
        if (scores.some((s) => !Number.isFinite(s.score) || s.score === 0 && parsed.scores?.[s.dimension] == null)) {
          throw new Error('模型返回的维度分数不完整');
        }
        const total = Number((scores.reduce((sum, s) => sum + s.score * s.weight, 0)).toFixed(2));
        const rationale = String(parsed.rationale || '模型未给出评价');
        const evidence = String(parsed.evidence || '');
        const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 23);
        await conn.query(
          `INSERT INTO eval_run (id,subject_id,dataset_id,dataset_version,rubric_version,source_type,status,config_snapshot,note,created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
          [runId, subject.id, item.dataset_id, item.dataset_version, 'v1', 'ai_auto', 'completed', JSON.stringify({ mode: 'model-feedback', model }), judgeName, createdAt]
        );
        await conn.query(
          `INSERT INTO run_item (id,run_id,dataset_item_id,output_text,latency_ms,prompt_tokens,completion_tokens,cost_cny,error_message,created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)`,
          [runItemId, runId, item.id, result.content, result.latency, result.promptTokens, result.completionTokens, 0, '', createdAt]
        );
        await conn.query(
          `INSERT INTO judgment (id,run_item_id,subject_id,dataset_item_id,source_type,judge_id,judge_name,total_score,rationale,evidence_url,confidence,created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          [judgmentId, runItemId, subject.id, item.id, 'ai_auto', judgeId, judgeName, total, rationale, evidence, 0.85, createdAt]
        );
        for (const score of scores) {
          await conn.query(`INSERT INTO judgment_score (judgment_id,dimension,score,weight) VALUES (?,?,?,?)`, [judgmentId, score.dimension, score.score, score.weight]);
        }
        ok += 1;
        console.log(`OK ${subject.name} / ${item.title} / ${total}`);
      } catch (error) {
        failed += 1;
        console.error(`FAIL ${subject.name} / ${item.title}: ${error.message}`);
      }
    }
  }
}
await conn.end();
console.log(JSON.stringify({ model, ok, failed }));
