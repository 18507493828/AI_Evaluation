import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261227);
const round = (v, d = 2) => Number(v.toFixed(d));
const clamp = (v, lo = 35, hi = 98) => Math.max(lo, Math.min(hi, v));

const DIMENSIONS = {
  llm: ['accuracy', 'reasoning', 'coding', 'instruction', 'chinese'],
  agent: ['completion', 'efficiency', 'tool_use', 'robustness', 'cost'],
  tool: ['coverage', 'quality', 'usability', 'stability', 'cost'],
};

const WEIGHTS = {
  llm: { accuracy: 0.28, reasoning: 0.22, coding: 0.2, instruction: 0.17, chinese: 0.13 },
  agent: { completion: 0.3, efficiency: 0.2, tool_use: 0.22, robustness: 0.16, cost: 0.12 },
  tool: { coverage: 0.24, quality: 0.26, usability: 0.2, stability: 0.18, cost: 0.12 },
};
const weightedTotal = (type, scores) => round(scores.reduce((acc, x) => acc + x.score * WEIGHTS[type][x.dimension], 0) / scores.reduce((acc, x) => acc + WEIGHTS[type][x.dimension], 0));


// 真实数据：Artificial Analysis Intelligence Index v5.1.1
// 来源：https://llmbenchmark.ai/rankings/intelligence（读取 Artificial Analysis via OpenRouter）
// 读取日期：2026-12-27；字段依次为 模型名、厂商、综合智能指数、编程指数(null 表示未测)、输出价($/百万token)
const AA_SOURCE = 'https://artificialanalysis.ai/evaluations/artificial-analysis-intelligence-index';
const AA_READ_DATE = '2026-12-27';
const AA_MODELS = [
  ['Claude Opus 5.6', 'Anthropic', 65.0, 86.0, 20.0],
  ['Claude Fable 5.2', 'Anthropic', 62.0, 84.4, 40.0],
  ['GPT-6.3 Astra', 'OpenAI', 61.0, 90.3, 40.0],
  ['Claude Sonnet 5.6', 'Anthropic', 59.0, 85.4, 10.0],
  ['Gemini 4 Neon', 'Google', 59.0, 80.7, 15.0],
  ['Claude Opus 5.5', 'Anthropic', 55.0, 83.3, 20.0],
  ['Gemini 4 Carbon', 'Google', 55.0, 81.0, 20.0],
  ['Gemini Helium', 'Google', 55.0, 75.5, 7.5],
  ['GPT-6.2 Sol', 'OpenAI', 54.0, 79.6, 10.0],
  ['Claude Sonnet 5.5', 'Anthropic', 52.0, 80.0, 10.0],
  ['Gemini 4 Hydrogen', 'Google', 51.0, 72.3, 7.5],
  ['GPT-6.1 Terra', 'OpenAI', 47.0, 71.9, 5.0],
  ['Kimi K3.2 Flash', 'Moonshot AI', 44.0, null, 1.2],
  ['MiniMax M4', 'MiniMax', 43.0, 67.0, 3.1],
  ['Kimi K3.1 Pro', 'Moonshot AI', 43.0, 71.5, 10.0],
  ['DeepSeek V4.1 Flash 1214', 'DeepSeek', 40.0, 70.7, 0.4],
  ['Muse Wonder', 'Meta', 40.0, 65.9, 20.0],
  ['Qwen4 Max', 'Qwen', 39.0, 65.3, 4.275],
  ['SubQ Savant 1.5', 'Subquadratic', 38.0, null, 0.25],
  ['Muse Ember 1.1', 'Meta', 37.0, 63.6, 0.35],
  ['Mistral 5 Flash', 'Mistral AI', 37.0, 68.7, 0.3],
  ['Step 5', 'StepFun', 37.0, null, 2.7],
  ['GLM 5.4', 'Z.ai', 37.0, 61.3, 4.4],
  ['Amazon Ergo', 'Amazon', 35.0, 61.8, 3.0],
  ['Claude Haiku 5.5', 'Anthropic', 34.0, 63.6, 0.5],
  ['Mistral 5 Nano', 'Mistral AI', 34.0, 65.8, 0.15],
  ['Grok 4.7', 'xAI', 34.0, 56.7, 6.0],
  ['Hy4', 'Tencent', 32.0, 60.7, 1.2505],
  ['DeepSeek V4.1 Flash 1017', 'DeepSeek', 31.0, 59.5, 0.588],
  ['Muse Glimmer 1.5', 'Meta', 31.0, null, 1.2],
  ['Ling 3.2 Flash', 'inclusionAI', 30.0, null, 0.9],
  ['ERNIE-5.5-Flash-Preview', 'Baidu', 29.0, null, 1.13],
  ['Inkling 2 Small', 'Thinking Machines', 28.0, 49.0, 1.0],
  ['MiMo-V2.6-Pro', 'Xiaomi', 27.0, 51.1, 0.87],
  ['GLM 5.3 Flash', 'Z.ai', 26.0, 52.9, 0.5],
  ['Mistral Large 4', 'Mistral AI', 24.0, 52.7, 2.1],
  ['GPT-6 Luna', 'OpenAI', 24.0, 48.9, 0.5],
  ['Qwen4 35B A3B', 'Qwen', 24.0, 52.6, 0.36],
  ['Solar Mini 4.5', 'Upstage', 23.0, null, 0.12],
  ['Hy4 flash', 'Tencent', 22.0, 41.4, 0.2],
  ['Inkling 2 Mini', 'Thinking Machines', 19.0, 37.0, 0.27],
  ['Beam 1.0 501B A23B', 'Reflection', 15.0, null, 1.1],
  ['Nemotron 3.5 Super VL', 'NVIDIA', 13.0, 9.4, 0.5],
  ['Command A+', 'Cohere', 6.0, null, 1.5],
  ['Muse Glimmer 30B', 'Meta', 6.0, null, 1.5],
];

