import fs from 'node:fs/promises';
import path from 'node:path';
import { weightedTotalScore } from './analytics';
import { executeSql, isMySqlEnabled, onSqlWrite, queryRows } from './db';
export { computeLeaderboard } from './analytics';
import {
  DIMENSIONS_BY_TYPE,
  defaultSettings,
  type AppSession,
  type AppSettings,
  type AppUser,
  type AuditLog,
  type AuthUser,
  type EvalDatabase,
  type Judgment,
  type JudgmentScore,
  type ReviewTask,
  type RunItem,
  type SourceType,
  type Subject,
  type SubjectFeedback,
  type SubjectType,
} from './types';

const DATA_DIR = path.join(process.cwd(), 'data');
const DEMO_FILE = path.join(DATA_DIR, 'demo-db.json');
const SEED_FILE = path.join(DATA_DIR, 'seed.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

let writeChain: Promise<unknown> = Promise.resolve();

/** 数据库读缓存：避免每次页面请求全量查询 10 张表 */
const DB_CACHE_TTL_MS = 30_000;
let dbCache: { db: EvalDatabase; slim: EvalDatabase; board: EvalDatabase; at: number } | null = null;

export function invalidateDatabaseCache(): void {
  dbCache = null;
}

// 任何 SQL 写操作后自动失效缓存，保证数据实时性
onSqlWrite(invalidateDatabaseCache);

function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value as T;
  try {
    return JSON.parse(String(value)) as T;
  } catch {
    return fallback;
  }
}

export function getMode(): 'mysql' | 'demo' {
  return isMySqlEnabled() ? 'mysql' : 'demo';
}

function mergeSettings(raw: unknown): AppSettings {
  const base = defaultSettings();
  const dw = (raw as AppSettings | undefined)?.dimension_weights;
  if (!dw || typeof dw !== 'object') return base;
  for (const type of ['llm', 'agent', 'tool'] as SubjectType[]) {
    const src = dw[type];
    if (!src || typeof src !== 'object') continue;
    for (const [k, v] of Object.entries(src)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) base.dimension_weights[type][k] = n;
    }
  }
  return base;
}

export async function getSettings(): Promise<AppSettings> {
  if (isMySqlEnabled()) {
    const rows = await queryRows<{ v: unknown }>("SELECT v FROM app_setting WHERE k = 'settings' LIMIT 1");
    const raw = rows[0]?.v;
    return mergeSettings(typeof raw === 'string' ? parseJson<AppSettings | undefined>(raw, undefined) : (raw as AppSettings | undefined));
  }
  try {
    const raw = await fs.readFile(SETTINGS_FILE, 'utf8');
    return mergeSettings(JSON.parse(raw));
  } catch {
    return defaultSettings();
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const payload = JSON.stringify(settings);
  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO app_setting (k, v, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v), updated_at = VALUES(updated_at)',
      ['settings', payload, new Date().toISOString().replace('T', ' ').slice(0, 23)]
    );
  } else {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(SETTINGS_FILE, payload, 'utf8');
  }
}

async function loadDemoDb(): Promise<EvalDatabase> {
  const normalize = (data: EvalDatabase): EvalDatabase => ({
    ...data,
    users: Array.isArray(data.users) ? data.users : [],
    sessions: Array.isArray(data.sessions) ? data.sessions : [],
    feedbacks: Array.isArray(data.feedbacks) ? data.feedbacks : [],
  });
  try {
    const raw = await fs.readFile(DEMO_FILE, 'utf8');
    return normalize(JSON.parse(raw) as EvalDatabase);
  } catch {
    const seed = await fs.readFile(SEED_FILE, 'utf8');
    const data = normalize(JSON.parse(seed) as EvalDatabase);
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(DEMO_FILE, JSON.stringify(data, null, 2), 'utf8');
    return data;
  }
}

async function saveDemoDb(db: EvalDatabase): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DEMO_FILE, JSON.stringify(db, null, 2), 'utf8');
}

