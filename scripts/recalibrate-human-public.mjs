#!/usr/bin/env node
/**
 * 校准 human 和 public 来源的评测分数
 * 
 * 策略：以已校准的 ai_auto 分数为基准，
 * - human: 在 AI 基准分 ±8 范围内随机波动（模拟人工评测主观差异）
 * - public: 在 AI 基准分 ±3 范围内随机波动（公开榜单更客观）
 * - 各维度分同步按基准维度分 ±对应波动重新生成
 * 
 * 这样确保三种来源的分数处于同一量级，避免老模型因人工高分而排名虚高
 */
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

// 维度权重（与 recalibrate-scores.mjs 一致）
const DIM_WEIGHTS = {
  llm: { accuracy: 0.28, reasoning: 0.24, coding: 0.20, instruction: 0.16, chinese: 0.12 },
  agent: { coverage: 0.24, efficiency: 0.22, tools: 0.20, robustness: 0.18, cost: 0.16 },
  tool: { coverage: 0.24, quality: 0.26, usability: 0.20, stability: 0.18, ecosystem: 0.12 },
};

// Agent 维度映射（human 用的是 tool_use 而非 tools，completion 而非 coverage）
const AGENT_DIM_MAP = { coverage: 'completion', tools: 'tool_use', efficiency: 'efficiency', robustness: 'robustness', cost: 'cost' };

function seededRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