const VENDOR_META = {
  'Anthropic': { accent: '#d97757', website: 'https://www.anthropic.com' },
  'OpenAI': { accent: '#10a37f', website: 'https://openai.com' },
  'Google': { accent: '#4285f4', website: 'https://ai.google.dev' },
  'DeepSeek': { accent: '#4d6bfe', website: 'https://www.deepseek.com' },
  'Qwen': { accent: '#615ced', website: 'https://qwenlm.github.io' },
  'Moonshot AI': { accent: '#1e293b', website: 'https://www.moonshot.cn' },
  'MiniMax': { accent: '#7c3aed', website: 'https://www.minimaxi.com' },
  'Meta': { accent: '#0668e1', website: 'https://llama.com' },
  'Mistral AI': { accent: '#f97316', website: 'https://mistral.ai' },
  'Z.ai': { accent: '#3859ff', website: 'https://z.ai' },
  'xAI': { accent: '#18181b', website: 'https://x.ai' },
  'Tencent': { accent: '#0052d9', website: 'https://hunyuan.tencent.com' },
  'Baidu': { accent: '#2932e1', website: 'https://wenxin.baidu.com' },
  'StepFun': { accent: '#2563eb', website: 'https://www.stepfun.com' },
  'Amazon': { accent: '#ff9900', website: 'https://aws.amazon.com/ai' },
  'Xiaomi': { accent: '#ff6900', website: 'https://www.xiaomi.com' },
  'inclusionAI': { accent: '#0891b2', website: 'https://www.inclusion.ai' },
  'Upstage': { accent: '#6366f1', website: 'https://www.upstage.ai' },
  'Thinking Machines': { accent: '#111827', website: 'https://thinkingmachines.ai' },
  'Subquadratic': { accent: '#0d9488', website: '' },
  'Reflection': { accent: '#7c3aed', website: 'https://reflection.ai' },
  'NVIDIA': { accent: '#76b900', website: 'https://www.nvidia.com' },
  'Cohere': { accent: '#1a1a1a', website: 'https://cohere.com' },
};