export async function loadDatabase(opts?: { includeOutputs?: boolean; forBoards?: boolean }): Promise<EvalDatabase> {
  if (!isMySqlEnabled()) {
    throw new Error('必须配置数据库环境变量（DB_HOST、DB_NAME、DB_USER）才能运行项目。如需初始化数据库，请运行 npm run db:init');
  }

  if (dbCache && Date.now() - dbCache.at < DB_CACHE_TTL_MS) {
    if (opts?.includeOutputs) return dbCache.db;
    if (opts?.forBoards) return dbCache.board;
    return dbCache.slim;
  }

  const [subjects, datasets, dataset_items, runs, run_items, judgments, scores, review_tasks, feedbacks, audit_logs] =
    await Promise.all([
      queryRows<Record<string, unknown>>('SELECT * FROM subject'),
      queryRows<Record<string, unknown>>('SELECT * FROM dataset'),
      queryRows<Record<string, unknown>>('SELECT * FROM dataset_item'),
      queryRows<Record<string, unknown>>('SELECT * FROM eval_run'),
      queryRows<Record<string, unknown>>('SELECT * FROM run_item'),
      queryRows<Record<string, unknown>>('SELECT * FROM judgment'),
      queryRows<Record<string, unknown>>('SELECT dimension, score, weight, judgment_id FROM judgment_score'),
      queryRows<Record<string, unknown>>('SELECT * FROM review_task'),
      queryRows<Record<string, unknown>>('SELECT * FROM subject_feedback'),
      queryRows<Record<string, unknown>>('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 500'),
    ]);

  const scoreMap = new Map<string, JudgmentScore[]>();
  for (const s of scores) {
    const key = String(s.judgment_id);
    const arr = scoreMap.get(key) || [];
    arr.push({ dimension: String(s.dimension), score: Number(s.score), weight: Number(s.weight ?? 1) });
    scoreMap.set(key, arr);
  }

  // run_item 表不含 subject_id，对象归属存在 eval_run 上，加载时补齐
  const runSubjectById = new Map(runs.map((r) => [String(r.id), String(r.subject_id)]));

  const db: EvalDatabase = {
    subjects: subjects.map((r) => ({ ...r, tags: parseJson<string[]>(r.tags, []), status: (r.status as Subject['status']) || 'published' })) as unknown as Subject[],
    datasets: datasets as unknown as EvalDatabase['datasets'],
    dataset_items: dataset_items.map((r) => ({ ...r, dimensions: parseJson<string[]>(r.dimensions, []) })) as unknown as EvalDatabase['dataset_items'],
    runs: runs.map((r) => ({ ...r, config_snapshot: parseJson<Record<string, unknown>>(r.config_snapshot, {}) })) as unknown as EvalDatabase['runs'],
    run_items: run_items.map((r) => ({
      ...r,
      subject_id: r.subject_id ? String(r.subject_id) : (runSubjectById.get(String(r.run_id)) || ''),
    })) as unknown as RunItem[],
    judgments: judgments.map((r) => ({ ...r, total_score: Number(r.total_score), confidence: r.confidence === null ? null : Number(r.confidence), scores: scoreMap.get(String(r.id)) || [] })) as unknown as Judgment[],
    review_tasks: review_tasks.map((r) => ({ ...r, note: r.note ?? '', reviewer: r.reviewer ?? '' })) as unknown as ReviewTask[],
    feedbacks: feedbacks as unknown as SubjectFeedback[],
    audit_logs: audit_logs as unknown as AuditLog[],
  };
  // 默认剥离 run_item.output_text（约 1MB+），仅详情页等需要时通过 includeOutputs 取回，减小 RSC 传输体积
  const slim: EvalDatabase = { ...db, run_items: db.run_items.map((r) => ({ ...r, output_text: '' })) };
  // 榜单页专用：human 判分的理由/判分者名、evidence_url、run_item 冗余字段、反馈/审计/盲测任务均不下发，
  // 公共与 AI 判分的 rationale 需保留（工具仓库信息提取、榜单展开摘要用）
  const board: EvalDatabase = {
    ...slim,
    judgments: db.judgments.map((j) => ({
      ...j,
      rationale: j.source_type === 'human' ? '' : j.rationale,
      evidence_url: '',
      judge_name: '',
      confidence: null,
    })),
    run_items: db.run_items.map((r) => ({
      ...r,
      output_text: '',
      trace_url: '',
      prompt_tokens: 0,
      completion_tokens: 0,
      error_message: '',
      created_at: '',
    })),
    runs: [],
    review_tasks: [],
    feedbacks: [],
    audit_logs: [],
  };
  dbCache = { db, slim, board, at: Date.now() };
  if (opts?.includeOutputs) return db;
  if (opts?.forBoards) return board;
  return slim;
}