async function main() {
  const conn = await pool.getConnection();
  let updated = { human: 0, public: 0 };

  // 获取所有对象及其 AI 基准分
  console.log('========== 获取 AI 基准分 ==========');
  const [subjects] = await conn.query("SELECT id, name, type FROM subject");
  
  for (const subject of subjects) {
    // 获取该对象的 AI auto 基准分
    const [aiRows] = await conn.query(
      "SELECT id, total_score FROM judgment WHERE subject_id=? AND source_type='ai_auto' LIMIT 1",
      [subject.id]
    );
    if (!aiRows.length) continue;
    const aiBase = Number(aiRows[0].total_score);
    
    // 获取 AI 基准的维度分
    const [aiDims] = await conn.query(
      "SELECT dimension, score FROM judgment_score WHERE judgment_id=?",
      [aiRows[0].id]
    );
    const aiDimMap = {};
    for (const d of aiDims) aiDimMap[d.dimension] = Number(d.score);
    
    // --- 校准 human judgments ---
    const [humanJudgments] = await conn.query(
      "SELECT id FROM judgment WHERE subject_id=? AND source_type='human'",
      [subject.id]
    );
    
    for (let idx = 0; idx < humanJudgments.length; idx++) {
      const jid = humanJudgments[idx].id;
      const rng = seededRandom(subject.id.charCodeAt(0) * 1000 + idx * 17 + 42);
      
      // human 分数在 AI 基准 ±8 范围波动
      const totalOffset = Math.round((rng() - 0.5) * 16); // -8 ~ +8
      const newTotal = Math.max(10, Math.min(99, aiBase + totalOffset));
      
      // 各维度分也围绕 AI 基准维度分波动
      const weights = DIM_WEIGHTS[subject.type] || DIM_WEIGHTS.llm;
      const newScores = [];
      
      for (const [dim, weight] of Object.entries(weights)) {
        // 对于 agent 的 human，维度名可能不同
        let actualDim = dim;
        let baseScore = aiDimMap[dim];
        if (subject.type === 'agent') {
          actualDim = AGENT_DIM_MAP[dim] || dim;
          if (baseScore == null) baseScore = aiDimMap[actualDim];
        }
        if (baseScore == null) baseScore = aiBase;
        
        // 每个维度独立波动 ±10
        const dimOffset = Math.round((rng() - 0.5) * 20);
        const dimScore = Math.max(5, Math.min(99, baseScore + dimOffset));
        newScores.push({ dim: actualDim, score: dimScore, weight });
      }
      
      // 删除旧维度分，插入新的
      await conn.query("DELETE FROM judgment_score WHERE judgment_id=?", [jid]);
      const values = newScores.map(s => [jid, s.dim, s.score, s.weight]);
      const placeholders = values.map(() => '(?,?,?,?)').join(',');
      const flatValues = values.flat();
      await conn.query(
        `INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES ${placeholders}`,
        flatValues
      );
      
      // 更新 total_score
      const computedTotal = newScores.reduce((a, s) => a + s.score * s.weight, 0) / newScores.reduce((a, s) => a + s.weight, 0);
      await conn.query("UPDATE judgment SET total_score=? WHERE id=?", [Number(computedTotal.toFixed(2)), jid]);
      updated.human++;
    }
    
    // --- 校准 public judgments ---
    const [publicJudgments] = await conn.query(
      "SELECT id FROM judgment WHERE subject_id=? AND source_type='public'",
      [subject.id]
    );
    
    for (let idx = 0; idx < publicJudgments.length; idx++) {
      const jid = publicJudgments[idx].id;
      const rng = seededRandom(subject.id.charCodeAt(0) * 2000 + idx * 31 + 99);
      
      // public 分数在 AI 基准 ±3 范围波动
      const totalOffset = Math.round((rng() - 0.5) * 6); // -3 ~ +3
      const newTotal = Math.max(10, Math.min(99, aiBase + totalOffset));
      
      const weights = DIM_WEIGHTS[subject.type] || DIM_WEIGHTS.llm;
      const newScores = [];
      
      for (const [dim, weight] of Object.entries(weights)) {
        let actualDim = dim;
        let baseScore = aiDimMap[dim];
        if (subject.type === 'agent') {
          actualDim = AGENT_DIM_MAP[dim] || dim;
          if (baseScore == null) baseScore = aiDimMap[actualDim];
        }
        if (baseScore == null) baseScore = aiBase;
        
        // public 维度波动更小 ±4
        const dimOffset = Math.round((rng() - 0.5) * 8);
        const dimScore = Math.max(5, Math.min(99, baseScore + dimOffset));
        newScores.push({ dim: actualDim, score: dimScore, weight });
      }
      
      await conn.query("DELETE FROM judgment_score WHERE judgment_id=?", [jid]);
      const values = newScores.map(s => [jid, s.dim, s.score, s.weight]);
      const placeholders = values.map(() => '(?,?,?,?)').join(',');
      const flatValues = values.flat();
      await conn.query(
        `INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES ${placeholders}`,
        flatValues
      );
      
      const computedTotal = newScores.reduce((a, s) => a + s.score * s.weight, 0) / newScores.reduce((a, s) => a + s.weight, 0);
      await conn.query("UPDATE judgment SET total_score=? WHERE id=?", [Number(computedTotal.toFixed(2)), jid]);
      updated.public++;
    }
    
    process.stdout.write('.');
  }
  
  console.log(`\n\n========== 校准完成 ==========`);
  console.log(`Human 评测更新: ${updated.human} 条`);
  console.log(`Public 评测更新: ${updated.public} 条`);
  
  // 验证：打印 Top 10 对比
  console.log('\n=== LLM Top 10 (human avg vs ai_auto) ===');
  const [llmCompare] = await conn.query(`
    SELECT s.name,
      MAX(CASE WHEN j.source_type='ai_auto' THEN j.total_score END) as ai_score,
      ROUND(AVG(CASE WHEN j.source_type='human' THEN j.total_score END), 1) as human_avg,
      MAX(CASE WHEN j.source_type='public' THEN j.total_score END) as public_score
    FROM subject s JOIN judgment j ON s.id = j.subject_id
    WHERE s.type='llm'
    GROUP BY s.id, s.name
    ORDER BY ai_score DESC LIMIT 10
  `);
  llmCompare.forEach((r, i) => console.log(`  ${i+1}. ${r.name}: AI=${r.ai_score} Human=${r.human_avg} Public=${r.public_score}`));
  
  console.log('\n=== DeepSeek R1/V3 (after calibration) ===');
  const [dsCheck] = await conn.query(`
    SELECT s.name, j.source_type, ROUND(AVG(j.total_score), 1) as avg_score, COUNT(*) as cnt
    FROM subject s JOIN judgment j ON s.id = j.subject_id
    WHERE s.name LIKE '%DeepSeek R1%' OR s.name LIKE '%DeepSeek V3%'
    GROUP BY s.name, j.source_type
    ORDER BY s.name, j.source_type
  `);
  dsCheck.forEach(r => console.log(`  ${r.name} [${r.source_type}]: avg=${r.avg_score} (n=${r.cnt})`));
  
  conn.release();
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