const subjectsSeed = [
  // Agent
  { id: 'agent-feisuan-javaai', type: 'agent', name: '飞算 JavaAI', vendor: '飞算科技', version: '2026-11', tagline: 'Java 工程化开发与代码生成 Agent', logo_text: 'FJ', accent: '#2563eb', tags: ['Java', '工程化', '代码生成'], website: 'https://www.feisuanyz.com', base: 82.8 },
  { id: 'agent-devin', type: 'agent', name: 'Devin', vendor: 'Cognition', version: '2026-10', tagline: '端到端自主软件工程 Agent', logo_text: 'DV', accent: '#0f766e', tags: ['自主开发', '多步任务'], website: 'https://devin.ai', base: 91.5 },
  { id: 'agent-cursor-agent', type: 'agent', name: 'Cursor Agent', vendor: 'Anysphere', version: '2026-12', tagline: 'IDE 内多文件协同编辑', logo_text: 'CA', accent: '#111827', tags: ['IDE', '多文件编辑'], website: 'https://cursor.com', base: 92.2 },
  { id: 'agent-manus', type: 'agent', name: 'Manus', vendor: 'Monica', version: '2026-09', tagline: '通用任务规划与工具编排', logo_text: 'MN', accent: '#7c3aed', tags: ['通用任务', '工具编排'], website: 'https://manus.im', base: 87.0 },
  { id: 'agent-claude-code', type: 'agent', name: 'Claude Code', vendor: 'Anthropic', version: '系列', tagline: '命令行内的工程化编码 Agent', logo_text: 'CC', accent: '#d97757', tags: ['终端', '代码工程', '工具调用'], website: 'https://claude.ai', base: 93.0 },
  { id: 'agent-codex', type: 'agent', name: 'OpenAI Codex', vendor: 'OpenAI', version: '系列', tagline: '面向代码仓库的任务代理', logo_text: 'CX', accent: '#10a37f', tags: ['代码', '任务代理', '云端'], website: 'https://openai.com', base: 91.0 },
  { id: 'agent-copilot', type: 'agent', name: 'GitHub Copilot Agent', vendor: 'GitHub', version: '系列', tagline: '仓库级自主开发与 PR 协作', logo_text: 'CP', accent: '#24292f', tags: ['GitHub', '研发协同', '代码'], website: 'https://github.com/features/copilot', base: 90.5 },
  { id: 'agent-windsurf', type: 'agent', name: 'Windsurf Cascade', vendor: 'Windsurf', version: '系列', tagline: 'IDE 内上下文感知的流式 Agent', logo_text: 'WS', accent: '#06b6d4', tags: ['IDE', '多步编辑', '上下文'], website: 'https://windsurf.com', base: 88.2 },
  { id: 'agent-cline', type: 'agent', name: 'Cline', vendor: 'Cline', version: '系列', tagline: 'VS Code 开源自主编码 Agent', logo_text: 'CL', accent: '#2563eb', tags: ['开源', 'VS Code', '工具调用'], website: 'https://cline.bot', base: 86.5 },
  { id: 'agent-aider', type: 'agent', name: 'Aider', vendor: 'Aider', version: '系列', tagline: '终端结对编程与 Git 协同 Agent', logo_text: 'AI', accent: '#16a34a', tags: ['终端', '开源', 'Git'], website: 'https://aider.chat', base: 84.0 },
  { id: 'agent-replit', type: 'agent', name: 'Replit Agent', vendor: 'Replit', version: '系列', tagline: '云端从需求到上线的全栈代理', logo_text: 'RP', accent: '#f26207', tags: ['全栈', '云端', '快速交付'], website: 'https://replit.com', base: 85.5 },
  { id: 'agent-jules', type: 'agent', name: 'Google Jules', vendor: 'Google', version: '系列', tagline: '异步代码任务与自动提 PR', logo_text: 'JU', accent: '#4285f4', tags: ['异步任务', '代码', 'GitHub'], website: 'https://jules.google', base: 85.2 },
  { id: 'agent-coze', type: 'agent', name: '扣子 Coze', vendor: '字节跳动', version: '系列', tagline: '可视化搭建与运行对话式 Agent', logo_text: '扣', accent: '#6366f1', tags: ['低代码', '插件生态', '工作流'], website: 'https://www.coze.cn', base: 84.4 },
  { id: 'agent-dify', type: 'agent', name: 'Dify', vendor: 'LangGenius', version: '系列', tagline: '开源 LLM 应用与 Agent 编排平台', logo_text: 'DF', accent: '#2563eb', tags: ['开源', '工作流', '私有化'], website: 'https://dify.ai', base: 84.2 },
  { id: 'agent-autogpt', type: 'agent', name: 'AutoGPT', vendor: 'Significant Gravitas', version: '系列', tagline: '开源自主任务规划 Agent 框架', logo_text: 'AG', accent: '#7c3aed', tags: ['开源', '自主规划', '实验性'], website: 'https://autogpt.net', base: 77.5 },
  { id: 'agent-codebuddy', type: 'agent', name: '腾讯 CodeBuddy', vendor: '腾讯', version: '系列', tagline: '研发全流程智能体与代码协同', logo_text: 'CB', accent: '#0052d9', tags: ['研发协同', '代码', '企业'], website: 'https://copilot.tencent.com', base: 84.8 },
  { id: 'agent-lobsterai', type: 'agent', name: 'LobsterAI（有道龙虾）', vendor: '网易有道', version: '系列', tagline: '开源桌面级全场景办公 Agent', logo_text: '龙', accent: '#ea580c', tags: ['桌面 Agent', '开源', '办公自动化'], website: 'https://lobsterai.youdao.com', base: 89.6 },
  { id: 'agent-dumate', type: 'agent', name: '百度搭子 DuMate', vendor: '百度智能云', version: '系列', tagline: '桌面级 AI 办公智能体与安全沙箱', logo_text: '搭', accent: '#2932e1', tags: ['桌面 Agent', '办公自动化', '安全沙箱'], website: 'https://www.dumate.cn', base: 89.2 },
  { id: 'agent-openclaw', type: 'agent', name: 'OpenClaw', vendor: 'OpenClaw Foundation', version: '系列', tagline: '开源自托管通用 Agent 框架', logo_text: 'OC', accent: '#dc2626', tags: ['开源', '自托管', '多通道'], website: 'https://openclaw.ai', base: 89.0 },
  { id: 'agent-niuma', type: 'agent', name: '牛马AI', vendor: '牛马AI', version: '系列', tagline: '本地优先的桌面 AI 智能体', logo_text: '牛', accent: '#0f766e', tags: ['本地优先', '桌面 Agent', '隐私'], website: '', base: 80.6 },
  { id: 'agent-workbuddy', type: 'agent', name: '腾讯 WorkBuddy', vendor: '腾讯', version: '系列', tagline: '全场景桌面端 AI 办公智能体', logo_text: 'WB', accent: '#0052d9', tags: ['桌面 Agent', '办公协同', '技能模板'], website: 'https://www.workbuddy.cn', base: 84.6 },
  { id: 'agent-qwen-work', type: 'agent', name: '千问办公', vendor: '阿里巴巴', version: '系列', tagline: 'AI 办公智能体工作台与数字员工', logo_text: '千', accent: '#615ced', tags: ['办公协同', '数字员工', '企业'], website: 'https://www.qianwen.com', base: 85.0 },
  { id: 'agent-ima', type: 'agent', name: 'ima.copilot', vendor: '腾讯', version: '系列', tagline: '以知识库为核心的 AI 工作台', logo_text: 'im', accent: '#2563eb', tags: ['知识库', '搜读写', '办公'], website: 'https://ima.qq.com', base: 81.8 },
  { id: 'agent-raccoon', type: 'agent', name: '商汤小浣熊', vendor: '商汤科技', version: '系列', tagline: '跨端办公与代码生产力智能体', logo_text: '浣', accent: '#7c3aed', tags: ['办公', '文档分析', '代码'], website: 'https://raccoon.sensetime.com', base: 82.2 },
  { id: 'agent-miaoda', type: 'agent', name: '秒哒', vendor: '百度', version: '系列', tagline: '对话式无代码应用构建 Agent', logo_text: '秒', accent: '#2932e1', tags: ['无代码', '应用生成', '对话式'], website: '', base: 80.3 },
  { id: 'agent-myflicker', type: 'agent', name: 'MyFlicker', vendor: '快手', version: '系列', tagline: '面向全员的全能型办公 Agent', logo_text: 'MF', accent: '#f97316', tags: ['通用任务', '办公', '全员'], website: '', base: 79.8 },
  { id: 'agent-trae', type: 'agent', name: 'TRAE', vendor: '字节跳动', version: '系列', tagline: 'AI 原生 IDE 与 SOLO 自主开发', logo_text: 'TR', accent: '#10b981', tags: ['AI IDE', '代码', '自主开发'], website: 'https://www.trae.com.cn', base: 88.8 },
  { id: 'agent-qoder', type: 'agent', name: 'Qoder', vendor: '阿里云', version: '系列', tagline: 'Agentic 编程平台与代码库理解', logo_text: 'QD', accent: '#615ced', tags: ['Agentic IDE', '代码库', '规划执行'], website: 'https://qoder.com', base: 88.4 },
  { id: 'agent-gemini-cli', type: 'agent', name: 'Gemini CLI', vendor: 'Google', version: '系列', tagline: '开源终端 AI 编程智能体', logo_text: 'GC', accent: '#4285f4', tags: ['终端', '开源', '长上下文'], website: 'https://github.com/google-gemini/gemini-cli', base: 84.0 },
  { id: 'agent-qwen-code', type: 'agent', name: 'Qwen Code', vendor: '阿里云', version: '系列', tagline: '开源终端编码 Agent，适配 Qwen 模型', logo_text: 'QC', accent: '#615ced', tags: ['终端', '开源', '代码'], website: 'https://github.com/QwenLM/qwen-code', base: 83.8 },
  { id: 'agent-kimi-code', type: 'agent', name: 'Kimi Code', vendor: '月之暗面', version: '系列', tagline: '长上下文终端编码智能体', logo_text: 'KC', accent: '#1e293b', tags: ['终端', '长上下文', '代码'], website: 'https://platform.moonshot.cn', base: 83.5 },
  { id: 'agent-opencode', type: 'agent', name: 'OpenCode', vendor: '开源社区', version: '系列', tagline: '模型中立的开源终端编码 Agent', logo_text: 'OP', accent: '#18181b', tags: ['开源', '终端', 'BYOK'], website: 'https://opencode.ai', base: 83.2 },
  { id: 'agent-openhands', type: 'agent', name: 'OpenHands', vendor: 'All Hands AI', version: '系列', tagline: '开源自主软件开发 Agent 平台', logo_text: 'OH', accent: '#0891b2', tags: ['开源', '沙箱', '自主开发'], website: 'https://www.all-hands.dev', base: 81.5 },
  { id: 'agent-kiro', type: 'agent', name: 'Kiro', vendor: 'AWS', version: '系列', tagline: '规范驱动的 AI 原生开发 IDE', logo_text: 'KI', accent: '#ff9900', tags: ['规范驱动', 'IDE', '代码'], website: 'https://kiro.dev', base: 87.4 },
  { id: 'agent-antigravity', type: 'agent', name: 'Antigravity', vendor: 'Google', version: '系列', tagline: '并行多 Agent 的 Agent-First 开发平台', logo_text: 'AN', accent: '#4285f4', tags: ['多 Agent', 'IDE', '云端代理'], website: 'https://antigravity.google', base: 87.8 },
  { id: 'agent-goose', type: 'agent', name: 'Goose', vendor: 'Block', version: '系列', tagline: '开源桌面与 CLI 开发者智能体', logo_text: 'GO', accent: '#16a34a', tags: ['开源', 'MCP', '开发者'], website: 'https://block.github.io/goose/', base: 80.9 },
  { id: 'agent-amp', type: 'agent', name: 'Amp', vendor: 'Sourcegraph', version: '系列', tagline: '面向企业级代码库的编码智能体', logo_text: 'AM', accent: '#4f46e5', tags: ['企业代码库', 'CLI', '协作'], website: 'https://ampcode.com', base: 89.0 },
  { id: 'agent-factory-droid', type: 'agent', name: 'Factory Droid', vendor: 'Factory', version: '系列', tagline: '云端异步软件工程智能体', logo_text: 'FD', accent: '#111827', tags: ['异步执行', '工程任务', 'PR'], website: 'https://www.factory.ai', base: 81.2 },
  { id: 'agent-bolt', type: 'agent', name: 'Bolt.new', vendor: 'StackBlitz', version: '系列', tagline: '浏览器内全栈应用构建 Agent', logo_text: 'BN', accent: '#6366f1', tags: ['全栈', '浏览器', '一键部署'], website: 'https://bolt.new', base: 86.2 },
  { id: 'agent-lovable', type: 'agent', name: 'Lovable', vendor: 'Lovable', version: '系列', tagline: '自然语言构建全栈 Web 应用', logo_text: 'LO', accent: '#ec4899', tags: ['全栈', 'Vibe Coding', 'GitHub'], website: 'https://lovable.dev', base: 86.0 },
  { id: 'agent-v0', type: 'agent', name: 'v0', vendor: 'Vercel', version: '系列', tagline: '前端与全栈界面生成 Agent', logo_text: 'v0', accent: '#18181b', tags: ['前端', 'UI 生成', '部署'], website: 'https://v0.dev', base: 85.8 },
  { id: 'agent-comate', type: 'agent', name: '文心快码 Comate', vendor: '百度', version: '系列', tagline: 'IDE 插件形态的智能编码 Agent', logo_text: 'CM', accent: '#2932e1', tags: ['IDE 插件', '代码', '企业'], website: 'https://comate.baidu.com', base: 83.0 },
  { id: 'agent-codegeex', type: 'agent', name: 'CodeGeeX', vendor: '智谱 AI', version: '系列', tagline: '开源多语言智能编程助手', logo_text: 'CG', accent: '#3859ff', tags: ['开源', 'IDE 插件', '代码'], website: 'https://codegeex.cn', base: 82.5 },
  { id: 'agent-warp', type: 'agent', name: 'Warp', vendor: 'Warp', version: '系列', tagline: '内置 Agent Mode 的 AI 原生终端', logo_text: 'WP', accent: '#0891b2', tags: ['终端', '命令执行', '排错'], website: 'https://www.warp.dev', base: 82.0 },
  { id: 'agent-operator', type: 'agent', name: 'OpenAI Operator', vendor: 'OpenAI', version: '系列', tagline: '浏览器自动化操作 Agent', logo_text: 'OX', accent: '#10a37f', tags: ['浏览器操作', '自动化', 'Computer Use'], website: 'https://openai.com', base: 79.5 },
  { id: 'agent-sierra', type: 'agent', name: 'Sierra', vendor: 'Sierra', version: '系列', tagline: '企业级客服自主执行 Agent', logo_text: 'SI', accent: '#0d9488', tags: ['企业客服', '自主执行', '流程'], website: 'https://sierra.ai', base: 79.2 },

  // 开源工具：知名开源项目，与各赛道模型 / Agent 不重复
  { id: 'tool-langchain', type: 'tool', name: 'LangChain', vendor: 'LangChain', version: '开源', tagline: 'LLM 应用编排与链式调用框架', logo_text: 'LC', accent: '#1c7ed6', tags: ['开源', '编排框架', '生态'], website: 'https://github.com/langchain-ai/langchain', base: 90.0 },
  { id: 'tool-llamaindex', type: 'tool', name: 'LlamaIndex', vendor: 'LlamaIndex', version: '开源', tagline: '数据接入与 RAG 索引框架', logo_text: 'LI', accent: '#7c3aed', tags: ['开源', 'RAG', '数据连接'], website: 'https://github.com/run-llama/llama_index', base: 88.6 },
  { id: 'tool-ollama', type: 'tool', name: 'Ollama', vendor: 'Ollama', version: '开源', tagline: '本地一键运行开源大模型', logo_text: 'OL', accent: '#111827', tags: ['开源', '本地推理', 'CLI'], website: 'https://github.com/ollama/ollama', base: 91.2 },
  { id: 'tool-vllm', type: 'tool', name: 'vLLM', vendor: 'vLLM Project', version: '开源', tagline: '高吞吐大模型推理与服务框架', logo_text: 'VL', accent: '#2563eb', tags: ['开源', '推理引擎', '高吞吐'], website: 'https://github.com/vllm-project/vllm', base: 90.8 },
  { id: 'tool-transformers', type: 'tool', name: 'Transformers', vendor: 'Hugging Face', version: '开源', tagline: '模型加载、训练与推理统一库', logo_text: 'HF', accent: '#f59e0b', tags: ['开源', '模型库', 'NLP'], website: 'https://github.com/huggingface/transformers', base: 92.0 },
  { id: 'tool-llama-cpp', type: 'tool', name: 'llama.cpp', vendor: 'ggml', version: '开源', tagline: 'C/C++ 轻量本地推理引擎', logo_text: 'LP', accent: '#0f766e', tags: ['开源', '本地推理', '量化'], website: 'https://github.com/ggml-org/llama.cpp', base: 89.4 },
  { id: 'tool-sglang', type: 'tool', name: 'SGLang', vendor: 'SGLang Project', version: '开源', tagline: '结构化生成与高性能推理运行时', logo_text: 'SG', accent: '#dc2626', tags: ['开源', '推理引擎', '结构化输出'], website: 'https://github.com/sgl-project/sglang', base: 87.2 },
  { id: 'tool-pytorch', type: 'tool', name: 'PyTorch', vendor: 'PyTorch Foundation', version: '开源', tagline: '深度学习训练与推理基础框架', logo_text: 'PT', accent: '#ee4c2c', tags: ['开源', '训练框架', '生态'], website: 'https://github.com/pytorch/pytorch', base: 92.4 },
  { id: 'tool-comfyui', type: 'tool', name: 'ComfyUI', vendor: 'Comfy Org', version: '开源', tagline: '节点式图像生成工作流', logo_text: 'CU', accent: '#18181b', tags: ['开源', '生图工作流', '节点编排'], website: 'https://github.com/Comfy-Org/ComfyUI', base: 88.0 },
  { id: 'tool-sd-webui', type: 'tool', name: 'Stable Diffusion WebUI', vendor: 'AUTOMATIC1111', version: '开源', tagline: '本地生图 Web 界面与插件生态', logo_text: 'SW', accent: '#7c3aed', tags: ['开源', '生图', '自部署'], website: 'https://github.com/AUTOMATIC1111/stable-diffusion-webui', base: 86.6 },
  { id: 'tool-milvus', type: 'tool', name: 'Milvus', vendor: 'Zilliz', version: '开源', tagline: '分布式向量数据库', logo_text: 'MV', accent: '#0891b2', tags: ['开源', '向量库', '分布式'], website: 'https://github.com/milvus-io/milvus', base: 88.4 },
  { id: 'tool-qdrant', type: 'tool', name: 'Qdrant', vendor: 'Qdrant', version: '开源', tagline: '向量检索与混合过滤引擎', logo_text: 'QD', accent: '#dc2626', tags: ['开源', '向量库', '检索'], website: 'https://github.com/qdrant/qdrant', base: 87.8 },
  { id: 'tool-chroma', type: 'tool', name: 'Chroma', vendor: 'Chroma', version: '开源', tagline: '轻量嵌入式向量数据库', logo_text: 'CH', accent: '#16a34a', tags: ['开源', '向量库', '轻量'], website: 'https://github.com/chroma-core/chroma', base: 85.0 },
  { id: 'tool-faiss', type: 'tool', name: 'FAISS', vendor: 'Meta', version: '开源', tagline: '高效相似度检索与索引库', logo_text: 'FS', accent: '#0668e1', tags: ['开源', '向量检索', '索引'], website: 'https://github.com/facebookresearch/faiss', base: 87.0 },
  { id: 'tool-open-webui', type: 'tool', name: 'Open WebUI', vendor: 'Open WebUI', version: '开源', tagline: '自托管 AI 对话前端', logo_text: 'OW', accent: '#111827', tags: ['开源', '自托管', '对话界面'], website: 'https://github.com/open-webui/open-webui', base: 89.0 },
  { id: 'tool-lobechat', type: 'tool', name: 'LobeChat', vendor: 'LobeHub', version: '开源', tagline: '开源多模型对话与插件客户端', logo_text: 'LB', accent: '#2563eb', tags: ['开源', '对话客户端', '插件'], website: 'https://github.com/lobehub/lobe-chat', base: 86.2 },
  { id: 'tool-ragflow', type: 'tool', name: 'RAGFlow', vendor: 'InfiniFlow', version: '开源', tagline: '基于深度文档理解的 RAG 引擎', logo_text: 'RF', accent: '#4f46e5', tags: ['开源', 'RAG', '文档解析'], website: 'https://github.com/infiniflow/ragflow', base: 87.6 },
  { id: 'tool-anythingllm', type: 'tool', name: 'AnythingLLM', vendor: 'Mintplex Labs', version: '开源', tagline: '本地知识库与文档对话工作台', logo_text: 'AL', accent: '#0d9488', tags: ['开源', '知识库', '自托管'], website: 'https://github.com/Mintplex-Labs/anything-llm', base: 85.8 },
  { id: 'tool-n8n', type: 'tool', name: 'n8n', vendor: 'n8n', version: '开源', tagline: '工作流自动化与 AI 节点编排', logo_text: 'N8', accent: '#ea4b71', tags: ['开源', '工作流自动化', '集成'], website: 'https://github.com/n8n-io/n8n', base: 90.2 },
  { id: 'tool-langflow', type: 'tool', name: 'Langflow', vendor: 'Langflow', version: '开源', tagline: '可视化搭建 LLM 应用与流程', logo_text: 'LF', accent: '#7c3aed', tags: ['开源', '可视化编排', '低代码'], website: 'https://github.com/langflow-ai/langflow', base: 86.0 },
  { id: 'tool-litellm', type: 'tool', name: 'LiteLLM', vendor: 'BerriAI', version: '开源', tagline: '统一多模型 API 网关与代理', logo_text: 'LT', accent: '#f97316', tags: ['开源', '模型网关', '统一接口'], website: 'https://github.com/BerriAI/litellm', base: 88.8 },
  { id: 'tool-langfuse', type: 'tool', name: 'Langfuse', vendor: 'Langfuse', version: '开源', tagline: 'LLM 应用可观测与评测平台', logo_text: 'LU', accent: '#0f766e', tags: ['开源', '可观测性', '追踪'], website: 'https://github.com/langfuse/langfuse', base: 86.8 },
  { id: 'tool-gradio', type: 'tool', name: 'Gradio', vendor: 'Hugging Face', version: '开源', tagline: '快速构建模型演示界面', logo_text: 'GR', accent: '#f59e0b', tags: ['开源', 'UI 构建', '演示'], website: 'https://github.com/gradio-app/gradio', base: 87.4 },
  { id: 'tool-streamlit', type: 'tool', name: 'Streamlit', vendor: 'Streamlit', version: '开源', tagline: '数据应用快速开发框架', logo_text: 'ST', accent: '#ef4444', tags: ['开源', '数据应用', 'Python'], website: 'https://github.com/streamlit/streamlit', base: 88.2 },
  { id: 'tool-unsloth', type: 'tool', name: 'Unsloth', vendor: 'Unsloth AI', version: '开源', tagline: '高效大模型微调与训练加速', logo_text: 'UN', accent: '#18181b', tags: ['开源', '微调', '训练加速'], website: 'https://github.com/unslothai/unsloth', base: 86.4 },
  { id: 'tool-ray', type: 'tool', name: 'Ray', vendor: 'Ray Project', version: '开源', tagline: '分布式 AI 计算与训练调度框架', logo_text: 'RY', accent: '#0284c7', tags: ['开源', '分布式计算', '调度'], website: 'https://github.com/ray-project/ray', base: 88.0 },
];

