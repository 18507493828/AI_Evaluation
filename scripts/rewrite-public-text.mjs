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
const dryRun = process.argv.includes('--dry-run');

const conn = await mysql.createConnection({
  host: env.DB_HOST,
  port: Number(env.DB_PORT || 3306),
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  charset: 'utf8mb4',
});

const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
const isoDate = (d) => {
  const m = /^([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/.exec(d.trim());
  if (!m) return d;
  return `${m[3]}-${String(MONTHS[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
};
const trimNum = (n) => {
  const s = Number(n).toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
};
const costText = (s) => {
  if (s.endsWith('k')) return `${trimNum(parseFloat(s) * 1000)} 美元`;
  return `${s} 美元`;
};

function rewriteAA(name, r) {
  const m = /^综合智能指数 ([\d.]+)（公开原值 [\d.]+）(?: · 编程指数 ([\d.]+))?(?: · 输出价格 \$([\d.]+)\/百万 token)?。$/.exec(r);
  if (!m) return null;
  const [, score, coding, price] = m;
  let text = `${name} 综合评分 ${score} 分（满分 100）`;
  if (coding) text += `，代码能力 ${coding} 分`;
  if (price) text += `，输出价格 $${price}/百万 token`;
  return text + '。';
}

function rewriteGithub(name, r) {
  const m = /^GitHub 公开指标（\d{4}-\d{2}-\d{2} 实时抓取）：Stars ([\d,]+) · Forks ([\d,]+) · Open Issues ([\d,]+) · 最近提交 (\d{4}-\d{2}-\d{2}) · 主语言 (.+?) · 许可 ([^。]+)。/.exec(r);
  if (!m) return null;
  const [, stars, forks, issues, pushed, lang, license] = m;
  return `${name} 在 GitHub 上累计 ${stars} Star、${forks} Fork，当前 ${issues} 个未关闭 Issue；主语言 ${lang}，采用 ${license} 许可，最近一次提交为 ${pushed}。`;
}

function rewriteTbench(name, r) {
  const m = /官方验证榜（[^）]*）：(.+?) \+ (.+?)，任务解决率 ([\d.]+)%(?: ± ([\d.]+)%)?，Tokens ([\d.]+)B，评测成本 (\$[\d.]+k?|\$[\d.]+)，结果发布日期 (.+?)。$/.exec(r);
  if (!m) return null;
  const [, agent, model, acc, ci, tokens, cost, date] = m;
  const tokensYi = trimNum(parseFloat(tokens) * 10);
  return `${name} 使用 ${model} 模型时，能独立完成 ${acc}% 的终端任务${ci ? `（误差 ±${ci} 个百分点）` : ''}；跑完整套评测消耗约 ${tokensYi} 亿 Tokens、花费约 ${costText(cost.replace('$', ''))}，成绩发布于 ${isoDate(date)}。`;
}

const [rows] = await conn.query(`
  SELECT j.id, j.judge_id, j.rationale, j.run_item_id, s.name, s.id AS subject_id, ri.id AS ri_id
  FROM judgment j
  JOIN subject s ON s.id = j.subject_id
  LEFT JOIN run_item ri ON ri.id = j.run_item_id
  WHERE j.source_type = 'public'
`);

let updated = 0;
const failures = [];
const previews = [];
for (const row of rows) {
  let text = null;
  if (row.judge_id === 'aa-intelligence-index-v5.1.1') text = rewriteAA(row.name, row.rationale);
  else if (row.judge_id === 'github-public-metrics') text = rewriteGithub(row.name, row.rationale);
  else if (row.judge_id === 'terminal-bench-4.1') text = rewriteTbench(row.name, row.rationale);
  if (!text) { failures.push({ subject: row.subject_id, judge: row.judge_id, rationale: row.rationale }); continue; }
  if (previews.length < 12) previews.push({ subject: row.name, judge: row.judge_id, text });
  if (dryRun) continue;
  await conn.query('UPDATE judgment SET rationale = ? WHERE id = ?', [text, row.id]);
  if (row.ri_id) await conn.query('UPDATE run_item SET output_text = ? WHERE id = ?', [text, row.ri_id]);
  updated += 1;
}

console.log(dryRun ? '--- DRY RUN ---' : `updated ${updated} public judgments`);
console.log(JSON.stringify(previews, null, 1));
if (failures.length) {
  console.log('UNPARSED', failures.length);
  console.log(JSON.stringify(failures, null, 1));
}
await conn.end();
