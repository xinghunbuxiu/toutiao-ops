import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DEFAULT_WORKSPACE = join(homedir(), '.toutiao-ops', 'workspace');
const TASK_TYPES = new Set(['content', 'comment', 'analytics', 'research']);
const CONTENT_TYPES = new Set(['article', 'video', 'weitoutiao']);
const REVIEW_DECISIONS = new Set(['approved', 'needs_revision', 'rejected']);

function now() {
  return new Date().toISOString();
}

function requireText(value, name) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${name} is required`);
  }
  return value.trim();
}

function parseJson(value, name, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${name} must be valid JSON`);
  }
}

export function getWorkspacePaths(workspaceDir = DEFAULT_WORKSPACE) {
  const root = resolve(workspaceDir);
  return {
    root,
    database: join(root, 'db', 'operations.sqlite'),
    drafts: join(root, 'drafts'),
    media: join(root, 'media'),
    exports: join(root, 'exports'),
    logs: join(root, 'logs'),
  };
}

export function openWorkspaceDatabase(workspaceDir = DEFAULT_WORKSPACE) {
  const paths = getWorkspacePaths(workspaceDir);
  mkdirSync(join(paths.root, 'db'), { recursive: true, mode: 0o700 });
  for (const dir of [paths.drafts, paths.media, paths.exports, paths.logs]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  }

  const db = new DatabaseSync(paths.database);
  try { chmodSync(paths.database, 0o600); } catch {}
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS operations_tasks (
      id TEXT PRIMARY KEY,
      account TEXT NOT NULL,
      task_type TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS content_drafts (
      task_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      content_type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      media_json TEXT NOT NULL,
      metadata_json TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (task_id, version),
      FOREIGN KEY (task_id) REFERENCES operations_tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS review_decisions (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      decision TEXT NOT NULL,
      reviewer TEXT NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id, version) REFERENCES content_drafts(task_id, version)
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_status_updated
      ON operations_tasks(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reviews_task_created
      ON review_decisions(task_id, created_at DESC);
  `);
  return { db, paths };
}

export function initWorkspace(options = {}) {
  const { db, paths } = openWorkspaceDatabase(options.workspaceDir);
  db.close();
  return { initialized: true, workspace: paths.root, database: paths.database };
}

export function createTask(options = {}) {
  const account = requireText(options.account || 'default', 'account');
  const taskType = requireText(options.type, 'type');
  const title = requireText(options.title, 'title');
  if (!TASK_TYPES.has(taskType)) {
    throw new Error(`type must be one of: ${[...TASK_TYPES].join(', ')}`);
  }

  const { db } = openWorkspaceDatabase(options.workspaceDir);
  try {
    const id = randomUUID();
    const timestamp = now();
    db.prepare(`
      INSERT INTO operations_tasks
        (id, account, task_type, title, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'idea', ?, ?)
    `).run(id, account, taskType, title, timestamp, timestamp);
    return { id, account, type: taskType, title, status: 'idea', createdAt: timestamp };
  } finally {
    db.close();
  }
}

export function listTasks(options = {}) {
  const { db } = openWorkspaceDatabase(options.workspaceDir);
  try {
    const rows = options.status
      ? db.prepare('SELECT * FROM operations_tasks WHERE status = ? ORDER BY updated_at DESC').all(options.status)
      : db.prepare('SELECT * FROM operations_tasks ORDER BY updated_at DESC').all();
    return rows.map(row => ({
      id: row.id,
      account: row.account,
      type: row.task_type,
      title: row.title,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  } finally {
    db.close();
  }
}

export function saveDraft(options = {}) {
  const taskId = requireText(options.taskId, 'taskId');
  const contentType = requireText(options.kind, 'kind');
  const title = requireText(options.title, 'title');
  const body = typeof options.content === 'string' ? options.content : '';
  if (!CONTENT_TYPES.has(contentType)) {
    throw new Error(`kind must be one of: ${[...CONTENT_TYPES].join(', ')}`);
  }
  if (!body.trim()) throw new Error('content is required');

  const media = parseJson(options.media, 'media', []);
  const metadata = parseJson(options.metadata, 'metadata', {});
  if (!Array.isArray(media)) throw new Error('media must be a JSON array');
  if (!metadata || Array.isArray(metadata) || typeof metadata !== 'object') {
    throw new Error('metadata must be a JSON object');
  }

  const hashInput = JSON.stringify({ contentType, title, body, media, metadata });
  const contentHash = createHash('sha256').update(hashInput).digest('hex');
  const { db, paths } = openWorkspaceDatabase(options.workspaceDir);
  try {
    const task = db.prepare('SELECT * FROM operations_tasks WHERE id = ?').get(taskId);
    if (!task) throw new Error(`task not found: ${taskId}`);
    if (['rejected', 'cancelled', 'published'].includes(task.status)) {
      throw new Error(`cannot add a draft to task in status: ${task.status}`);
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      const latest = db.prepare(
        'SELECT MAX(version) AS version FROM content_drafts WHERE task_id = ?'
      ).get(taskId);
      const version = (latest?.version || 0) + 1;
      const timestamp = now();
      db.prepare(`
        INSERT INTO content_drafts
          (task_id, version, content_type, title, body, media_json, metadata_json, content_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(taskId, version, contentType, title, body, JSON.stringify(media), JSON.stringify(metadata), contentHash, timestamp);
      db.prepare(`
        UPDATE operations_tasks SET status = 'pending_review', updated_at = ? WHERE id = ?
      `).run(timestamp, taskId);
      db.exec('COMMIT');

      const draftDir = join(paths.drafts, taskId, String(version));
      mkdirSync(draftDir, { recursive: true });
      writeFileSync(join(draftDir, 'draft.json'), JSON.stringify({
        taskId, version, kind: contentType, title, body, media, metadata, contentHash, createdAt: timestamp,
      }, null, 2), { mode: 0o600 });
      return { taskId, version, kind: contentType, title, contentHash, status: 'pending_review', draftDirectory: draftDir };
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      throw error;
    }
  } finally {
    db.close();
  }
}

export function listReviewQueue(options = {}) {
  const { db } = openWorkspaceDatabase(options.workspaceDir);
  try {
    const rows = db.prepare(`
      SELECT t.id AS task_id, t.account, t.task_type, t.title AS task_title,
             t.status, t.updated_at, d.version, d.content_type,
             d.title AS draft_title, d.content_hash, d.created_at AS draft_created_at
      FROM operations_tasks t
      JOIN content_drafts d ON d.task_id = t.id
      WHERE t.status = 'pending_review'
        AND d.version = (
          SELECT MAX(d2.version) FROM content_drafts d2 WHERE d2.task_id = t.id
        )
      ORDER BY d.created_at ASC
    `).all();
    return rows.map(row => ({
      taskId: row.task_id,
      account: row.account,
      taskType: row.task_type,
      taskTitle: row.task_title,
      status: row.status,
      version: row.version,
      contentType: row.content_type,
      draftTitle: row.draft_title,
      contentHash: row.content_hash,
      createdAt: row.draft_created_at,
    }));
  } finally {
    db.close();
  }
}

export function decideReview(options = {}) {
  const taskId = requireText(options.taskId, 'taskId');
  const reviewer = requireText(options.reviewer, 'reviewer');
  const decision = requireText(options.decision, 'decision');
  if (!REVIEW_DECISIONS.has(decision)) {
    throw new Error(`decision must be one of: ${[...REVIEW_DECISIONS].join(', ')}`);
  }
  if (decision !== 'approved') requireText(options.reason, 'reason');

  const { db } = openWorkspaceDatabase(options.workspaceDir);
  try {
    db.exec('BEGIN IMMEDIATE');
    try {
      const task = db.prepare('SELECT * FROM operations_tasks WHERE id = ?').get(taskId);
      if (!task) throw new Error(`task not found: ${taskId}`);
      if (task.status !== 'pending_review') {
        throw new Error(`task is not awaiting review (status: ${task.status})`);
      }
      const draft = db.prepare(`
        SELECT * FROM content_drafts WHERE task_id = ? ORDER BY version DESC LIMIT 1
      `).get(taskId);
      if (!draft) throw new Error('task has no draft to review');

      const timestamp = now();
      const reviewId = randomUUID();
      db.prepare(`
        INSERT INTO review_decisions
          (id, task_id, version, content_hash, decision, reviewer, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(reviewId, taskId, draft.version, draft.content_hash, decision, reviewer, options.reason || null, timestamp);
      db.prepare('UPDATE operations_tasks SET status = ?, updated_at = ? WHERE id = ?')
        .run(decision, timestamp, taskId);
      db.exec('COMMIT');

      return {
        reviewId,
        taskId,
        version: draft.version,
        contentHash: draft.content_hash,
        decision,
        reviewer,
        status: decision,
        createdAt: timestamp,
      };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  } finally {
    db.close();
  }
}


export function getLatestDraft(taskId, options = {}) {
  const id = requireText(taskId, 'taskId');
  const { db } = openWorkspaceDatabase(options.workspaceDir);
  try {
    const row = db.prepare(`
      SELECT task_id, version, content_type, title, body, media_json,
             metadata_json, content_hash, created_at
      FROM content_drafts
      WHERE task_id = ?
      ORDER BY version DESC LIMIT 1
    `).get(id);
    if (!row) return null;
    return {
      taskId: row.task_id,
      version: row.version,
      kind: row.content_type,
      title: row.title,
      content: row.body,
      media: JSON.parse(row.media_json),
      metadata: JSON.parse(row.metadata_json),
      contentHash: row.content_hash,
      createdAt: row.created_at,
    };
  } finally {
    db.close();
  }
}

export function getApprovedDraft(taskId, options = {}) {
  const { db } = openWorkspaceDatabase(options.workspaceDir);
  try {
    const task = db.prepare('SELECT * FROM operations_tasks WHERE id = ?').get(taskId);
    if (!task || task.status !== 'approved') return null;
    const draft = db.prepare(
      'SELECT * FROM content_drafts WHERE task_id = ? ORDER BY version DESC LIMIT 1'
    ).get(taskId);
    if (!draft) return null;
    const review = db.prepare(`
      SELECT * FROM review_decisions
      WHERE task_id = ? AND version = ? AND content_hash = ? AND decision = 'approved'
      ORDER BY created_at DESC LIMIT 1
    `).get(taskId, draft.version, draft.content_hash);
    if (!review) return null;
    return {
      taskId,
      account: task.account,
      version: draft.version,
      kind: draft.content_type,
      title: draft.title,
      content: draft.body,
      media: JSON.parse(draft.media_json),
      metadata: JSON.parse(draft.metadata_json),
      contentHash: draft.content_hash,
      approvedBy: review.reviewer,
      approvedAt: review.created_at,
    };
  } finally {
    db.close();
  }
}