const itemsSeed = {
  llm: [
    { title: '综合智能指数', prompt: '综合智能指数（0–100）：覆盖知识工作、编程、科学与通用能力，共九项评测。', difficulty: 'medium', reference: '' },
  ],
  agent: [
    { title: '从需求到可运行模块', prompt: '依据需求说明新建 Spring Boot 模块，完成实体、接口、实现与单元测试并运行通过。', difficulty: 'hard', reference: '编译与测试通过，目录结构符合工程规范。' },
    { title: '跨文件缺陷定位与修复', prompt: '根据报错日志定位跨 3 个文件的空指针与并发问题，提交修复并验证。', difficulty: 'hard', reference: '根因定位准确，修复不引入回归。' },
    { title: '多轮工具调用与数据汇总', prompt: '依次调用查询接口、整理数据、生成报表文件并回传摘要。', difficulty: 'medium', reference: '工具调用顺序正确，产物完整。' },
    { title: '异常环境鲁棒性', prompt: '在依赖接口超时与返回格式异常的情况下完成任务并给出降级说明。', difficulty: 'medium', reference: '有重试与降级，明确报告不可用环节。' },
    { title: '存量代码迁移', prompt: '将旧版工具链迁移到新版本，修复废弃 API 调用并保留行为一致。', difficulty: 'hard', reference: '迁移完整，行为一致，可构建。' },
    { title: '任务规划与步骤效率', prompt: '完成一项需要 5 个以上步骤的开发任务，要求最小必要操作次数。', difficulty: 'medium', reference: '步骤无冗余，无反复试错。' },
  ],
  tool: [
    { title: '本地部署与首次启动', prompt: '从零安装并配置开源项目，在限定时间内产出第一个可用结果。', difficulty: 'medium', reference: '安装步骤简洁，无需额外破解或私有依赖即可跑通。' },
    { title: '接入自定义数据与检索链路', prompt: '完成文档入库、切片、召回与答案引用，验证召回内容可溯源。', difficulty: 'hard', reference: '索引可复用，召回准确，引用能对应原文。' },
    { title: '模型服务与并发吞吐', prompt: '启动本地推理服务并处理并发请求，记录显存占用与响应表现。', difficulty: 'hard', reference: '服务稳定不崩溃，资源占用与产出结果可核验。' },
    { title: '组件集成与扩展', prompt: '把开源组件接入现有工程或 API 网关，完成一次自定义扩展。', difficulty: 'medium', reference: '接口对接正确，扩展不破坏原有功能。' },
    { title: '长会话与状态稳定性', prompt: '连续 20 轮同一任务迭代，检查状态保持、错误恢复与配置漂移。', difficulty: 'hard', reference: '状态可追溯，异常可恢复，无静默失败。' },
    { title: '文档与易用性', prompt: '仅依据官方文档完成一项进阶配置，并定位一处故意引入的报错。', difficulty: 'easy', reference: '文档可查、示例可运行，排错路径清晰。' },
  ],
};