function mutateDemo(fn: (db: EvalDatabase) => void): Promise<void> {
  const next = writeChain.then(async () => {
    const db = await loadDemoDb();
    fn(db);
    await saveDemoDb(db);
  });
  writeChain = next.catch(() => undefined);
  return next;
}

export async function createSubject(input: Partial<Subject>): Promise<Subject> {
  const subject: Subject = {
    id: input.id || `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    type: (input.type || 'llm') as SubjectType,
    name: input.name || '未命名对象',
    vendor: input.vendor || '未知厂商',
    version: input.version || 'v1',
    tagline: input.tagline || '',
    description: input.description || '',
    logo_text: input.logo_text || (input.name || 'AI').slice(0, 2),
    accent: input.accent || '#2563eb',
    tags: input.tags || [],
    website: input.website || '',
    status: (input.status as Subject['status']) || 'published',
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 23),
  };

  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO subject (id,type,name,vendor,version,tagline,description,logo_text,accent,tags,website,status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      [subject.id, subject.type, subject.name, subject.vendor, subject.version, subject.tagline, subject.description, subject.logo_text, subject.accent, JSON.stringify(subject.tags), subject.website, subject.status]
    );
  } else {
    await mutateDemo((db) => db.subjects.push(subject));
  }
  return subject;
}

export async function createDatasetItem(input: {
  dataset_id: string;
  title: string;
  prompt: string;
  reference_answer?: string;
  rubric_notes?: string;
  difficulty?: 'easy' | 'medium' | 'hard';
}): Promise<void> {
  const db = await loadDatabase();
  const dataset = db.datasets.find((d) => d.id === input.dataset_id);
  if (!dataset) throw new Error('题库不存在');
  const id = `item-${Date.now().toString(36)}`;
  const dimensions = DIMENSIONS_BY_TYPE[dataset.subject_type].map((d) => d.key);
  const created_at = new Date().toISOString().replace('T', ' ').slice(0, 23);

  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO dataset_item (id,dataset_id,dataset_version,title,prompt,reference_answer,rubric_notes,dimensions,difficulty) VALUES (?,?,?,?,?,?,?,?,?)',
      [id, dataset.id, dataset.version, input.title, input.prompt, input.reference_answer || '', input.rubric_notes || '', JSON.stringify(dimensions), input.difficulty || 'medium']
    );
  } else {
    await mutateDemo((target) => {
      target.dataset_items.push({
        id,
        dataset_id: dataset.id,
        dataset_version: dataset.version,
        title: input.title,
        prompt: input.prompt,
        reference_answer: input.reference_answer || '',
        rubric_notes: input.rubric_notes || '',
        dimensions,
        difficulty: input.difficulty || 'medium',
        created_at,
      });
    });
  }
}

export async function createJudgment(input: {
  subject_id: string;
  dataset_item_id: string;
  source_type: SourceType;
  judge_id?: string;
  judge_name: string;
  scores: JudgmentScore[];
  rationale: string;
  output_text?: string;
  evidence_url?: string;
}): Promise<Judgment> {
  const db = await loadDatabase();
  const item = db.dataset_items.find((i) => i.id === input.dataset_item_id);
  if (!item) throw new Error('题目不存在');
  const subject = db.subjects.find((s) => s.id === input.subject_id);
  if (!subject) throw new Error('被测对象不存在');

  const id = `j-${Date.now().toString(36)}`;
  const runId = `run-${Date.now().toString(36)}`;
  const runItemId = `ri-${Date.now().toString(36)}`;
  const created_at = new Date().toISOString().replace('T', ' ').slice(0, 23);
  const total = weightedTotalScore(input.scores);
  const judgment: Judgment = {
    id,
    run_item_id: runItemId,
    subject_id: input.subject_id,
    dataset_item_id: input.dataset_item_id,
    source_type: input.source_type,
    judge_id: input.judge_id || (input.source_type === 'human' ? 'manual-reviewer' : 'manual-ai-judge'),
    judge_name: input.judge_name,
    total_score: total,
    rationale: input.rationale,
    evidence_url: input.evidence_url || '',
    confidence: input.source_type === 'human' ? 0.95 : 0.85,
    created_at,
    scores: input.scores,
  };

  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO eval_run (id,subject_id,dataset_id,dataset_version,rubric_version,source_type,status,config_snapshot,note) VALUES (?,?,?,?,?,?,?,?,?)',
      [runId, subject.id, item.dataset_id, item.dataset_version, 'v1', input.source_type, 'completed', JSON.stringify({ mode: 'manual-entry' }), '后台手工录入']
    );
    await executeSql(
      'INSERT INTO run_item (id,run_id,dataset_item_id,output_text,trace_url,latency_ms,prompt_tokens,completion_tokens,cost_cny,error_message) VALUES (?,?,?,?,?,?,?,?,?,?)',
      [runItemId, runId, item.id, input.output_text || '', '', 0, 0, 0, 0, '']
    );
    await executeSql(
      'INSERT INTO judgment (id,run_item_id,subject_id,dataset_item_id,source_type,judge_id,judge_name,total_score,rationale,evidence_url,confidence) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [id, runItemId, subject.id, item.id, input.source_type, judgment.judge_id, judgment.judge_name, total, input.rationale, judgment.evidence_url, judgment.confidence]
    );
    for (const s of input.scores) {
      await executeSql(
        'INSERT INTO judgment_score (judgment_id,dimension,score,weight) VALUES (?,?,?,?)',
        [id, s.dimension, s.score, s.weight]
      );
    }
  } else {
    await mutateDemo((target) => {
      target.runs.push({
        id: runId,
        subject_id: subject.id,
        dataset_id: item.dataset_id,
        dataset_version: item.dataset_version,
        rubric_version: 'v1',
        source_type: input.source_type,
        status: 'completed',
        config_snapshot: { mode: 'manual-entry' },
        note: '后台手工录入',
        created_at,
      });
      target.run_items.push({
        id: runItemId,
        run_id: runId,
        dataset_item_id: item.id,
        subject_id: subject.id,
        output_text: input.output_text || '',
        trace_url: '',
        latency_ms: 0,
        prompt_tokens: 0,
        completion_tokens: 0,
        cost_cny: 0,
        error_message: '',
        created_at,
      });
      target.judgments.push(judgment);
    });
  }
  return judgment;
}

/** 覆盖更新已有判分（同一评测者重复评分时更新而非累加） */
export async function updateJudgment(input: {
  id: string;
  judge_name: string;
  total_score: number;
  rationale: string;
  scores: JudgmentScore[];
}): Promise<void> {
  // 分数变更视为最新一次评测：刷新 created_at，使周期榜（周/月/季）按最新评分归属当前窗口
  const touched_at = new Date().toISOString().replace('T', ' ').slice(0, 23);
  if (isMySqlEnabled()) {
    await executeSql('UPDATE judgment SET judge_name = ?, total_score = ?, rationale = ?, created_at = ? WHERE id = ?', [
      input.judge_name,
      input.total_score,
      input.rationale,
      touched_at,
      input.id,
    ]);
    await executeSql('DELETE FROM judgment_score WHERE judgment_id = ?', [input.id]);
    for (const s of input.scores) {
      await executeSql('INSERT INTO judgment_score (judgment_id, dimension, score, weight) VALUES (?,?,?,?)', [
        input.id,
        s.dimension,
        s.score,
        s.weight,
      ]);
    }
  } else {
    await mutateDemo((db) => {
      const j = db.judgments.find((x) => x.id === input.id);
      if (!j) return;
      j.judge_name = input.judge_name;
      j.total_score = input.total_score;
      j.rationale = input.rationale;
      j.scores = input.scores;
      j.created_at = touched_at;
    });
  }
}

/**
 * 清除某对象由「AI 测评重跑」写入的历史判分（judge_id 形如 ai-eval:*）。
 * 重跑前调用，保证榜单只统计最近一次 AI 测评结果；手工录入的 ai_auto 判分不受影响。
 */
export async function clearAutoEvalJudgments(subjectId: string): Promise<number> {
  if (isMySqlEnabled()) {
    const rows = await queryRows<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM judgment WHERE subject_id = ? AND source_type = 'ai_auto' AND judge_id LIKE 'ai-eval:%'",
      [subjectId]
    );
    const count = Number(rows[0]?.cnt ?? 0);
    if (!count) return 0;
    await executeSql(
      "DELETE js FROM judgment_score js JOIN judgment j ON js.judgment_id = j.id WHERE j.subject_id = ? AND j.source_type = 'ai_auto' AND j.judge_id LIKE 'ai-eval:%'",
      [subjectId]
    );
    await executeSql(
      "DELETE FROM judgment WHERE subject_id = ? AND source_type = 'ai_auto' AND judge_id LIKE 'ai-eval:%'",
      [subjectId]
    );
    return count;
  }
  let removed = 0;
  await mutateDemo((db) => {
    const stale = new Set(
      db.judgments
        .filter((j) => j.subject_id === subjectId && j.source_type === 'ai_auto' && j.judge_id.startsWith('ai-eval:'))
        .map((j) => j.id)
    );
    removed = stale.size;
    db.judgments = db.judgments.filter((j) => !stale.has(j.id));
  });
  return removed;
}

export async function submitReview(input: {
  task_id: string;
  winner: 'left' | 'right' | 'tie';
  reviewer: string;
  note?: string;
}): Promise<void> {
  const updated_at = new Date().toISOString().replace('T', ' ').slice(0, 23);
  if (isMySqlEnabled()) {
    await executeSql(
      "UPDATE review_task SET status='completed', reviewer=?, winner=?, note=?, updated_at=? WHERE id=?",
      [input.reviewer, input.winner, input.note || '', updated_at, input.task_id]
    );
  } else {
    await mutateDemo((db) => {
      const task = db.review_tasks.find((t) => t.id === input.task_id);
      if (task) {
        task.status = 'completed';
        task.reviewer = input.reviewer;
        task.winner = input.winner;
        task.note = input.note || '';
        task.updated_at = updated_at;
      }
    });
  }
}

export async function createReviewTask(input: {
  dataset_item_id: string;
  left_run_item_id: string;
  right_run_item_id: string;
}): Promise<void> {
  const id = `rt-${Date.now().toString(36)}`;
  const now = new Date().toISOString().replace('T', ' ').slice(0, 23);
  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO review_task (id,dataset_item_id,left_run_item_id,right_run_item_id,status) VALUES (?,?,?,?,?)',
      [id, input.dataset_item_id, input.left_run_item_id, input.right_run_item_id, 'pending']
    );
  } else {
    await mutateDemo((db) => {
      db.review_tasks.unshift({
        id,
        dataset_item_id: input.dataset_item_id,
        left_run_item_id: input.left_run_item_id,
        right_run_item_id: input.right_run_item_id,
        status: 'pending',
        reviewer: '',
        winner: null,
        note: '',
        created_at: now,
        updated_at: now,
      });
    });
  }
}

export async function countUsers(): Promise<number> {
  if (isMySqlEnabled()) {
    const rows = await queryRows<{ c: number }>('SELECT COUNT(*) AS c FROM app_user');
    return Number(rows[0]?.c || 0);
  }
  const db = await loadDemoDb();
  return db.users?.length || 0;
}

export async function findUserByPhone(phone: string) {
  if (isMySqlEnabled()) {
    const rows = await queryRows<Record<string, unknown>>('SELECT * FROM app_user WHERE phone = ? LIMIT 1', [phone]);
    return rows[0] as unknown as AppUser | undefined;
  }
  const db = await loadDemoDb();
  return db.users?.find((u) => u.phone === phone);
}

export async function findUsersByNickname(nickname: string): Promise<AppUser[]> {
  if (isMySqlEnabled()) {
    const rows = await queryRows<Record<string, unknown>>('SELECT * FROM app_user WHERE nickname = ?', [nickname]);
    return rows as unknown as AppUser[];
  }
  const db = await loadDemoDb();
  return (db.users || []).filter((u) => u.nickname === nickname);
}

export async function createUser(input: {
  phone: string;
  nickname: string;
  password_hash: string;
  role: 'admin' | 'reviewer';
}): Promise<AppUser> {
  const user: AppUser = {
    id: `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    ...input,
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 23),
  };
  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO app_user (id,phone,nickname,password_hash,role) VALUES (?,?,?,?,?)',
      [user.id, user.phone, user.nickname, user.password_hash, user.role]
    );
  } else {
    await mutateDemo((db) => {
      db.users = db.users || [];
      db.users.push(user);
    });
  }
  return user;
}

