import fs from 'node:fs';
import mysql from 'mysql2/promise';

const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(Boolean).map((l) => {
  const i = l.indexOf('=');
  return [l.slice(0, i), l.slice(i + 1).replace(/^['"]|['"]$/g, '')];
}));
const conn = await mysql.createConnection({ host: env.DB_HOST, user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4' });
const [rows] = await conn.query('SELECT id, name, vendor, tagline, description FROM subject WHERE type = ? ORDER BY id', ['llm']);
const [dimRows] = await conn.query(`
  SELECT j.subject_id, js.dimension, AVG(js.score) score
  FROM judgment j JOIN judgment_score js ON js.judgment_id = j.id
  WHERE j.source_type = 'ai_auto' AND js.weight > 0
  GROUP BY j.subject_id, js.dimension
`);
const dims = new Map();
for (const r of dimRows) {
  if (!dims.has(r.subject_id)) dims.set(r.subject_id, {});
  dims.get(r.subject_id)[r.dimension] = Number(r.score);
}

const MODEL = env.JUDGE_MODEL || 'xopdeepseekv4pro0813';
async function chat(messages) {
  const res = await fetch(`${env.JUDGE_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.JUDGE_API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages, temperature: 0.2 }),
    signal: AbortSignal.timeout(180000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return String((await res.json()).choices?.[0]?.message?.content || '').trim();
}
function parseJson(text) {
  const s = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const a = s.indexOf('{'); const b = s.lastIndexOf('}');
  return JSON.parse(a >= 0 && b > a ? s.slice(a, b + 1) : s);
}

const output = {};
const groups = [];
for (let i = 0; i < rows.length; i += 12) groups.push(rows.slice(i, i + 12));
for (const group of groups) {
  const facts = group.map((r) => ({
    id: r.id, name: r.name, vendor: r.vendor,
    description: String(r.description || '').slice(0, 600),
    dimensions: dims.get(r.id) || {},
  }));
  const prompt = `请为每个大模型写一句简短特性，用于排行榜名称下方展示。要求：
1. 只写能力定位、上下文、模态或价格档位等能从客观事实中确认的特点；不得编造功能、参数或榜单排名。
2. 12 到 24 个汉字，不用句号，不用「综合智能指数」「得分」「排名第」等评分话术，不要重复模型名和厂商名。
3. 维度分数只用于判断相对强弱，不能把分数写进文案；若描述里没有具体能力，就写简洁的产品定位（如「面向……的通用大模型」）。
4. 只输出合法 JSON，key 为 id，value 为特性文案。
事实：${JSON.stringify(facts, null, 2)}`;
  let parsed;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      parsed = parseJson(await chat([
        { role: 'system', content: '你只根据给定事实撰写简短产品特性，严格输出 JSON，不编造。' },
        { role: 'user', content: prompt },
      ]));
      break;
    } catch (e) { console.error('retry', e.message); }
  }
  if (!parsed) throw new Error('生成失败');
  for (const r of group) {
    const v = String(parsed[r.id] || '').replace(/[。；\n]/g, '').trim();
    if (v && !/综合智能指数|评分|得分|分/.test(v)) output[r.id] = v;
  }
  console.log(`group ${Object.keys(output).length}/${rows.length}`);
}
for (const [id, tagline] of Object.entries(output)) {
  await conn.query('UPDATE subject SET tagline = ? WHERE id = ?', [tagline, id]);
}
console.log('updated', Object.keys(output).length);
await conn.end();