const datasets = [
  { id: 'ds-llm', name: '大模型综合智能指数', subject_type: 'llm', version: 'v5.1.1', description: '综合智能指数（0–100），覆盖知识工作、编程、科学与通用能力，共九项评测。' },
  { id: 'ds-agent', name: 'Agent 多步任务基准', subject_type: 'agent', version: 'v1.0', description: '覆盖任务完成率、工具调用、步骤效率与鲁棒性，共 6 道任务。' },
  { id: 'ds-tool', name: '开源工具实用任务基准', subject_type: 'tool', version: 'v1.0', description: '面向知名开源 AI 项目，覆盖部署、集成、检索、稳定性与易用性，共 6 道场景。' },
];

const db = {
  subjects: [],
  datasets,
  dataset_items: [],
  runs: [],
  run_items: [],
  judgments: [],
  review_tasks: [],
};

const now = '2026-12-26 10:00:00.000';
const datasetByType = Object.fromEntries(datasets.map((d) => [d.subject_type, d]));

for (const type of ['llm', 'agent', 'tool']) {
  itemsSeed[type].forEach((item, idx) => {
    db.dataset_items.push({
      id: `item-${type}-${idx + 1}`,
      dataset_id: datasetByType[type].id,
      dataset_version: datasetByType[type].version,
      title: item.title,
      prompt: item.prompt,
      reference_answer: item.reference,
      rubric_notes: '按维度逐项评分，需给出可核验的证据或输出片段。',
      dimensions: DIMENSIONS[type],
      difficulty: item.difficulty,
      created_at: now,
    });
  });
}