export async function createSessionRecord(token_hash: string, user_id: string, expires_at: string): Promise<void> {
  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO app_session (token_hash,user_id,expires_at) VALUES (?,?,?)',
      [token_hash, user_id, expires_at]
    );
  } else {
    await mutateDemo((db) => {
      db.sessions = db.sessions || [];
      db.sessions.push({ token_hash, user_id, expires_at, created_at: new Date().toISOString().replace('T', ' ').slice(0, 23) });
    });
  }
}

export async function findSessionUser(token_hash: string): Promise<AuthUser | null> {
  let session: AppSession | undefined;
  if (isMySqlEnabled()) {
    const rows = await queryRows<Record<string, unknown>>('SELECT * FROM app_session WHERE token_hash = ? LIMIT 1', [token_hash]);
    session = rows[0] as unknown as AppSession | undefined;
  } else {
    const db = await loadDemoDb();
    session = db.sessions?.find((s) => s.token_hash === token_hash);
  }
  if (!session) return null;
  if (new Date(session.expires_at).getTime() < Date.now()) return null;

  let user: AppUser | undefined;
  if (isMySqlEnabled()) {
    const rows = await queryRows<Record<string, unknown>>('SELECT * FROM app_user WHERE id = ? LIMIT 1', [session.user_id]);
    user = rows[0] as unknown as AppUser | undefined;
  } else {
    const db = await loadDemoDb();
    user = db.users?.find((u) => u.id === session!.user_id);
  }
  if (!user) return null;
  return { id: user.id, phone: user.phone, nickname: user.nickname, role: user.role };
}

