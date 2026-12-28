import fs from 'node:fs/promises';
import path from 'node:path';
import { executeSql, isMySqlEnabled, queryRows } from './db';
export { computeLeaderboard } from './analytics';
import {
  DIMENSIONS_BY_TYPE,
  type AppSession,
  type AppUser,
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

let writeChain: Promise<unknown> = Promise.resolve();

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

export async function loadDatabase(): Promise<EvalDatabase> {
  if (!isMySqlEnabled()) return loadDemoDb();

  const [subjects, datasets, dataset_items, runs, run_items, judgments, scores, review_tasks, feedbacks] =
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
    ]);

  const scoreMap = new Map<string, JudgmentScore[]>();
  for (const s of scores) {
    const key = String(s.judgment_id);
    const arr = scoreMap.get(key) || [];
    arr.push({ dimension: String(s.dimension), score: Number(s.score), weight: Number(s.weight ?? 1) });
    scoreMap.set(key, arr);
  }

  return {
    subjects: subjects.map((r) => ({ ...r, tags: parseJson<string[]>(r.tags, []) })) as unknown as Subject[],
    datasets: datasets as unknown as EvalDatabase['datasets'],
    dataset_items: dataset_items.map((r) => ({ ...r, dimensions: parseJson<string[]>(r.dimensions, []) })) as unknown as EvalDatabase['dataset_items'],
    runs: runs.map((r) => ({ ...r, config_snapshot: parseJson<Record<string, unknown>>(r.config_snapshot, {}) })) as unknown as EvalDatabase['runs'],
    run_items: run_items as unknown as RunItem[],
    judgments: judgments.map((r) => ({ ...r, total_score: Number(r.total_score), confidence: r.confidence === null ? null : Number(r.confidence), scores: scoreMap.get(String(r.id)) || [] })) as unknown as Judgment[],
    review_tasks: review_tasks as unknown as ReviewTask[],
    feedbacks: feedbacks as unknown as SubjectFeedback[],
  };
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
    created_at: new Date().toISOString().replace('T', ' ').slice(0, 23),
  };

  if (isMySqlEnabled()) {
    await executeSql(
      'INSERT INTO subject (id,type,name,vendor,version,tagline,description,logo_text,accent,tags,website) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [subject.id, subject.type, subject.name, subject.vendor, subject.version, subject.tagline, subject.description, subject.logo_text, subject.accent, JSON.stringify(subject.tags), subject.website]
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
  const weightSum = input.scores.reduce((a, s) => a + (Number(s.weight) || 0), 0);
  const total = weightSum > 0
    ? Number((input.scores.reduce((a, s) => a + s.score * (Number(s.weight) || 0), 0) / weightSum).toFixed(2))
    : Number((input.scores.reduce((a, s) => a + s.score, 0) / (input.scores.length || 1)).toFixed(2));
  const judgment: Judgment = {
    id,
    run_item_id: runItemId,
    subject_id: input.subject_id,
    dataset_item_id: input.dataset_item_id,
    source_type: input.source_type,
    judge_id: input.source_type === 'human' ? 'manual-reviewer' : 'manual-ai-judge',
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