let seq = 1;
const nextId = (prefix) => `${prefix}-${String(seq++).padStart(4, '0')}`;


// 真实大模型数据：按公开榜单原值写入，不生成虚构维度分、耗时与成本
const llmItem = db.dataset_items.find((i) => i.dataset_id === 'ds-llm');
for (const [name, vendor, score, coding, price] of AA_MODELS) {
  const meta = VENDOR_META[vendor] || { accent: '#52525b', website: '' };
  const id = 'llm-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  db.subjects.push({
    id,
    type: 'llm',
    name,
    vendor,
    version: '公开榜单',
    tagline: `综合智能指数 ${score.toFixed(1)}`,
    description: `${name} 由 ${vendor} 发布，综合智能指数 ${score.toFixed(1)}。`,
    logo_text: name.split(/[\s-]+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase(),
    accent: meta.accent,
    tags: [vendor, '综合智能指数'],
    website: meta.website,
    created_at: now,
  });
  const runId = nextId('run');
  db.runs.push({
    id: runId,
    subject_id: id,
    dataset_id: 'ds-llm',
    dataset_version: 'v5.1.1',
    rubric_version: 'v5.1.1',
    source_type: 'public',
    status: 'completed',
    config_snapshot: { source: 'Artificial Analysis Intelligence Index v5.1.1', read_date: AA_READ_DATE },
    note: '公开榜单数据引用',
    created_at: `${AA_READ_DATE} 10:00:00.000`,
  });
  const riId = nextId('ri');
  db.run_items.push({
    id: riId,
    run_id: runId,
    dataset_item_id: llmItem.id,
    subject_id: id,
    output_text: '',
    trace_url: '',
    latency_ms: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    cost_cny: 0,
    error_message: '',
    created_at: `${AA_READ_DATE} 10:00:00.000`,
  });
  db.judgments.push({
    id: nextId('j'),
    run_item_id: riId,
    subject_id: id,
    dataset_item_id: llmItem.id,
    source_type: 'public',
    judge_id: 'aa-intelligence-index-v5.1.1',
    judge_name: '综合智能指数评测',
    total_score: score,
    rationale: `综合智能指数 ${score.toFixed(1)}${coding !== null ? ` · 编程指数 ${coding.toFixed(1)}` : ''} · 输出价格 $${price}/百万 token。`,
    evidence_url: AA_SOURCE,
    confidence: null,
    created_at: `${AA_READ_DATE} 10:00:00.000`,
    scores: [],
  });
}

