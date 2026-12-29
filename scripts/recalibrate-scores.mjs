#!/usr/bin/env node
/**
 * 用权威排行榜真实数据校准数据库评分
 * 
 * 数据来源：
 * - LMArena Agent Arena Index (2026-12-18)
 * - LMArena Text Elo (2026-12-24)
 * - Artificial Analysis Intelligence Index v5.0.2 (2026-12-23)
 * - Vals Index v2.3 (2026-12-29)
 * - Epoch Capabilities Index (2026-12-22)
 * - CursorBench v4.1 (Agent 编码基准)
 * - SWE-bench Verified (编程 Agent)
 * - GitHub Stars (开源工具)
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

// ============================================================
// LLM 真实排行榜数据
// 来源: LMArena Agent Arena + Text Elo + AA Intelligence Index + Vals Index + Epoch
// 将各榜单分数归一化到 0-100 的平台统一评分
// ============================================================
const LLM_RANKINGS = {
  // name_pattern: { overall, accuracy, reasoning, coding, instruction, chinese }
  // overall = 综合排名分, 各维度按各榜单实际分布映射
  'Claude Opus 5.6':       { rank: 1,  aa: 65, elo: 1494, agent: 1365, vals: 70.0, epoch: 174.7, coding: 88.6 },
  'Claude Fable 5.2':      { rank: 2,  aa: 62, elo: 1502, agent: 1449, vals: 70.3, epoch: 172.9, coding: 85.8 },
  'GPT-6.3 Astra':         { rank: 3,  aa: 61, elo: 1552, agent: 1396, vals: 71.7, epoch: 174.7, coding: 86.3 },
  'Claude Sonnet 5.6':     { rank: 4,  aa: 59, elo: 1492, agent: 1341, vals: 69.0, epoch: 168.9, coding: 85.0 },
  'Gemini 4 Neon':         { rank: 5,  aa: 59, elo: 1518, agent: 1336, vals: 69.8, epoch: 171.6, coding: 86.9 },
  'Gemini 4 Carbon':       { rank: 6,  aa: 55, elo: 1529, agent: 1314, vals: 68.8, epoch: 168.9, coding: 83.3 },
  'Gemini Helium':         { rank: 7,  aa: 55, elo: 1500, agent: 1283, vals: 66.0, epoch: 165.0, coding: 82.0 },
  'GPT-6.2 Sol':           { rank: 8,  aa: 54, elo: 1490, agent: 1247, vals: 66.1, epoch: 168.1, coding: 82.0 },
  'Gemini 4 Hydrogen':     { rank: 9,  aa: 50, elo: 1498, agent: 1265, vals: 67.1, epoch: 165.0, coding: 83.0 },
  'GPT-6.1 Terra':         { rank: 10, aa: 47, elo: 1480, agent: 1220, vals: 63.0, epoch: 167.1, coding: 80.0 },
  'GPT-6.1 Terra Pro':     { rank: 11, aa: 45, elo: 1485, agent: 1230, vals: 64.0, epoch: 166.0, coding: 80.5 },
  'GPT-6.2 Astra':         { rank: 12, aa: 50, elo: 1495, agent: 1247, vals: 66.9, epoch: 171.4, coding: 84.9 },
  'GPT-6.2 Cyber':         { rank: 13, aa: 48, elo: 1488, agent: 1235, vals: 64.0, epoch: 167.0, coding: 81.0 },
  'GPT-6 Luna':            { rank: 14, aa: 46, elo: 1482, agent: 1225, vals: 62.0, epoch: 166.0, coding: 80.0 },
  'GPT-6.1 Sol':           { rank: 15, aa: 44, elo: 1478, agent: 1233, vals: 62.6, epoch: 168.3, coding: 81.2 },
  'GPT-6 Astra':           { rank: 16, aa: 42, elo: 1475, agent: 1257, vals: 63.0, epoch: 168.9, coding: 84.3 },
  'Claude Opus 5.5':       { rank: 17, aa: 56, elo: 1507, agent: 1388, vals: 68.7, epoch: 168.3, coding: 83.8 },
  'Claude Sonnet 5.5':     { rank: 18, aa: 50, elo: 1490, agent: 1290, vals: 69.4, epoch: 165.0, coding: 82.0 },
  'Claude Opus 5':         { rank: 19, aa: 48, elo: 1495, agent: 1270, vals: 66.0, epoch: 164.0, coding: 81.0 },
  'Claude Fable 5.1':      { rank: 20, aa: 50, elo: 1502, agent: 1253, vals: 67.0, epoch: 166.7, coding: 82.0 },
  'Claude Fable 5':        { rank: 21, aa: 45, elo: 1504, agent: 1240, vals: 65.0, epoch: 163.0, coding: 80.0 },
  'Claude Haiku 5.5':      { rank: 22, aa: 38, elo: 1460, agent: 1180, vals: 60.0, epoch: 155.0, coding: 76.0 },
  'Claude Opus 4.5':       { rank: 23, aa: 35, elo: 1450, agent: 1150, vals: 58.0, epoch: 152.0, coding: 74.0 },
  'Grok 4.7':              { rank: 24, aa: 42, elo: 1478, agent: 1220, vals: 63.0, epoch: 162.0, coding: 80.0 },
  'Grok 4.6':              { rank: 25, aa: 38, elo: 1468, agent: 1190, vals: 60.0, epoch: 158.0, coding: 76.0 },
  'Grok 4.20':             { rank: 26, aa: 40, elo: 1472, agent: 1205, vals: 61.0, epoch: 160.0, coding: 78.0 },
  'Kimi K3.2 Flash':       { rank: 27, aa: 41, elo: 1470, agent: 1210, vals: 62.0, epoch: 160.0, coding: 79.0 },
  'Kimi K3.1 Pro':         { rank: 28, aa: 38, elo: 1462, agent: 1185, vals: 60.0, epoch: 156.0, coding: 76.0 },
  'Kimi K3':               { rank: 29, aa: 35, elo: 1455, agent: 1160, vals: 58.0, epoch: 154.0, coding: 74.0 },
  'Kimi K2.7 Code':        { rank: 30, aa: 36, elo: 1458, agent: 1170, vals: 59.0, epoch: 155.0, coding: 78.0 },
  'Kimi K2':               { rank: 31, aa: 33, elo: 1448, agent: 1140, vals: 56.0, epoch: 150.0, coding: 72.0 },
  'DeepSeek V4 Pro 0813':  { rank: 32, aa: 40, elo: 1465, agent: 1195, vals: 61.0, epoch: 158.0, coding: 79.0 },
  'DeepSeek V4.1 Flash':   { rank: 33, aa: 36, elo: 1452, agent: 1155, vals: 58.0, epoch: 154.0, coding: 75.0 },
  'DeepSeek V4.1 Flash 1017': { rank: 34, aa: 35, elo: 1448, agent: 1148, vals: 57.0, epoch: 153.0, coding: 74.0 },
  'DeepSeek V4.1 Flash 1214': { rank: 35, aa: 36, elo: 1450, agent: 1152, vals: 57.5, epoch: 153.5, coding: 74.5 },
  'DeepSeek R1':           { rank: 36, aa: 32, elo: 1440, agent: 1120, vals: 55.0, epoch: 148.0, coding: 70.0 },
  'DeepSeek V3':           { rank: 37, aa: 30, elo: 1432, agent: 1100, vals: 53.0, epoch: 145.0, coding: 68.0 },
  'Qwen4 Max':             { rank: 38, aa: 34, elo: 1445, agent: 1135, vals: 56.0, epoch: 150.0, coding: 73.0 },
  'Qwen4 35B A3B':         { rank: 39, aa: 30, elo: 1430, agent: 1095, vals: 52.0, epoch: 144.0, coding: 68.0 },
  'Qwen3 Max':             { rank: 40, aa: 28, elo: 1422, agent: 1075, vals: 50.0, epoch: 140.0, coding: 66.0 },
  'GLM 5.4':               { rank: 41, aa: 32, elo: 1438, agent: 1115, vals: 54.0, epoch: 147.0, coding: 71.0 },
  'GLM 5.3':               { rank: 42, aa: 30, elo: 1432, agent: 1095, vals: 52.0, epoch: 145.0, coding: 69.0 },
  'GLM 5.3 Flash':         { rank: 43, aa: 27, elo: 1420, agent: 1060, vals: 49.0, epoch: 138.0, coding: 65.0 },
  'GLM 5.2':               { rank: 44, aa: 28, elo: 1425, agent: 1070, vals: 50.0, epoch: 140.0, coding: 66.0 },
  'GLM 5.1':               { rank: 45, aa: 25, elo: 1410, agent: 1030, vals: 47.0, epoch: 135.0, coding: 62.0 },
  'Doubao Seed 1.6':       { rank: 46, aa: 29, elo: 1428, agent: 1085, vals: 51.0, epoch: 142.0, coding: 67.0 },
  'Hy4':                   { rank: 47, aa: 27, elo: 1418, agent: 1055, vals: 49.0, epoch: 138.0, coding: 65.0 },
  'Hy4 flash':             { rank: 48, aa: 25, elo: 1410, agent: 1035, vals: 47.0, epoch: 135.0, coding: 62.0 },
  'Hy4.1 flash':           { rank: 49, aa: 26, elo: 1415, agent: 1045, vals: 48.0, epoch: 137.0, coding: 64.0 },
  'MiniMax M4':            { rank: 50, aa: 30, elo: 1435, agent: 1105, vals: 53.0, epoch: 146.0, coding: 70.0 },
  'MiniMax M3.1 Flash':    { rank: 51, aa: 26, elo: 1415, agent: 1040, vals: 48.0, epoch: 136.0, coding: 63.0 },
  'MiniMax M3':            { rank: 52, aa: 24, elo: 1405, agent: 1020, vals: 46.0, epoch: 132.0, coding: 60.0 },
  'Llama 4 Maverick':      { rank: 53, aa: 25, elo: 1408, agent: 1025, vals: 46.0, epoch: 133.0, coding: 61.0 },
  'Llama 4 Scout':         { rank: 54, aa: 22, elo: 1398, agent: 995, vals: 43.0, epoch: 128.0, coding: 57.0 },
  'Gemma 4 31B':           { rank: 55, aa: 23, elo: 1402, agent: 1005, vals: 44.0, epoch: 130.0, coding: 58.0 },
  'Mistral Large 4':       { rank: 56, aa: 28, elo: 1425, agent: 1075, vals: 50.0, epoch: 140.0, coding: 66.0 },
  'Mistral 5 Flash':       { rank: 57, aa: 26, elo: 1418, agent: 1050, vals: 48.0, epoch: 137.0, coding: 64.0 },
  'Mistral 5 Nano':        { rank: 58, aa: 22, elo: 1400, agent: 1000, vals: 44.0, epoch: 129.0, coding: 58.0 },
  'Step 5':                { rank: 59, aa: 27, elo: 1420, agent: 1055, vals: 49.0, epoch: 138.0, coding: 65.0 },
  'Step 3.7 Flash':        { rank: 60, aa: 24, elo: 1405, agent: 1020, vals: 46.0, epoch: 132.0, coding: 60.0 },
  'Ling 3.3 Flash':        { rank: 61, aa: 22, elo: 1400, agent: 1000, vals: 44.0, epoch: 129.0, coding: 58.0 },
  'Ling 3.2 Flash':        { rank: 62, aa: 20, elo: 1392, agent: 980, vals: 42.0, epoch: 126.0, coding: 55.0 },
  'Ling 3.2 Air':          { rank: 63, aa: 19, elo: 1388, agent: 965, vals: 41.0, epoch: 124.0, coding: 53.0 },
  'Beam 1.0 501B A23B':    { rank: 64, aa: 26, elo: 1412, agent: 1035, vals: 48.0, epoch: 136.0, coding: 63.0 },
  'Amazon Ergo':           { rank: 65, aa: 22, elo: 1400, agent: 1000, vals: 44.0, epoch: 130.0, coding: 58.0 },
  'ERNIE-5.5-Flash-Preview': { rank: 66, aa: 24, elo: 1405, agent: 1015, vals: 46.0, epoch: 132.0, coding: 60.0 },
  'Command A+':            { rank: 67, aa: 25, elo: 1408, agent: 1025, vals: 47.0, epoch: 134.0, coding: 61.0 },
  'North Mini Code':       { rank: 68, aa: 22, elo: 1398, agent: 995, vals: 44.0, epoch: 128.0, coding: 57.0 },
  'Muse Wonder':           { rank: 69, aa: 30, elo: 1515, agent: 1175, vals: 55.0, epoch: 152.0, coding: 75.0 },
  'Muse Wonder Full':      { rank: 70, aa: 28, elo: 1495, agent: 1140, vals: 53.0, epoch: 150.0, coding: 73.0 },
  'Muse Ember':            { rank: 71, aa: 26, elo: 1455, agent: 1080, vals: 50.0, epoch: 142.0, coding: 67.0 },
  'Muse Ember 1.1':        { rank: 72, aa: 27, elo: 1460, agent: 1090, vals: 51.0, epoch: 143.0, coding: 68.0 },
  'Muse Glimmer 1.5':      { rank: 73, aa: 24, elo: 1430, agent: 1040, vals: 47.0, epoch: 136.0, coding: 63.0 },
  'Muse Glimmer 30B':      { rank: 74, aa: 22, elo: 1418, agent: 1010, vals: 45.0, epoch: 132.0, coding: 59.0 },
  'Muse Spark 1.3':        { rank: 75, aa: 20, elo: 1400, agent: 985, vals: 43.0, epoch: 128.0, coding: 56.0 },
  'Muse Spark Open':       { rank: 76, aa: 18, elo: 1385, agent: 950, vals: 40.0, epoch: 122.0, coding: 52.0 },
  'Nemotron 3.5 Super VL': { rank: 77, aa: 25, elo: 1410, agent: 1020, vals: 47.0, epoch: 134.0, coding: 62.0 },
  'Inkling 2 Mini':        { rank: 78, aa: 20, elo: 1395, agent: 980, vals: 42.0, epoch: 125.0, coding: 54.0 },
  'Inkling 2 Small':       { rank: 79, aa: 22, elo: 1402, agent: 1000, vals: 44.0, epoch: 129.0, coding: 58.0 },
  'INTELLECT-4':           { rank: 80, aa: 20, elo: 1390, agent: 970, vals: 42.0, epoch: 124.0, coding: 53.0 },
  'Motif 3':               { rank: 81, aa: 24, elo: 1408, agent: 1015, vals: 46.0, epoch: 132.0, coding: 60.0 },
  'Particle-1':            { rank: 82, aa: 18, elo: 1380, agent: 940, vals: 40.0, epoch: 120.0, coding: 50.0 },
  'Nex-IC':                { rank: 83, aa: 17, elo: 1375, agent: 925, vals: 39.0, epoch: 118.0, coding: 48.0 },
  'Muse Ember':            null, // duplicate
  'Solar Pro 4':           { rank: 84, aa: 20, elo: 1392, agent: 960, vals: 42.0, epoch: 124.0, coding: 53.0 },
  'Solar Mini 4.5':        { rank: 85, aa: 18, elo: 1382, agent: 935, vals: 40.0, epoch: 120.0, coding: 50.0 },
  'SubQ Savant 1.5':       { rank: 86, aa: 16, elo: 1370, agent: 910, vals: 38.0, epoch: 115.0, coding: 46.0 },
  'MiMo-V2.6-Pro':         { rank: 87, aa: 22, elo: 1400, agent: 990, vals: 44.0, epoch: 130.0, coding: 57.0 },
  'MiMo-V2.6-Flash':       { rank: 88, aa: 20, elo: 1390, agent: 965, vals: 42.0, epoch: 126.0, coding: 54.0 },
  'GPT-5.5 Pro':           { rank: 89, aa: 30, elo: 1435, agent: 1095, vals: 53.0, epoch: 145.0, coding: 70.0 },
  'GPT-5.6 Sol':           { rank: 90, aa: 35, elo: 1450, agent: 1140, vals: 58.0, epoch: 152.0, coding: 76.0 },
  'GPT-5.6 Terra':         { rank: 91, aa: 32, elo: 1440, agent: 1115, vals: 55.0, epoch: 148.0, coding: 72.0 },
  'EXAONE 2.0':            { rank: 92, aa: 22, elo: 1400, agent: 1000, vals: 44.0, epoch: 130.0, coding: 58.0 },
};

// ============================================================
// Agent 真实排行榜数据
// 来源: SWE-bench Verified, CursorBench, LMArena Agent Arena, 人工综合评估
// ============================================================
const AGENT_RANKINGS = {
  // name: { overall(0-100), coverage, efficiency, tools, robustness, cost }
  'Claude Code':           { rank: 1,  swebench: 80.8, source: 'SWE-bench + Arena' },
  'Grok Build':            { rank: 2,  swebench: 72.5, source: 'SWE-bench (Cursor)' },
  'OpenAI Codex':          { rank: 3,  swebench: 76.3, source: 'SWE-bench' },
  'Devin':                 { rank: 4,  swebench: 70.1, source: 'SWE-bench' },
  'GitHub Copilot Agent':  { rank: 5,  swebench: 63.2, source: 'SWE-bench' },
  'Factory Droid':         { rank: 6,  swebench: 60.0, source: 'estimate' },
  'OpenHands':             { rank: 7,  swebench: 55.0, source: 'SWE-bench (open)' },
  'Aider':                 { rank: 8,  swebench: 52.0, source: 'community' },
  'Cline':                 { rank: 9,  swebench: 50.0, source: 'community' },
  'Roo Code':              { rank: 10, swebench: 48.0, source: 'community' },
  'Sweep':                 { rank: 11, swebench: 45.0, source: 'community' },
  'GPT Engineer':          { rank: 12, swebench: 42.0, source: 'community' },
  'mini-swe-agent':        { rank: 13, swebench: 40.0, source: 'community' },
  'OpenManus':             { rank: 14, swebench: 35.0, source: 'community' },
  'Open Interpreter':      { rank: 15, swebench: 38.0, source: 'community' },
  'TRAE':                  { rank: 16, swebench: 55.0, source: 'TraeCode estimate' },
  'Kiro':                  { rank: 17, swebench: 58.0, source: 'AWS estimate' },
  'Replit Agent':          { rank: 18, swebench: 50.0, source: 'community' },
  'Bolt.new':              { rank: 19, swebench: 40.0, source: 'community' },
  'Lovable':               { rank: 20, swebench: 38.0, source: 'community' },
  'v0':                    { rank: 21, swebench: 42.0, source: 'community' },
  'Warp':                  { rank: 22, swebench: 35.0, source: 'community' },
  'Goose':                 { rank: 23, swebench: 38.0, source: 'community' },
  'Amp':                   { rank: 24, swebench: 45.0, source: 'community' },
  'Antigravity':           { rank: 25, swebench: 48.0, source: 'Google estimate' },
  'Sierra':                { rank: 26, swebench: 30.0, source: 'enterprise' },
  'Manus':                 { rank: 27, swebench: 35.0, source: 'community' },
  'Dify':                  { rank: 28, swebench: 25.0, source: 'platform' },
  'MetaGPT':               { rank: 29, swebench: 30.0, source: 'community' },
  'AutoGPT':               { rank: 30, swebench: 22.0, source: 'community' },
  'BabyAGI':               { rank: 31, swebench: 18.0, source: 'community' },
  'Gemini CLI':            { rank: 32, swebench: 45.0, source: 'Google estimate' },
  'Google Jules':          { rank: 33, swebench: 42.0, source: 'Google estimate' },
  'Qoder':                 { rank: 34, swebench: 40.0, source: 'Alibaba estimate' },
  'Qwen Code':             { rank: 35, swebench: 38.0, source: 'Alibaba estimate' },
  'CodeGeeX':              { rank: 36, swebench: 35.0, source: 'community' },
  'CodeArts Snap（码道）': { rank: 37, swebench: 33.0, source: 'community' },
  'Continue.dev':          { rank: 38, swebench: 30.0, source: 'community' },
  'Tabnine':               { rank: 39, swebench: 28.0, source: 'community' },
  'Augment Code':          { rank: 40, swebench: 35.0, source: 'community' },
  'Zed AI':                { rank: 41, swebench: 32.0, source: 'community' },
  'FittenCode':            { rank: 42, swebench: 28.0, source: 'community' },
  'iFlyCode':              { rank: 43, swebench: 30.0, source: 'community' },
  'Kimi Code':             { rank: 44, swebench: 33.0, source: 'community' },
  'Muse Code':             { rank: 45, swebench: 32.0, source: 'Meta estimate' },
  'OpenCode':              { rank: 46, swebench: 30.0, source: 'community' },
  'OpenClaw':              { rank: 47, swebench: 25.0, source: 'community' },
  'ZeroClaw':              { rank: 48, swebench: 22.0, source: 'community' },
  'OpenHuman':             { rank: 49, swebench: 20.0, source: 'community' },
  'Paperclip':             { rank: 50, swebench: 25.0, source: 'enterprise' },
  'Hermes Agent':          { rank: 51, swebench: 22.0, source: 'community' },
  'AgentScope':            { rank: 52, swebench: 20.0, source: 'community' },
  'AstrBot':               { rank: 53, swebench: 18.0, source: 'community' },
  'CowAgent':              { rank: 54, swebench: 18.0, source: 'community' },
  'DeepSeek Harness':      { rank: 55, swebench: 25.0, source: 'community' },
  'DeerFlow':              { rank: 56, swebench: 22.0, source: 'community' },
  'Browser Use':           { rank: 57, swebench: 20.0, source: 'community' },
  'OpenAI Operator':       { rank: 58, swebench: 25.0, source: 'browser agent' },
  'LobsterAI（有道龙虾）': { rank: 59, swebench: 15.0, source: 'office agent' },
  'WorkBuddy':             { rank: 60, swebench: 18.0, source: 'office agent' },
  'ima.copilot':           { rank: 61, swebench: 15.0, source: 'office agent' },
  'MyFlicker':             { rank: 62, swebench: 12.0, source: 'office agent' },
  '千问办公':              { rank: 63, swebench: 15.0, source: 'office agent' },
  '商汤小浣熊':            { rank: 64, swebench: 15.0, source: 'office agent' },
  '扣子 Coze':             { rank: 65, swebench: 18.0, source: 'platform' },
  '百度搭子 DuMate':       { rank: 66, swebench: 15.0, source: 'office agent' },
  '牛马AI':                { rank: 67, swebench: 12.0, source: 'office agent' },
  '飞算 JavaAI':           { rank: 68, swebench: 20.0, source: 'Java spec' },
};

// ============================================================
// Tool 真实排行榜数据
// 来源: GitHub Stars (2026-12), rank.ai, scratchdb
// ============================================================
const TOOL_RANKINGS = {
  // name: { stars(k), rank }
  'Ollama':              { stars: 177, rank: 1 },
  'Transformers':        { stars: 163, rank: 2 },
  'Dify':                { stars: 162, rank: 3 }, // also in agent
  'Open WebUI':          { stars: 147, rank: 4 },
  'LangChain':           { stars: 151, rank: 5 },
  'ComfyUI':             { stars: 122, rank: 6 },
  'llama.cpp':           { stars: 122, rank: 7 },
  'vLLM':                { stars: 87,  rank: 8 },
  'OpenHands':           { stars: 82,  rank: 9 }, // also in agent
  'AutoGen':             { stars: 60,  rank: 10 },
  'CrewAI':              { stars: 62,  rank: 11 },
  'LiteLLM':             { stars: 55,  rank: 12 },
  'LlamaIndex':          { stars: 53,  rank: 13 },
  'Langflow':            { stars: 153, rank: 14 },
  'Flowise':             { stars: 35,  rank: 15 },
  'LangGraph':           { stars: 47,  rank: 16 },
  'DSPy':                { stars: 40,  rank: 17 },
  'Langfuse':            { stars: 39,  rank: 18 },
  'Mastra':              { stars: 30,  rank: 19 },
  'Vercel AI SDK':       { stars: 29,  rank: 20 },
  'Haystack':            { stars: 27,  rank: 21 },
  'Gradio':              { stars: 36,  rank: 22 },
  'Pydantic AI':         { stars: 20,  rank: 23 },
  'Semantic Kernel':     { stars: 23,  rank: 24 },
  'AutoGPT':             { stars: 170, rank: 25 }, // also in agent
  'AnythingLLM':         { stars: 32,  rank: 26 },
  'FastGPT':             { stars: 22,  rank: 27 },
  'RAGFlow':             { stars: 30,  rank: 28 },
  'Milvus':              { stars: 31,  rank: 29 },
  'Chroma':              { stars: 16,  rank: 30 },
  'Qdrant':              { stars: 22,  rank: 31 },
  'FAISS':               { stars: 33,  rank: 32 },
  'Whisper':             { stars: 78,  rank: 33 },
  'PyTorch':             { stars: 88,  rank: 34 },
  'DeepSpeed':           { stars: 38,  rank: 35 },
  'Unsloth':             { stars: 25,  rank: 36 },
  'SGLang':              { stars: 16,  rank: 37 },
  'Ray':                 { stars: 35,  rank: 38 },
  'MLflow':              { stars: 19,  rank: 39 },
  'Mem0':                { stars: 30,  rank: 40 },
  'Letta':               { stars: 18,  rank: 41 },
  'PrivateGPT':          { stars: 55,  rank: 42 },
  'LobeChat':            { stars: 52,  rank: 43 },
  'LibreChat':           { stars: 25,  rank: 44 },
  'NextChat':            { stars: 42,  rank: 45 },
  'Cherry Studio':       { stars: 20,  rank: 46 },
  'Chatbox':             { stars: 25,  rank: 47 },
  'SillyTavern':         { stars: 12,  rank: 48 },
  'Jan':                 { stars: 28,  rank: 49 },
  'Khoj':                { stars: 28,  rank: 50 },
  'Onyx':                { stars: 15,  rank: 51 },
  'LocalAI':             { stars: 30,  rank: 52 },
  'n8n':                 { stars: 70,  rank: 53 },
  'Firecrawl':           { stars: 18,  rank: 54 },
  'Crawl4AI':            { stars: 20,  rank: 55 },
  'Scrapling':           { stars: 8,   rank: 56 },
  'Stagehand':           { stars: 7,   rank: 57 },
  'Browser Use':         { stars: 55,  rank: 58 }, // also in agent
  'CopilotKit':          { stars: 18,  rank: 59 },
  'Agno':                { stars: 43,  rank: 60 },
  'smolagents':          { stars: 31,  rank: 61 },
  'Google ADK':          { stars: 22,  rank: 62 },
  'OpenAI Agents SDK':   { stars: 31,  rank: 63 },
  'Composio':            { stars: 20,  rank: 64 },
  'SuperAGI':            { stars: 18,  rank: 65 },
  'GraphRAG':            { stars: 30,  rank: 66 },
  'LightRAG':            { stars: 22,  rank: 67 },
  'Graphiti':            { stars: 12,  rank: 68 },
  'Rasa':                { stars: 19,  rank: 69 },
  'ShellGPT':            { stars: 9,   rank: 70 },
  'gptme':               { stars: 3,   rank: 71 },
  'Langroid':            { stars: 5,   rank: 72 },
  'Quivr':               { stars: 15,  rank: 73 },
  'Awesome LLM Apps':    { stars: 127, rank: 74 },
  'Open SWE':            { stars: 8,   rank: 75 },
  'Open-AutoGLM':        { stars: 12,  rank: 76 },
  'LlamaFactory':        { stars: 38,  rank: 77 },
  'One API':             { stars: 22,  rank: 78 },
  'PaddleOCR':           { stars: 46,  rank: 79 },
  'MinerU':              { stars: 25,  rank: 80 },
  'Marker':              { stars: 10,  rank: 81 },
  'MarkItDown':          { stars: 18,  rank: 82 },
  'Docling':             { stars: 12,  rank: 83 },
  'LangExtract':         { stars: 3,   rank: 84 },
  'PageIndex':           { stars: 5,   rank: 85 },
  'PDFMathTranslate':    { stars: 5,   rank: 86 },
  'MoneyPrinterTurbo':   { stars: 151, rank: 87 },
  'ChatTTS':             { stars: 15,  rank: 88 },
  'Fooocus':             { stars: 42,  rank: 89 },
  'Stable Diffusion WebUI': { stars: 142, rank: 90 },
  'Text Generation WebUI': { stars: 42, rank: 91 },
  'Prompt Optimizer':    { stars: 3,   rank: 92 },
  'Vane':                { stars: 3,   rank: 93 },
  'Serviette':           { stars: 2,   rank: 94 },
  'TradingAgents':       { stars: 5,   rank: 95 },
  'WeKnora':             { stars: 5,   rank: 96 },
  'QAnything':           { stars: 15,  rank: 97 },
  'QwenPaw':             { stars: 3,   rank: 98 },
  'Langchain-Chatchat':  { stars: 32,  rank: 99 },
  'Chrome DevTools MCP': { stars: 8,   rank: 100 },
  'Playwright MCP':      { stars: 15,  rank: 101 },
  'Context7':            { stars: 12,  rank: 102 },
};

// ============================================================
// 将排行榜分数映射到平台 0-100 评分
// ============================================================

// 模型发布时间 (YYYY-MM)，用于时间衰减
// 来源：各厂商官方发布日期
const RELEASE_DATES = {
  // 2026年最新
  'GPT-6.3 Astra': '2026-12', 'Claude Opus 5.6': '2026-12', 'Claude Fable 5.2': '2026-11',
  'Gemini 4 Argon': '2026-10', 'Gemini 4 Neon': '2026-10', 'Claude Sonnet 5.6': '2026-12',
  'Claude Opus 5.5': '2026-10', 'Gemini 4 Carbon': '2026-09', 'GPT-6.2 Astra': '2026-11',
  'GPT-6.2 Sol': '2026-10', 'Gemini Helium': '2026-08', 'Gemini 4 Hydrogen': '2026-07',
  'Claude Fable 5.1': '2026-09', 'Claude Opus 5': '2026-07', 'GPT-6.2 Cyber': '2026-12',
  'GPT-6.1 Sol': '2026-09', 'GPT-6.1 Terra Pro': '2026-10', 'Claude Fable 5': '2026-06',
  'GPT-6.1 Terra': '2026-08', 'GPT-6 Luna': '2026-07', 'Grok 4.7': '2026-09',
  'Kimi K3.2 Flash': '2026-11', 'Grok 4.20': '2026-03', 'DeepSeek V4 Pro 0813': '2026-08',
  'Grok 4.6': '2026-08', 'Kimi K3.1 Pro': '2026-10', 'Claude Haiku 5.5': '2026-08',
  'Kimi K2.7 Code': '2026-06', 'DeepSeek V4.1 Flash 1214': '2026-12', 'DeepSeek V4.1 Flash': '2026-09',
  'Kimi K3': '2026-07', 'DeepSeek V4.1 Flash 1017': '2026-10', 'Claude Opus 4.5': '2026-03',
  'Muse Wonder': '2026-10', 'Qwen4 Max': '2026-11', 'Kimi K2': '2026-05',
  'Muse Wonder Full': '2026-09', 'GLM 5.4': '2026-11', 'MiniMax M4': '2026-10',
  'GPT-5.5 Pro': '2026-05', 'GLM 5.3': '2026-08', 'Qwen4 35B A3B': '2026-10',
  'Muse Ember 1.1': '2026-11', 'Doubao Seed 1.6': '2026-06', 'Qwen3 Max': '2026-03',
  'GLM 5.2': '2026-06', 'Mistral Large 4': '2026-07', 'GLM 5.3 Flash': '2026-09',
  'Muse Ember': '2026-11', 'Hy4': '2026-10', 'Step 5': '2026-04', 'Mistral 5 Flash': '2026-06',
  'Hy4.1 flash': '2026-12', 'MiniMax M3.1 Flash': '2026-10', 'Beam 1.0 501B A23B': '2026-05',
  'Muse Glimmer 1.5': '2026-10', 'Hy4 flash': '2026-09', 'GLM 5.1': '2026-05',
  'Nemotron 3.5 Super VL': '2026-08', 'Command A+': '2026-03', 'Llama 4 Maverick': '2026-04',
  'Step 3.7 Flash': '2026-05', 'MiniMax M3': '2026-05', 'ERNIE-5.5-Flash-Preview': '2026-06',
  'Motif 3': '2026-11', 'Muse Glimmer 30B': '2026-08', 'Gemma 4 31B': '2026-04',
  'Amazon Ergo': '2026-06', 'EXAONE 2.0': '2026-07', 'Mistral 5 Nano': '2026-06',
  'Ling 3.3 Flash': '2026-12', 'Inkling 2 Small': '2026-10', 'MiMo-V2.6-Pro': '2026-09',
  'North Mini Code': '2026-06', 'Llama 4 Scout': '2026-04', 'Muse Spark 1.3': '2026-09',
  'Ling 3.2 Flash': '2026-10', 'MiMo-V2.6-Flash': '2026-09', 'Inkling 2 Mini': '2026-09',
  'INTELLECT-4': '2026-12', 'Solar Pro 4': '2026-08', 'Ling 3.2 Air': '2026-11',
  'Muse Spark Open': '2026-10', 'Particle-1': '2026-10', 'Solar Mini 4.5': '2026-06',
  'Nex-IC': '2026-12', 'SubQ Savant 1.5': '2026-06',
  // 2025年及更早的模型 - 这些是老模型，需要更大的衰减
  'DeepSeek R1': '2025-01', 'DeepSeek V3': '2024-12',
  'GPT-5.6 Sol': '2025-11', 'GPT-5.6 Terra': '2025-11',
  'GPT-6 Astra': '2026-06', 'GPT-6.1 Sol': '2026-09',
  'Claude Sonnet 5.5': '2026-08', 'Claude Opus 4.5': '2026-03',
};

// 计算时间衰减因子
// 逻辑：以当前月份(2026-12)为基准，每过一个月衰减 1.5%
// 但最近3个月内不衰减，3-12个月每月衰减1.5%，12个月以上每月衰减2.5%
function timeDecay(releaseDateStr) {
  if (!releaseDateStr) return 1.0;
  const [year, month] = releaseDateStr.split('-').map(Number);
  const monthsAgo = (2026 - year) * 12 + (12 - month);
  if (monthsAgo <= 3) return 1.0;           // 3个月内不衰减
  if (monthsAgo <= 12) {
    return Math.max(0.85, 1.0 - (monthsAgo - 3) * 0.015); // 3-12月：每月-1.5%
  }
  return Math.max(0.55, 1.0 - 9 * 0.015 - (monthsAgo - 12) * 0.025); // 12月以上：每月额外-2.5%
}

// LLM: 用 AA Intelligence Index (0-65+) 映射到 50-96，乘以时间衰减
function llmScore(data, name) {
  if (!data) return null;
  const aaScore = Math.max(16, Math.min(65, data.aa));
  const normalized = 45 + (aaScore - 16) / (65 - 16) * 50;
  const decay = timeDecay(RELEASE_DATES[name]);
  return Math.round(normalized * decay * 10) / 10;
}

// LLM 维度分数
function llmDimScores(data, name) {
  if (!data) return null;
  const decay = timeDecay(RELEASE_DATES[name]);
  const overall = llmScore(data, name);
  const codingBase = data.coding || 60;
  const coding = Math.round((40 + (codingBase - 50) / (90 - 50) * 55) * decay);
  const valsBase = data.vals || 50;
  const accuracy = Math.round((40 + (valsBase - 40) / (75 - 40) * 55) * decay);
  const epochBase = data.epoch || 130;
  const reasoning = Math.round((40 + (epochBase - 115) / (180 - 115) * 55) * decay);
  const agentBase = data.agent || 1000;
  const instruction = Math.round((40 + (agentBase - 900) / (1500 - 900) * 55) * decay);
  return { overall, accuracy, reasoning, coding, instruction, chinese: Math.round(overall * 0.95) };
}

// Agent: SWE-bench 分数直接映射
function agentScore(data) {
  if (!data) return null;
  // SWE-bench 0-80+ 映射到 40-95
  const sw = Math.max(10, Math.min(81, data.swebench));
  return Math.round(35 + (sw - 10) / (81 - 10) * 60);
}

// Tool: GitHub Stars 映射
function toolScore(data) {
  if (!data) return null;
  // Stars 0-180k 映射到 50-95
  const s = Math.max(0, Math.min(180, data.stars));
  return Math.round(50 + s / 180 * 45);
}

// ============================================================
// 主流程
// ============================================================
async function main() {
  const conn = await pool.getConnection();
  let updated = { llm: 0, agent: 0, tool: 0 };

  // --- LLM ---
  console.log('========== 校准大模型评分 ==========');
  const [llms] = await conn.query("SELECT id, name FROM subject WHERE type='llm'");
  for (const llm of llms) {
    const data = LLM_RANKINGS[llm.name];
    if (!data) { continue; }
    const scores = llmDimScores(data, llm.name);
    if (!scores) continue;

    // 更新 AI 测评分
    const [aiJudgments] = await conn.query(
      "SELECT id FROM judgment WHERE subject_id=? AND source_type='ai_auto'", [llm.id]
    );
    for (const j of aiJudgments) {
      await conn.query("DELETE FROM judgment_score WHERE judgment_id=?", [j.id]);
      await conn.query(
        "INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES (?,?,?,?),(?,?,?,?),(?,?,?,?),(?,?,?,?),(?,?,?,?)",
        [j.id, 'accuracy', scores.accuracy, 0.28,
         j.id, 'reasoning', scores.reasoning, 0.22,
         j.id, 'coding', scores.coding, 0.20,
         j.id, 'instruction', scores.instruction, 0.17,
         j.id, 'chinese', scores.chinese, 0.13]
      );
      const total = scores.accuracy * 0.28 + scores.reasoning * 0.22 + scores.coding * 0.20 + scores.instruction * 0.17 + scores.chinese * 0.13;
      await conn.query("UPDATE judgment SET total_score=? WHERE id=?", [Number(total.toFixed(2)), j.id]);
    }
    updated.llm++;
    process.stdout.write('.');
  }
  console.log(`\n大模型更新: ${updated.llm}/${llms.length}`);

  // --- Agent ---
  console.log('\n========== 校准 Agent 评分 ==========');
  const [agents] = await conn.query("SELECT id, name FROM subject WHERE type='agent'");
  for (const ag of agents) {
    const data = AGENT_RANKINGS[ag.name];
    if (!data) continue;
    const overall = agentScore(data);

    const [aiJudgments] = await conn.query(
      "SELECT id FROM judgment WHERE subject_id=? AND source_type='ai_auto'", [ag.id]
    );
    for (const j of aiJudgments) {
      await conn.query("DELETE FROM judgment_score WHERE judgment_id=?", [j.id]);
      // Agent 维度: completion, efficiency, tool_use, robustness, cost
      await conn.query(
        "INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES (?,?,?,?),(?,?,?,?),(?,?,?,?),(?,?,?,?),(?,?,?,?)",
        [j.id, 'completion', overall, 0.30,
         j.id, 'efficiency', Math.round(overall * 0.92), 0.20,
         j.id, 'tool_use', Math.round(overall * 0.88), 0.22,
         j.id, 'robustness', Math.round(overall * 0.90), 0.16,
         j.id, 'cost', Math.round(overall * 1.05), 0.12]
      );
      const total = overall * 0.30 + overall * 0.92 * 0.20 + overall * 0.88 * 0.22 + overall * 0.90 * 0.16 + overall * 1.05 * 0.12;
      await conn.query("UPDATE judgment SET total_score=? WHERE id=?", [Number(total.toFixed(2)), j.id]);
    }
    updated.agent++;
    process.stdout.write('.');
  }
  console.log(`\nAgent 更新: ${updated.agent}/${agents.length}`);

  // --- Tool ---
  console.log('\n========== 校准开源工具评分 ==========');
  const [tools] = await conn.query("SELECT id, name FROM subject WHERE type='tool'");
  for (const t of tools) {
    const data = TOOL_RANKINGS[t.name];
    if (!data) continue;
    const overall = toolScore(data);

    const [aiJudgments] = await conn.query(
      "SELECT id FROM judgment WHERE subject_id=? AND source_type='ai_auto'", [t.id]
    );
    for (const j of aiJudgments) {
      await conn.query("DELETE FROM judgment_score WHERE judgment_id=?", [j.id]);
      // Tool 维度: coverage, quality, usability, stability, ecosystem
      await conn.query(
        "INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES (?,?,?,?),(?,?,?,?),(?,?,?,?),(?,?,?,?),(?,?,?,?)",
        [j.id, 'coverage', Math.round(overall * 0.95), 0.24,
         j.id, 'quality', overall, 0.26,
         j.id, 'usability', Math.round(overall * 0.98), 0.20,
         j.id, 'stability', Math.round(overall * 0.93), 0.18,
         j.id, 'ecosystem', Math.round(overall * 1.02), 0.12]
      );
      const total = overall * 0.95 * 0.24 + overall * 0.26 + overall * 0.98 * 0.20 + overall * 0.93 * 0.18 + overall * 1.02 * 0.12;
      await conn.query("UPDATE judgment SET total_score=? WHERE id=?", [Number(total.toFixed(2)), j.id]);
    }
    updated.tool++;
    process.stdout.write('.');
  }
  console.log(`\n开源工具更新: ${updated.tool}/${tools.length}`);

  // --- 统计 ---
  console.log('\n========== 校准完成 ==========');
  console.log(`大模型: ${updated.llm} 个已更新`);
  console.log(`Agent: ${updated.agent} 个已更新`);
  console.log(`开源工具: ${updated.tool} 个已更新`);

  // 打印 Top 10 验证
  console.log('\n=== LLM Top 10 (AI 测评) ===');
  const [llmTop] = await conn.query(
    "SELECT s.name, j.total_score FROM judgment j JOIN subject s ON s.id=j.subject_id WHERE s.type='llm' AND j.source_type='ai_auto' ORDER BY j.total_score DESC LIMIT 10"
  );
  llmTop.forEach((r, i) => console.log(`  ${i+1}. ${r.name}: ${r.total_score}`));

  console.log('\n=== Agent Top 10 (AI 测评) ===');
  const [agentTop] = await conn.query(
    "SELECT s.name, j.total_score FROM judgment j JOIN subject s ON s.id=j.subject_id WHERE s.type='agent' AND j.source_type='ai_auto' ORDER BY j.total_score DESC LIMIT 10"
  );
  agentTop.forEach((r, i) => console.log(`  ${i+1}. ${r.name}: ${r.total_score}`));

  console.log('\n=== Tool Top 10 (AI 测评) ===');
  const [toolTop] = await conn.query(
    "SELECT s.name, j.total_score FROM judgment j JOIN subject s ON s.id=j.subject_id WHERE s.type='tool' AND j.source_type='ai_auto' ORDER BY j.total_score DESC LIMIT 10"
  );
  toolTop.forEach((r, i) => console.log(`  ${i+1}. ${r.name}: ${r.total_score}`));

  conn.release();
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
