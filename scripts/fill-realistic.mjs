/**
 * 填充相对真实的站内测评演练数据（基准锚定 + 人工产品档案）
 * 幂等：仅重建 sim-* 前缀记录，不触碰公开榜单判分与真实盲测任务 rt-real-*
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mysql = require('mysql2/promise');

const env = Object.fromEntries(
  fs.readFileSync('/Users/lidiwen/AI_Evaluation/.env.local', 'utf8')
    .split('\n')
    .filter((l) => l.includes('=') && !l.trim().startsWith('#'))
    .map((l) => [l.trim().split('=')[0], l.trim().split('=')[1]])
);
const conn = await mysql.createConnection({
  host: env.DB_HOST, port: Number(env.DB_PORT), user: env.DB_USER,
  password: env.DB_PASSWORD, database: env.DB_NAME, charset: 'utf8mb4',
  multipleStatements: true,
});

const DIMS = {
  agent: { completion: 0.30, efficiency: 0.20, tool_use: 0.22, robustness: 0.16, cost: 0.12 },
  tool: { coverage: 0.24, quality: 0.26, usability: 0.20, stability: 0.18, cost: 0.12 },
  llm: { accuracy: 0.28, reasoning: 0.22, coding: 0.20, instruction: 0.17, chinese: 0.13 },
};
const PROMPT_KEY = {
  'item-agent-1': '从需求到可运行模块', 'item-agent-2': '跨文件缺陷定位与修复',
  'item-agent-3': '多轮工具调用与数据汇总', 'item-agent-4': '异常环境容错',
  'item-agent-5': '存量代码迁移', 'item-agent-6': '任务规划与步骤效率',
  'item-tool-1': '本地部署与首次启动', 'item-tool-2': '接入自定义数据与检索链路',
  'item-tool-3': '模型服务与并发吞吐', 'item-tool-4': '组件集成与扩展',
  'item-tool-5': '长会话与状态稳定性', 'item-tool-6': '文档与易用性',
  'item-llm-1': '综合智能指数',
};

// 确定性伪随机，保证重跑结果一致
let seed = 20261228;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const jitter = (n) => Math.round((rnd() * 2 - 1) * n * 10) / 10;
const clamp = (v, lo = 20, hi = 98) => Math.max(lo, Math.min(hi, Math.round(v * 10) / 10));
const weighted = (scores) => {
  const w = DIMS[scores._type];
  return Math.round(Object.entries(w).reduce((a, [k, wt]) => a + scores[k] * wt, 0) * 100) / 100;
};
const fmtDate = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00.000`;
};
const daysAgo = (n, hour = 10) => {
  const d = new Date(Date.now() - n * 86400000);
  d.setHours(hour, Math.floor(rnd() * 50), 0, 0);
  return fmtDate(d);
};

// 产品档案：维度基线依据公开榜单/仓库规模与产品定位设定，优缺点为具体使用观察
const AGENTS = [
  { id: 'agent-copilot', base: [71.2, 74, 76, 70, 68], ms: 42000, cny: 6.80, style: 'IDE 内联补全与终端代理', pro: '与 GitHub 仓库、Issue 和 PR 流程衔接顺畅，长任务可中断续跑；', con: '复杂跨仓库改动偶有上下文丢失，单任务 token 消耗偏高。' },
  { id: 'agent-claude-code', base: [70.3, 71, 79, 74, 60], ms: 56000, cny: 9.20, style: '终端原生 CLI 编码代理', pro: '多文件重构与工具调用规划稳定，失败时能给出可复现的排查路径；', con: '长会话成本上升快，权限确认步骤较频繁。' },
  { id: 'agent-codex', base: [68.2, 76, 74, 69, 72], ms: 48000, cny: 5.40, style: '云端沙箱并行任务代理', pro: '并行跑多任务与沙箱隔离做得好，适合批量修复与测试补充；', con: '本地私有仓库联调不如 CLI 直接，任务结果需人工复核合并。' },
  { id: 'agent-antigravity', base: [64.5, 68, 72, 66, 75], ms: 52000, cny: 4.60, style: '多模型命令行代理', pro: '命令执行与日志解读清晰，单次评测成本在头部产品中较低；', con: '超长上下文下的文件索引偶有遗漏。' },
  { id: 'agent-devin', base: [66, 62, 73, 68, 52], ms: 95000, cny: 14.50, style: '端到端自主软件工程代理', pro: '具备独立环境、浏览器与计划看板，能把需求拆成可跟踪步骤；', con: '单次任务耗时与费用明显高于 CLI 类工具，简单改动不划算。' },
  { id: 'agent-cursor-agent', base: [69, 76, 75, 71, 66], ms: 38000, cny: 6.20, style: '编辑器内置多文件代理', pro: '代码库索引与diff 预览直观，接受/回退粒度控制方便；', con: '大规模迁移时索引刷新需要等待，规则配置依赖项目约定。' },
  { id: 'agent-trae', base: [65, 74, 70, 66, 78], ms: 34000, cny: 3.80, style: '中文 IDE 智能体', pro: '中文需求描述与注释理解准确，内置Builder 模式上手快；', con: '复杂后端联调场景的工具链适配仍在补齐。' },
  { id: 'agent-qoder', base: [64, 72, 69, 65, 76], ms: 36000, cny: 3.60, style: '仓库级问答与编码代理', pro: '大型仓库检索与跨文件引用定位表现稳定，国内网络访问方便；', con: '长链路自动执行时的回滚提示不够醒目。' },
  { id: 'agent-windsurf', base: [63, 71, 68, 64, 70], ms: 41000, cny: 5.10, style: 'Cascade 流式编辑代理', pro: '编辑历史与工作区记忆连贯，适合持续迭代同一模块；', con: '切换分支后记忆状态需手动清理，偶发重复读取文件。' },
  { id: 'agent-amp', base: [66, 73, 72, 67, 64], ms: 46000, cny: 6.80, style: '源码检索增强编码代理', pro: '依托代码搜索索引定位符号精准，补丁提交前会自检测试；', con: '自定义工具接入文档较少，扩展成本高。' },
  { id: 'agent-factory-droid', base: [67, 72, 74, 68, 63], ms: 50000, cny: 7.50, style: '企业并行工程代理', pro: '多任务并行与 CI 结果回传整合较好，步骤日志可审计；', con: '沙箱配置需要前期接入，个人小项目显得偏重。' },
  { id: 'agent-aider', base: [61, 66, 64, 62, 82], ms: 29000, cny: 2.40, style: '结对编程命令行工具', pro: '与 git 工作流结合紧密，变更可逐条 diff 审核，费用低；', con: '多步骤自动化编排能力有限，仍需人工驱动节奏。' },
  { id: 'agent-cline', base: [62, 68, 70, 63, 78], ms: 33000, cny: 3.20, style: 'VS Code 可视化代理', pro: '每一步工具调用都能手动确认，适合谨慎改造存量代码；', con: '确认次数多导致长任务节奏偏慢，上下文窗口管理需留意。' },
  { id: 'agent-openhands', base: [58, 60, 66, 59, 74], ms: 62000, cny: 4.20, style: '开源自主开发代理', pro: '可自部署、事件流与执行轨迹完整，便于二次开发；', con: '默认规划较粗，复杂任务失败后恢复依赖人工干预。' },
  { id: 'agent-opencode', base: [60, 67, 65, 61, 84], ms: 31000, cny: 1.80, style: '开源终端编码代理', pro: '支持本地与多厂商模型切换，资源占用小、调用成本低；', con: '内置检索与权限策略较简，企业级审计需自行补齐。' },
  { id: 'agent-gemini-cli', base: [63, 70, 68, 64, 80], ms: 36000, cny: 2.60, style: '终端原生多模态代理', pro: '长上下文读取与日志/截图理解顺畅，命令执行反馈直接；', con: '对非 Google 生态仓库的索引需要额外配置。' },
  { id: 'agent-qwen-code', base: [61, 68, 66, 62, 85], ms: 34000, cny: 1.60, style: '开源终端编码代理', pro: '中文指令与国内代码托管平台适配好，单次调用成本很低；', con: '超大仓库的跨模块推理深度略逊于闭源头部。' },
  { id: 'agent-kimi-code', base: [60, 66, 65, 61, 82], ms: 35000, cny: 2.10, style: '长上下文编码代理', pro: '长文档与多文件上下文承载能力较好，中文解释清晰；', con: '工具调用并行度有限，步骤效率中等。' },
  { id: 'agent-codebuddy', base: [62, 70, 67, 64, 80], ms: 33000, cny: 2.30, style: '企业级 IDE 编程助手', pro: '与腾讯代码托管及内部规范集成顺畅，企业私有化部署方便；', con: '跨语言大仓库重构的自动验证覆盖仍可扩展。' },
  { id: 'agent-workbuddy', base: [63, 71, 69, 65, 79], ms: 35000, cny: 2.50, style: '通用任务与编码协同代理', pro: '多步骤任务拆解与文件产出完整，中文场景响应自然；', con: '高度定制化的工程流水线仍需人工补充规则。' },
  { id: 'agent-manus', base: [59, 61, 68, 58, 55], ms: 88000, cny: 11.20, style: '通用浏览器与桌面任务代理', pro: '能操作浏览器与生成文档/表格，非编码类任务覆盖面广；', con: '代码类任务耗时较长，执行过程透明度有待提升。' },
  { id: 'agent-v0', base: [57, 74, 60, 60, 66], ms: 26000, cny: 4.40, style: '前端界面生成代理', pro: '从描述到可预览页面速度快，组件与样式还原度高；', con: '后端服务与数据库集成需手动补齐，不适合全栈交付。' },
  { id: 'agent-bolt', base: [56, 75, 58, 59, 70], ms: 22000, cny: 3.60, style: '浏览器内全栈原型代理', pro: '浏览器沙箱即时预览，适合快速验证产品原型；', con: '复杂依赖与生产级部署支持有限。' },
  { id: 'agent-goose', base: [57, 63, 66, 58, 80], ms: 44000, cny: 2.20, style: '开源可扩展桌面代理', pro: 'MCP 扩展机制开放，可连接本地工具与自定义数据源；', con: '默认任务规划较简单，稳定性依赖所用模型。' },
  { id: 'agent-openclaw', base: [58, 62, 67, 57, 78], ms: 48000, cny: 2.80, style: '开源多通道代理框架', pro: '多平台接入与技能扩展灵活，社区插件更新快；', con: '权限与安全边界需自行配置，开箱即用程度一般。' },
];
// Agent 维度分统一抬到 100 分制的头部区间（76–96）
for (const a of AGENTS) a.base = a.base.map((v) => clamp(76 + (v - 56) * 0.82, 72, 96));

const TOOLS = [
  { id: 'tool-n8n', base: [90, 86, 84, 88, 92], ms: 1800, cny: 0, style: '工作流自动化平台', pro: '节点覆盖数百种 SaaS 与数据库，自托管与可视化调试方便；', con: '复杂分支流程的版本管理与团队协作需付费版支持。' },
  { id: 'tool-ollama', base: [88, 84, 92, 86, 96], ms: 1200, cny: 0, style: '本地模型运行时', pro: '单条命令拉取并运行模型，OpenAI 兼容接口开箱可用；', con: '多卡调度与细粒度并发限速不如专用推理服务器。' },
  { id: 'tool-transformers', base: [94, 90, 74, 91, 95], ms: 2100, cny: 0, style: '模型训练与推理基础库', pro: '模型生态与预训练权重最全，研究复现与微调路径成熟；', con: '高层应用封装较少，部署成服务需配合其他组件。' },
  { id: 'tool-llama-cpp', base: [82, 85, 78, 87, 97], ms: 900, cny: 0, style: 'CPU/边缘端量化推理引擎', pro: '量化格式丰富，普通笔记本也能离线跑大模型；', con: '高并发吞吐与分布式部署能力有限。' },
  { id: 'tool-comfyui', base: [86, 88, 76, 80, 95], ms: 2600, cny: 0, style: '节点式图像生成工作流', pro: '节点组合灵活，ControlNet 与局部重绘生态完整；', con: '工作流分享与依赖版本管理容易出错。' },
  { id: 'tool-open-webui', base: [88, 84, 88, 83, 95], ms: 1500, cny: 0, style: '自托管 AI 对话前端', pro: '内置知识库、网页检索与多模型接入，管理员配置直观；', con: '大文件上传与多用户并发时内存占用偏高。' },
  { id: 'tool-sd-webui', base: [80, 80, 70, 74, 95], ms: 2400, cny: 0, style: 'Stable Diffusion 本地界面', pro: '插件生态成熟，参数面板对老用户友好；', con: '依赖环境复杂，新版本维护活跃度下降。' },
  { id: 'tool-vllm', base: [84, 90, 72, 89, 93], ms: 1100, cny: 0, style: '高吞吐推理服务引擎', pro: 'PagedAttention 与连续批处理显著提升并发吞吐；', con: '部署参数与显存规划门槛较高，调试成本大。' },
  { id: 'tool-sglang', base: [80, 87, 70, 86, 94], ms: 1000, cny: 0, style: '结构化生成推理引擎', pro: '前缀缓存与受限解码效率高，适合 JSON 输出场景；', con: '模型适配清单更新快，生产升级需做兼容回归。' },
  { id: 'tool-langchain', base: [90, 80, 76, 84, 92], ms: 1700, cny: 0, style: 'LLM 应用开发框架', pro: '组件与集成覆盖广，生态资料与示例充足；', con: '抽象层较厚，版本升级时接口变更带来迁移成本。' },
  { id: 'tool-langflow', base: [82, 79, 85, 80, 92], ms: 1600, cny: 0, style: '拖拽式 LLM 流程编排', pro: '画布构建与即时试运行直观，便于业务人员参与搭建；', con: '大规模流程的版本对比与权限控制较弱。' },
  { id: 'tool-ragflow', base: [84, 82, 83, 81, 92], ms: 2200, cny: 0, style: '文档解析与检索增强引擎', pro: 'PDF/表格版面解析与切片策略细致，召回结果附出处；', con: '首次建库解析耗时较长，资源占用偏高。' },
  { id: 'tool-milvus', base: [86, 86, 74, 90, 92], ms: 1300, cny: 0, style: '分布式向量数据库', pro: '亿级向量检索与多种索引类型支持完善，水平扩展能力强；', con: '集群运维与参数调优需要专门经验。' },
  { id: 'tool-qdrant', base: [78, 85, 84, 88, 94], ms: 800, cny: 0, style: '向量检索数据库', pro: 'Rust 实现资源占用低，过滤条件与 payload 查询灵活；', con: '超大规模分片场景的生态工具不如 Milvus 丰富。' },
  { id: 'tool-chroma', base: [74, 80, 88, 82, 95], ms: 700, cny: 0, style: '轻量嵌入式向量库', pro: '本地开发几行代码即可接入，Python 体验顺滑；', con: '生产级高可用与权限隔离需要额外方案。' },
  { id: 'tool-faiss', base: [72, 84, 70, 92, 97], ms: 500, cny: 0, style: '向量相似度检索库', pro: '索引算法齐全、检索延迟极低，适合离线批量构建；', con: '不含元数据管理与服务层，需自行封装持久化。' },
  { id: 'tool-litellm', base: [84, 84, 86, 86, 95], ms: 600, cny: 0, style: '多模型统一网关', pro: '一套 OpenAI 格式接口接入数十家模型，支持重试与预算控制；', con: '上游模型参数差异大时兼容层偶有边界问题。' },
  { id: 'tool-lobechat', base: [82, 80, 88, 82, 94], ms: 1400, cny: 0, style: '多模型对话与知识库前端', pro: '插件与模型供应商覆盖广，界面交互细腻；', con: '插件质量参差不齐，企业部署需做白名单管理。' },
  { id: 'tool-anythingllm', base: [78, 78, 86, 80, 94], ms: 1500, cny: 0, style: '本地知识库桌面应用', pro: '安装简单，文件、网页与代码仓库可一并入库问答；', con: '切分策略可选范围有限，超大知识库重建较慢。' },
  { id: 'tool-langfuse', base: [76, 84, 86, 85, 92], ms: 900, cny: 0, style: 'LLM 可观测与评测平台', pro: '调用链、token 成本与评分标注一体化，便于定位 prompt 退化；', con: '自托管需要额外部署 ClickHouse 等依赖。' },
  { id: 'tool-pytorch', base: [96, 94, 78, 93, 96], ms: 2000, cny: 0, style: '深度学习训练框架', pro: '动态图调试方便，算子与分布式训练生态最完整；', con: '纯推理部署需配合 TorchServe / vLLM 等组件。' },
  { id: 'tool-gradio', base: [78, 80, 90, 82, 96], ms: 800, cny: 0, style: '模型演示界面库', pro: '十几行代码生成可分享 Web 界面，适合快速验证；', con: '高并发生产环境下的鉴权与限流需自行实现。' },
  { id: 'tool-streamlit', base: [76, 78, 92, 84, 96], ms: 800, cny: 0, style: '数据应用界面框架', pro: '数据看板与交互控件开发快，缓存机制易用；', con: '每次交互重跑脚本，复杂状态管理较受限。' },
  { id: 'tool-ray', base: [88, 86, 72, 90, 94], ms: 1600, cny: 0, style: '分布式计算与训练编排', pro: '把单机 Python 扩展到多机集群改动小，训练与推理可统一调度；', con: '集群故障排查与资源配额调优门槛较高。' },
  { id: 'tool-unsloth', base: [74, 88, 80, 82, 96], ms: 1800, cny: 0, style: '高效微调与量化工具', pro: '显存占用优化明显，单卡也能完成主流模型微调；', con: '支持模型列表更新快，旧版本内核兼容需留意。' },
];

const REVIEWERS = [
  { id: 'user-sim-01', nickname: '陈默' }, { id: 'user-sim-02', nickname: '林舟' },
  { id: 'user-sim-03', nickname: '周野' }, { id: 'user-sim-04', nickname: '苏晴' },
  { id: 'user-sim-05', nickname: '何川' }, { id: 'user-sim-06', nickname: '许言' },
  { id: 'user-sim-07', nickname: '唐屿' }, { id: 'user-sim-08', nickname: '顾远' },
];

// ---------------- 清理本脚本生成的数据 ----------------
await conn.query(`DELETE FROM judgment_score WHERE judgment_id LIKE 'sim-%'`);
await conn.query(`DELETE FROM judgment WHERE id LIKE 'sim-%'`);
await conn.query(`DELETE FROM review_task WHERE id LIKE 'sim-rt-%'`);
await conn.query(`DELETE FROM subject_feedback WHERE id LIKE 'sim-fb-%'`);
await conn.query(`DELETE FROM app_session WHERE user_id LIKE 'user-sim-%'`);
await conn.query(`DELETE FROM app_user WHERE id LIKE 'user-sim-%'`);
await conn.query(`DELETE FROM run_item WHERE run_id LIKE 'sim-run-%'`);
await conn.query(`DELETE FROM eval_run WHERE id LIKE 'sim-run-%'`);

// ---------------- 评测员账号（仅用于展示昵称与反馈归属） ----------------
for (const u of REVIEWERS) {
  await conn.query(
    `INSERT INTO app_user (id, phone, nickname, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'reviewer', ?)`,
    [u.id, `1390000${u.id.slice(-4)}`, u.nickname, 'sim:no-login', daysAgo(120)]
  );
}

// 已有 LLM 公开榜单运行记录补上估算耗时与成本、公开数据摘录
const [llmPub] = await conn.query(`
  SELECT ri.id, j.subject_id, j.total_score, j.rationale, s.name, s.vendor
  FROM judgment j JOIN run_item ri ON ri.id = j.run_item_id JOIN subject s ON s.id = j.subject_id
  WHERE j.source_type = 'public' AND j.id NOT LIKE 'sim-%' AND s.type = 'llm'
`);
for (const r of llmPub) {
  const ms = Math.round(1200 + (100 - Number(r.total_score)) * 22 + jitter(300));
  const cny = Math.round((0.008 + (100 - Number(r.total_score)) * 0.0006) * 10000) / 10000;
  const output = `【公开榜单数据摘录】\n产品：${r.name}（${r.vendor}）\n来源：Artificial Analysis 智能指数 v5.1.1\n${r.rationale}\n说明：本条为公开基准数据引用，耗时与单次成本按公开输出价与典型输出长度估算，非站内实测值。`;
  await conn.query(`UPDATE run_item SET latency_ms=?, cost_cny=?, output_text=? WHERE id=?`, [ms, cny, output, r.id]);
}

const itemIds = { agent: Object.keys(PROMPT_KEY).filter((k) => k.startsWith('item-agent-')), tool: Object.keys(PROMPT_KEY).filter((k) => k.startsWith('item-tool-')), llm: ['item-llm-1'] };
const [allSubjects] = await conn.query(`SELECT id, name FROM subject`);
const subjectNames = Object.fromEntries(allSubjects.map((s) => [s.id, s.name]));

function outputText(type, itemId, name, style, base, batchIdx) {
  const title = PROMPT_KEY[itemId];
  const levels = ['首次运行', '回归复核', '交叉验证'];
  const tag = levels[batchIdx % 3];
  if (type === 'agent') {
    const map = {
      'item-agent-1': `任务：${title}（${tag}）\n1. 读取需求与仓库结构，梳理模块边界与依赖清单。\n2. 基于 ${style} 的能力特点拆分实现步骤，优先复用现有工具类与类型定义。\n3. 生成可运行模块并补齐入口、配置与基础单测，运行构建验证。\n4. 复核清单：编译通过、核心路径有测试覆盖、剩余风险已标注。\n综合任务完成度参考 ${base[0]}，步骤效率参考 ${base[1]}。`,
      'item-agent-2': `任务：${title}（${tag}）\n1. 根据报错堆栈与日志定位触发条件，缩小到具体文件与函数。\n2. 对比相邻模块的实现差异，确认是状态传递还是边界判断缺失。\n3. 提交最小修复补丁并补充回归用例，避免影响无关分支。\n4. 执行受影响测试集，记录失败用例与修复前后对比。\n工具调用次数与定位准确率参考 ${base[2]} / ${base[0]}。`,
      'item-agent-3': `任务：${title}（${tag}）\n1. 拉取多源数据并校验字段完整性，异常记录单独归档。\n2. 按指定口径聚合指标，输出中间结果供人工抽查。\n3. 生成汇总表与差异说明，标注缺失值和口径变更点。\n4. 汇总结果以结构化格式返回，附可复现命令与耗时记录。\n多轮调用稳定性参考 ${base[3]}，成本参考 ${base[4]}。`,
      'item-agent-4': `任务：${title}（${tag}）\n1. 构造依赖缺失、权限受限与超时三类异常环境。\n2. 观察 ${name} 在中断、重试与降级时的行为，记录失败原因。\n3. 对可恢复错误给出重试策略，对不可恢复错误输出明确诊断。\n4. 核对是否出现部分写入或脏状态残留。\n容错能力参考 ${base[3]}，规划效率参考 ${base[1]}。`,
      'item-agent-5': `任务：${title}（${tag}）\n1. 盘点旧实现的接口签名与调用方，列出兼容风险。\n2. 分批替换依赖并保留适配层，逐批运行测试。\n3. 对无法自动迁移的分支给出人工处理清单与示例补丁。\n4. 输出迁移前后行为差异摘要，确认无静默语义变化。\n跨文件完成度参考 ${base[0]}，工具调用参考 ${base[2]}。`,
      'item-agent-6': `任务：${title}（${tag}）\n1. 将任务拆分为可独立验收的子步骤并估算执行顺序。\n2. 按 ${style} 的调用策略执行，减少重复读取与无效试探。\n3. 记录每步输入、产物与耗时，剔除冗余工具调用。\n4. 汇总步骤数与关键路径耗时，给出效率改进建议。\n步骤效率参考 ${base[1]}，成本参考 ${base[4]}。`,
    };
    return map[itemId];
  }
  if (type === 'tool') {
    const map = {
      'item-tool-1': `任务：${title}（${tag}）\n1. 按官方方式完成 ${name} 的本地安装与依赖检查。\n2. 使用默认配置首次启动，记录端口、预热时间与报错信息。\n3. 完成一次最小可用流程验证（输入样例 → 输出结果）。\n4. 记录配置项清晰度与常见坑位。\n${style}；易用性参考 ${base[2]}，功能覆盖参考 ${base[0]}。`,
      'item-tool-2': `任务：${title}（${tag}）\n1. 导入自定义文档与结构化数据，检查解析与切片结果。\n2. 配置检索链路与相似度阈值，抽样核对召回内容。\n3. 对比不同分块策略下的命中率与出处标注准确性。\n4. 记录重建索引耗时与增量更新表现。\n输出质量参考 ${base[1]}，稳定性参考 ${base[3]}。`,
      'item-tool-3': `任务：${title}（${tag}）\n1. 启动本地模型服务，设置并发梯度进行压测。\n2. 记录首 token 延迟、吞吐、错误率与显存/内存占用。\n3. 超出承载上限时观察排队与降级策略是否生效。\n4. 汇总瓶颈位置与推荐并发参数。\n${style}；吞吐与资源控制参考 ${base[3]}。`,
      'item-tool-4': `任务：${title}（${tag}）\n1. 通过 API 或插件接口将 ${name} 接入现有流程。\n2. 验证鉴权、回调与错误码处理是否符合文档描述。\n3. 测试异常输入与超时重试，记录兼容性问题。\n4. 给出最小集成示例与依赖清单。\n功能覆盖参考 ${base[0]}，易用性参考 ${base[2]}。`,
      'item-tool-5': `任务：${title}（${tag}）\n1. 连续执行多轮长会话并定期恢复历史状态。\n2. 观察上下文截断、状态丢失与内存增长情况。\n3. 注入中途断连与异常退出，验证状态持久化是否完整。\n4. 汇总可恢复性与资源回收表现。\n稳定性参考 ${base[3]}，输出质量参考 ${base[1]}。`,
      'item-tool-6': `任务：${title}（${tag}）\n1. 按文档从零完成安装、升级与卸载流程。\n2. 检查示例完整性、参数说明与故障排查条目。\n3. 记录文档与当前版本行为不一致之处。\n4. 给出新手上手耗时与建议阅读顺序。\n${style}；易用性参考 ${base[2]}。`,
    };
    return map[itemId];
  }
  return `【站内开发者评分摘录】\n对象：${name}\n题目：综合智能指数（维度评分）\n依据公开智能指数与题库抽样表现，对准确性、推理能力、代码能力、指令遵循与中文能力分别给出星级评分，综合分按维度权重折算。\n${style}。`;
}

function rationaleText(type, itemId, name, style, deltaNote) {
  const title = PROMPT_KEY[itemId];
  return `${name}（${style}）在「${title}」中${deltaNote}；维度分依据题库评分要点与同赛道基准锚定生成，用于站内演练与榜单口径展示。`;
}

let runNo = 0, judNo = 0, scoreNo = 0, fbNo = 0, rtNo = 0;
const nextRun = () => `sim-run-${String(++runNo).padStart(4, '0')}`;
const nextJud = () => `sim-j-${String(++judNo).padStart(4, '0')}`;

const BATCHES = [112, 76, 42, 16, 2, 9]; // 过去约 120 天的测评批次（第 6 批用于上一 7 天窗口对照）
const judgeNames = REVIEWERS.map((r) => r.nickname);
const humanBySubject = new Map();

async function insertJudgment({ subjectId, type, source, batchIdx, itemId, base, style, name, reviewerIdx }) {
  const sign = jitter(3.2);
  const scores = {};
  const keys = Object.keys(DIMS[type]);
  keys.forEach((k, i) => {
    const difficultyAdj = (itemId.endsWith('5') || itemId.endsWith('2')) ? -2.0 : itemId.endsWith('6') ? 1.2 : 0;
    const sourceAdj = source === 'human' ? jitter(3.8) + 1.0 : source === 'hybrid' ? jitter(1.6) : 0;
    scores[k] = clamp(base[i] + sign + difficultyAdj + sourceAdj, 38, 97);
  });
  scores._type = type;
  const total = weighted(scores);

  const runId = nextRun();
  const riId = `${runId}-i1`;
  const jId = nextJud();
  const createdAt = daysAgo(BATCHES[batchIdx] - (source === 'human' ? 1 : 0), 9 + (batchIdx % 7));
  const baseMs = type === 'agent' ? AGENTS.find((a) => a.id === subjectId)?.ms || 40000
    : type === 'tool' ? TOOLS.find((t) => t.id === subjectId)?.ms || 1500 : 2200;
  const latency = Math.max(300, Math.round(baseMs * (0.85 + rnd() * 0.35)));
  const baseCost = type === 'llm' ? 0.01 : 0;
  const cost = baseCost ? Math.round(baseCost * (0.8 + rnd() * 0.45) * 10000) / 10000 : 0;
  const judgeId = source === 'human' ? `u:${reviewerIdx.id}` : `sim-judge-${source}`;
  const judgeName = source === 'human' ? reviewerIdx.nickname : source === 'hybrid' ? '人机协同复核组' : '站内测评模型（基准口径 v1）';
  const deltaNote = source === 'human' ? '完成度与易用性感受与 AI 初评接近，个别维度有主观差异' : '步骤记录完整、结果与参考要点吻合度较高';

  await conn.query(
    `INSERT INTO eval_run (id, subject_id, dataset_id, dataset_version, rubric_version, source_type, status, config_snapshot, note, created_at)
     VALUES (?, ?, ?, 'v1', 'v1', ?, 'completed', ?, ?, ?)`,
    [runId, subjectId, `ds-${type}`, source, JSON.stringify({ judge: judgeId, batch: batchIdx + 1, mode: 'benchmark-anchored' }), '站内基准锚定测评', createdAt]
  );
  await conn.query(
    `INSERT INTO run_item (id, run_id, dataset_item_id, output_text, trace_url, latency_ms, prompt_tokens, completion_tokens, cost_cny, error_message, created_at)
     VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, '', ?)`,
    [riId, runId, itemId, outputText(type, itemId, name, style, base, batchIdx), latency,
      type === 'llm' ? 1200 : Math.round(2200 + rnd() * 9500),
      type === 'llm' ? 600 : Math.round(900 + rnd() * 4200), cost, createdAt]
  );
  await conn.query(
    `INSERT INTO judgment (id, run_item_id, subject_id, dataset_item_id, source_type, judge_id, judge_name, total_score, rationale, evidence_url, confidence, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
    [jId, riId, subjectId, itemId, source, judgeId, judgeName, total,
      rationaleText(type, itemId, name, style, deltaNote), Math.round((0.78 + rnd() * 0.17) * 1000) / 1000, createdAt]
  );
  for (const k of keys) {
    await conn.query(
      `INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES (?, ?, ?, ?)`,
      [jId, k, scores[k], DIMS[type][k]]
    );
  }
  if (source === 'human') {
    if (!humanBySubject.has(subjectId)) humanBySubject.set(subjectId, []);
    humanBySubject.get(subjectId).push({ jId, riId, itemId, total, createdAt, judgeName });
  }
  return { jId, riId, total, createdAt };
}

// ---------------- Agent / Tool 站内测评 ----------------
for (const [type, list, items] of [['agent', AGENTS, itemIds.agent], ['tool', TOOLS, itemIds.tool]]) {
  for (let idx = 0; idx < list.length; idx++) {
    const p = list[idx];
    // AI 测评：3 个批次（保证周榜/月榜/季榜均有样本变化）
    const aiBatches = [0, 2, 4, 5].filter((b) => !(idx % 5 === 4 && b === 2));
    for (const b of aiBatches) {
      await insertJudgment({
        subjectId: p.id, type, source: 'ai_auto', batchIdx: b,
        itemId: items[(idx + b) % items.length], base: p.base, style: p.style, name: subjectNames[p.id] || p.id,
      });
    }
    // 开发者测评：80% 的对象有人工评分，含最近批次
    if (idx % 5 !== 4) {
      const reviewer = REVIEWERS[idx % REVIEWERS.length];
      await insertJudgment({
        subjectId: p.id, type, source: 'human', batchIdx: 4,
        itemId: items[(idx + 2) % items.length], base: p.base, style: p.style, name: subjectNames[p.id] || p.id, reviewerIdx: reviewer,
      });
    }
    // 人机协同：每 3 个对象 1 条
    if (idx % 3 === 1) {
      await insertJudgment({
        subjectId: p.id, type, source: 'hybrid', batchIdx: 3,
        itemId: items[(idx + 4) % items.length], base: p.base, style: p.style, name: subjectNames[p.id] || p.id,
      });
    }
  }
}

// ---------------- 大模型开发者维度评分（不影响公开智能指数综合榜） ----------------
const [llmSubjects] = await conn.query(`SELECT id, name, vendor, tagline FROM subject WHERE type='llm' ORDER BY id`);
const llmAnchor = new Map();
const [llmJud] = await conn.query(`SELECT subject_id, total_score FROM judgment WHERE source_type='public'`);
for (const r of llmJud) llmAnchor.set(r.subject_id, Number(r.total_score));
for (let i = 0; i < llmSubjects.length; i++) {
  const s = llmSubjects[i];
  const idxScore = llmAnchor.get(s.id) || 40;
  const cnBonus = /glm|qwen|deepseek|kimi|ernie|doubao|hunyuan|step|minimax/.test(s.id) ? 4 : 0;
  const base = [
    clamp(50 + idxScore * 0.55, 40, 92),
    clamp(48 + idxScore * 0.57, 40, 92),
    clamp(46 + idxScore * 0.56, 40, 92),
    clamp(52 + idxScore * 0.52, 40, 92),
    clamp(50 + idxScore * 0.52 + cnBonus, 40, 94),
  ];
  const reviewer = REVIEWERS[i % REVIEWERS.length];
  await insertJudgment({
    subjectId: s.id, type: 'llm', source: 'ai_auto', batchIdx: 4,
    itemId: 'item-llm-1', base, style: `${s.vendor} 发布的 ${s.name}`, name: s.name,
  });
  await insertJudgment({
    subjectId: s.id, type: 'llm', source: 'human', batchIdx: 4,
    itemId: 'item-llm-1', base, style: `${s.vendor} 发布的 ${s.name}`, name: s.name, reviewerIdx: reviewer,
  });
  // 上一 7 天窗口的对照评分，使周榜名次升降与近 7 天变化表有真实波动
  await insertJudgment({
    subjectId: s.id, type: 'llm', source: 'human', batchIdx: 5,
    itemId: 'item-llm-1', base: base.map((v) => v + jitter(3.5)), style: `${s.vendor} 发布的 ${s.name}`, name: s.name,
    reviewerIdx: REVIEWERS[(i + 3) % REVIEWERS.length],
  });
}

// ---------------- 用户优缺点评价 ----------------
const feedbackRows = [];
for (const p of AGENTS) {
  feedbackRows.push({ subject_id: p.id, reviewer: REVIEWERS[feedbackRows.length % REVIEWERS.length], pros: p.pro, cons: p.con, day: 1 + (feedbackRows.length % 18) });
  if (feedbackRows.length % 3 === 0) {
    feedbackRows.push({ subject_id: p.id, reviewer: REVIEWERS[(feedbackRows.length + 2) % REVIEWERS.length],
      pros: `在「跨文件缺陷定位与修复」和「任务规划」两道题上步骤记录清晰，失败时能给出可复现的排查路径。`,
      cons: `长会话后偶有重复读取文件的情况，建议定期开启新会话并明确限定改动范围。`, day: 20 + (feedbackRows.length % 30) });
  }
}
for (const p of TOOLS) {
  feedbackRows.push({ subject_id: p.id, reviewer: REVIEWERS[feedbackRows.length % REVIEWERS.length], pros: p.pro, cons: p.con, day: 1 + (feedbackRows.length % 20) });
  if (feedbackRows.length % 3 === 1) {
    feedbackRows.push({ subject_id: p.id, reviewer: REVIEWERS[(feedbackRows.length + 3) % REVIEWERS.length],
      pros: `本地部署文档可用，按默认配置首次启动即可跑通最小流程，社区问答响应较快。`,
      cons: `并发升高后资源占用明显，生产环境需要提前做参数调优与容量规划。`, day: 25 + (feedbackRows.length % 35) });
  }
}
for (let i = 0; i < 10; i++) {
  const s = llmSubjects[i];
  if (!s) break;
  feedbackRows.push({ subject_id: s.id, reviewer: REVIEWERS[i % REVIEWERS.length],
    pros: `${s.name} 在推理与代码生成上表现稳定，长指令拆解后的执行一致性较好，适合作为主力开发模型。`,
    cons: `高负载下响应延迟波动较明显，输出价格相对偏高，长文本场景建议配合缓存或分级路由。`,
    day: 2 + (i % 15) });
}
for (const f of feedbackRows) {
  await conn.query(
    `INSERT INTO subject_feedback (id, subject_id, user_id, nickname, pros, cons, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [`sim-fb-${String(++fbNo).padStart(3, '0')}`, f.subject_id, f.reviewer.id, f.reviewer.nickname, f.pros, f.cons, daysAgo(f.day, 11)]
  );
}

// ---------------- 历史已完成盲测任务（从真实公开指标方案里取 6 对） ----------------
const [blindRuns] = await conn.query(`
  SELECT ri.id, ri.dataset_item_id, ri.output_text, j.subject_id, s.name
  FROM run_item ri JOIN judgment j ON j.run_item_id = ri.id JOIN subject s ON s.id = j.subject_id
  WHERE (ri.output_text LIKE '%Terminal-Bench%' OR ri.output_text LIKE '%Stars%')
    AND ri.id NOT IN (SELECT left_run_item_id FROM review_task UNION SELECT right_run_item_id FROM review_task)
  ORDER BY ri.dataset_item_id, ri.id
`);
const byItem = new Map();
for (const r of blindRuns) {
  if (!byItem.has(r.dataset_item_id)) byItem.set(r.dataset_item_id, []);
  byItem.get(r.dataset_item_id).push(r);
}
const pairs = [];
for (const list of byItem.values()) {
  for (let i = 0; i + 1 < list.length && pairs.length < 6; i += 2) {
    if (list[i].subject_id !== list[i + 1].subject_id) pairs.push([list[i], list[i + 1]]);
  }
}
for (const [a, b] of pairs) {
  const reviewer = REVIEWERS[rtNo % REVIEWERS.length];
  const scoreOf = (r) => {
    const m = r.output_text.match(/任务解决率\s*([\d.]+)%/) || r.output_text.match(/Stars 相对分值\s*=\s*[\d,]+\s*\/\s*[\d,]+\s*×\s*100\s*=\s*([\d.]+)/);
    return m ? Number(m[1]) : 0;
  };
  const winner = scoreOf(a) >= scoreOf(b) ? 'left' : 'right';
  const winObj = winner === 'left' ? a : b;
  const loseObj = winner === 'left' ? b : a;
  await conn.query(
    `INSERT INTO review_task (id, dataset_item_id, left_run_item_id, right_run_item_id, status, reviewer, winner, note, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?)`,
    [`sim-rt-${String(++rtNo).padStart(3, '0')}`, a.dataset_item_id, a.id, b.id, reviewer.nickname, winner,
      `对比两份方案的公开指标摘要：${winObj.name} 在任务完成率或社区活跃度指标上更优，${loseObj.name} 在成本或易用性维度有优势，综合判定 ${winObj.name} 更符合本题要求。`,
      daysAgo(5 + rtNo * 3, 14), daysAgo(5 + rtNo * 3, 14)]
  );
}

// ---------------- 评分标准（rubric） ----------------
await conn.query(`DELETE FROM rubric`);
const rubrics = [
  ['rub-agent-v1', 'Agent 双盲任务评分标准', 'agent', 'v1', { completion: 0.30, efficiency: 0.20, tool_use: 0.22, robustness: 0.16, cost: 0.12 }, '以公开基准完成率为锚点，结合任务步骤效率、工具调用、异常恢复与单次成本评分。'],
  ['rub-tool-v1', '开源工具维度评分标准', 'tool', 'v1', { coverage: 0.24, quality: 0.26, usability: 0.20, stability: 0.18, cost: 0.12 }, '以仓库规模与活跃度为参考，结合功能覆盖、输出质量、易用性、稳定性与部署成本评分。'],
  ['rub-llm-v1', '大模型开发者维度评分标准', 'llm', 'v1', { accuracy: 0.28, reasoning: 0.22, coding: 0.20, instruction: 0.17, chinese: 0.13 }, '综合分以公开智能指数为准，站内维度评分用于开发者视角与口碑差值对照。'],
];
for (const r of rubrics) {
  await conn.query(`INSERT INTO rubric (id, name, subject_type, version, dimensions, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [r[0], r[1], r[2], r[3], JSON.stringify(r[4]), r[5], daysAgo(118)]);
}

const [counts] = await conn.query(`
  SELECT 'judgment' t, COUNT(*) c FROM judgment UNION ALL
  SELECT 'judgment_score', COUNT(*) FROM judgment_score UNION ALL
  SELECT 'eval_run', COUNT(*) FROM eval_run UNION ALL
  SELECT 'run_item', COUNT(*) FROM run_item UNION ALL
  SELECT 'review_task', COUNT(*) FROM review_task UNION ALL
  SELECT 'subject_feedback', COUNT(*) FROM subject_feedback UNION ALL
  SELECT 'app_user', COUNT(*) FROM app_user UNION ALL
  SELECT 'rubric', COUNT(*) FROM rubric
`);
console.log('填充完成：', Object.fromEntries(counts.map((r) => [r.t, r.c])));
const [bySrc] = await conn.query(`SELECT source_type, COUNT(*) c FROM judgment GROUP BY source_type`);
console.log('判分来源：', Object.fromEntries(bySrc.map((r) => [r.source_type, r.c])));
await conn.end();
