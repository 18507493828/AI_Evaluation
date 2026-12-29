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

// Check dimension_review
const [drCount] = await conn.query(
  'SELECT subject_id, COUNT(*) c FROM dimension_review WHERE subject_id IN (?) GROUP BY subject_id',
  [newIds]
);
const drIds = new Set(drCount.map(r => r.subject_id));
const missingDr = newIds.filter(id => !drIds.has(id));
console.log('=== dimension_review ===');
console.log(`有维度文案: ${drCount.length}/${newIds.length}`);
console.log(`缺少维度文案: ${missingDr.length} 个`);

// Check developer evaluations (human judgment)
const [hjCount] = await conn.query(
  "SELECT subject_id, COUNT(*) c FROM judgment WHERE subject_id IN (?) AND source_type='human' GROUP BY subject_id",
  [newIds]
);
const hjIds = new Set(hjCount.map(r => r.subject_id));
const missingHj = newIds.filter(id => !hjIds.has(id));
console.log('\n=== 人工评测 (source_type=human) ===');
console.log(`有人工评测: ${hjCount.length}/${newIds.length}`);
console.log(`缺少人工评测: ${missingHj.length} 个`);

// Check all source_types
const [srcTypes] = await conn.query(
  "SELECT source_type, COUNT(*) c FROM judgment WHERE subject_id IN (?) GROUP BY source_type",
  [newIds]
);
console.log('\n=== 所有评测来源 ===');
console.log(srcTypes);

// Check existing source_types in the whole DB
const [allSrc] = await conn.query("SELECT source_type, COUNT(*) c FROM judgment GROUP BY source_type");
console.log('\n=== 全库评测来源分布 ===');
console.log(allSrc);

conn.release();
await pool.end();