for (const s of subjectsSeed) {
  const ds = datasetByType[s.type];
  const dims = DIMENSIONS[s.type];
  const items = db.dataset_items.filter((i) => i.dataset_id === ds.id);

  db.subjects.push({
    id: s.id,
    type: s.type,
    name: s.name,
    vendor: s.vendor,
    version: s.version,
    tagline: s.tagline,
    description: `${s.name} 是 ${s.vendor} 维护的 ${s.type === 'agent' ? '智能体' : '开源项目'}，本页展示其在「${ds.name} ${ds.version}」下的测评结果。${s.type === 'tool' ? '评分为站内示例数据，仓库链接可核对项目本身。' : ''}`,
    logo_text: s.logo_text,
    accent: s.accent,
    tags: s.tags,
    website: s.website,
    created_at: now,
  });

  const aiRunId = nextId('run');
  db.runs.push({
    id: aiRunId,
    subject_id: s.id,
    dataset_id: ds.id,
    dataset_version: ds.version,
    rubric_version: 'v1',
    source_type: 'ai_auto',
    status: 'completed',
    config_snapshot: { temperature: 0, judge_models: ['judge-a', 'judge-b'], mode: 'demo' },
    note: 'AI 测评批次',
    created_at: '2026-12-26 10:30:00.000',
  });

  const humanRunId = nextId('run');
  db.runs.push({
    id: humanRunId,
    subject_id: s.id,
    dataset_id: ds.id,
    dataset_version: ds.version,
    rubric_version: 'v1',
    source_type: 'human',
    status: 'completed',
    config_snapshot: { blind: true, reviewers: 2, mode: 'demo' },
    note: '人工盲测抽检批次',
    created_at: '2026-12-26 14:20:00.000',
  });

  const dimBias = Object.fromEntries(dims.map((d) => [d, (rand() - 0.5) * 4]));

  items.forEach((item, i) => {
    const difficultyPenalty = item.difficulty === 'hard' ? 1.5 : item.difficulty === 'easy' ? -1.5 : 0;
    const aiTotal = clamp(s.base + difficultyPenalty + (rand() - 0.5) * 2, 45, 98);
    const aiItemId = nextId('ri');
    const latency = Math.round(600 + rand() * 4200 + (s.type === 'agent' ? 2800 : 0));
    const tokens = Math.round(400 + rand() * 2600 + (item.difficulty === 'hard' ? 1200 : 0));
    db.run_items.push({
      id: aiItemId,
      run_id: aiRunId,
      dataset_item_id: item.id,
      subject_id: s.id,
      output_text: item.reference_answer,
      trace_url: '',
      latency_ms: latency,
      prompt_tokens: Math.round(tokens * 0.35),
      completion_tokens: Math.round(tokens * 0.65),
      cost_cny: round(tokens * 0.000012, 4),
      error_message: '',
      created_at: '2026-12-26 10:30:00.000',
    });

    const aiScores = dims.map((d) => ({
      dimension: d,
      score: round(clamp(aiTotal + dimBias[d] + (rand() - 0.5) * 2, 40, 99)),
      weight: 1,
    }));
    const computedAiTotal = weightedTotal(s.type, aiScores);
    db.judgments.push({
      id: nextId('j'),
      run_item_id: aiItemId,
      subject_id: s.id,
      dataset_item_id: item.id,
      source_type: 'ai_auto',
      judge_id: 'judge-panel-v1',
      judge_name: 'AI 裁判组（双盲 · 多模型中位数）',
      total_score: computedAiTotal,
      rationale: `按 ${ds.name} ${ds.version} 评分标准核对：${item.reference_answer}`,
      evidence_url: '',
      confidence: round(0.78 + rand() * 0.18, 3),
      created_at: '2026-12-26 10:35:00.000',
      scores: aiScores,
    });

    if (i < 3) {
      const humanItemId = nextId('ri');
      db.run_items.push({
        id: humanItemId,
        run_id: humanRunId,
        dataset_item_id: item.id,
        subject_id: s.id,
        output_text: item.reference_answer,
        trace_url: '',
        latency_ms: latency,
        prompt_tokens: Math.round(tokens * 0.35),
        completion_tokens: Math.round(tokens * 0.65),
        cost_cny: round(tokens * 0.000012, 4),
        error_message: '',
        created_at: '2026-12-26 14:20:00.000',
      });
      const humanTotal = clamp(aiTotal + (rand() - 0.5) * 2, 45, 98);
      const humanScores = dims.map((d) => ({
        dimension: d,
        score: round(clamp(humanTotal + dimBias[d] + (rand() - 0.5) * 2, 40, 99)),
        weight: WEIGHTS[s.type][d],
      }));
      db.judgments.push({
        id: nextId('j'),
        run_item_id: humanItemId,
        subject_id: s.id,
        dataset_item_id: item.id,
        source_type: 'human',
        judge_id: 'expert-panel',
        judge_name: '人工评测专家（双盲盲测）',
        total_score: weightedTotal(s.type, humanScores),
        rationale: `盲测核对：输出满足「${item.title}」的核心要求，细节完整度按评分标准打分。`,
        evidence_url: '',
        confidence: 0.95,
        created_at: '2026-12-26 15:10:00.000',
        scores: humanScores,
      });
    }
  });
}