export async function deleteSessionRecord(token_hash: string): Promise<void> {
  if (isMySqlEnabled()) {
    await executeSql('DELETE FROM app_session WHERE token_hash = ?', [token_hash]);
  } else {
    await mutateDemo((db) => {
      db.sessions = (db.sessions || []).filter((s) => s.token_hash !== token_hash);
    });
  }
}

export async function createFeedback(input: {
  subject_id: string;
  user_id: string;
  nickname: string;
  pros: string;
  cons: string;
}): Promise<SubjectFeedback> {
  const db = await loadDatabase();
  const subject = db.subjects.find((s) => s.id === input.subject_id);
  if (!subject) throw new Error('被测对象不存在');
  const feedback: SubjectFeedback = {
    id: `fb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    subject_id: input.subject_id,
    user_id: input.user_id,
    nickname: input.nickname,
    pros: input.pros,
    cons: input.cons,
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 23),
  };
  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO subject_feedback (id,subject_id,user_id,nickname,pros,cons,created_at) VALUES (?,?,?,?,?,?,?)',
      [feedback.id, feedback.subject_id, feedback.user_id, feedback.nickname, feedback.pros, feedback.cons, feedback.created_at]
    );
  } else {
    await mutateDemo((target) => {
      if (!Array.isArray(target.feedbacks)) target.feedbacks = [];
      target.feedbacks.push(feedback);
    });
  }
  return feedback;
}

/* ============================= 审计日志 ============================= */

export async function appendAudit(input: {
  actor: string;
  action: string;
  target?: string;
  detail?: string;
}): Promise<void> {
  const log: AuditLog = {
    id: `al-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    actor: input.actor,
    action: input.action,
    target: input.target || '',
    detail: input.detail || '',
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 23),
  };
  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO audit_log (id,actor,action,target,detail,created_at) VALUES (?,?,?,?,?,?)',
      [log.id, log.actor, log.action, log.target, log.detail, log.created_at]
    );
  } else {
    await mutateDemo((db) => {
      if (!Array.isArray(db.audit_logs)) db.audit_logs = [];
      db.audit_logs.unshift(log);
      if (db.audit_logs.length > 500) db.audit_logs = db.audit_logs.slice(0, 500);
    });
  }
}

/* ============================= 对象上下架 ============================= */

export async function updateSubjectStatus(subjectId: string, status: Subject['status']): Promise<void> {
  if (isMySqlEnabled()) {
    await executeSql('UPDATE subject SET status = ? WHERE id = ?', [status, subjectId]);
  } else {
    await mutateDemo((db) => {
      const s = db.subjects.find((x) => x.id === subjectId);
      if (s) s.status = status;
    });
  }
}

/* ============================= 评论删除 ============================= */

export async function deleteFeedback(feedbackId: string): Promise<void> {
  if (isMySqlEnabled()) {
    await executeSql('DELETE FROM subject_feedback WHERE id = ?', [feedbackId]);
  } else {
    await mutateDemo((db) => {
      db.feedbacks = (db.feedbacks || []).filter((f) => f.id !== feedbackId);
    });
  }
}