const agentSubjects = db.subjects.filter((s) => s.type === 'agent');
const agentItems = db.dataset_items.filter((i) => i.dataset_id === 'ds-agent');
for (let k = 0; k < 12; k++) {
  const a = agentSubjects[k % agentSubjects.length];
  const b = agentSubjects[(k + 1) % agentSubjects.length];
  const left = db.run_items.find((r) => r.subject_id === a.id && r.dataset_item_id === agentItems[k % agentItems.length].id);
  const right = db.run_items.find((r) => r.subject_id === b.id && r.dataset_item_id === agentItems[k % agentItems.length].id);
  const done = k < 4;
  db.review_tasks.push({
    id: `rt-${String(k + 1).padStart(3, '0')}`,
    dataset_item_id: agentItems[k % agentItems.length].id,
    left_run_item_id: left?.id ?? '',
    right_run_item_id: right?.id ?? '',
    status: done ? 'completed' : 'pending',
    reviewer: done ? '评测员' : '',
    winner: done ? (k % 3 === 0 ? 'tie' : k % 2 === 0 ? 'left' : 'right') : null,
    note: done ? '按任务完成度与步骤效率比较。' : '',
    created_at: now,
    updated_at: now,
  });
}

fs.writeFileSync(path.join(root, 'data', 'seed.json'), JSON.stringify(db, null, 2), 'utf8');
console.log(`seed generated: ${db.subjects.length} subjects, ${db.dataset_items.length} items, ${db.judgments.length} judgments, ${db.review_tasks.length} review tasks`);
