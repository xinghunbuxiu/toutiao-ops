import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createTask,
  decideReview,
  getApprovedDraft,
  getLatestDraft,
  initWorkspace,
  listReviewQueue,
  listTasks,
  saveDraft,
} from '../src/workspace.js';

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'toutiao-ops-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('workspace initializes and task can be created', (t) => {
  const workspaceDir = workspace(t);
  assert.equal(initWorkspace({ workspaceDir }).initialized, true);
  const task = createTask({ workspaceDir, type: 'content', title: '测试选题', account: 'demo' });
  assert.equal(task.status, 'idea');
  assert.equal(listTasks({ workspaceDir }).length, 1);
});

test('draft enters review queue and approval is bound to exact version hash', (t) => {
  const workspaceDir = workspace(t);
  const task = createTask({ workspaceDir, type: 'content', title: '选题', account: 'demo' });
  const draft = saveDraft({
    workspaceDir,
    taskId: task.id,
    kind: 'article',
    title: '测试文章',
    content: '第一版正文',
  });
  assert.equal(draft.status, 'pending_review');
  assert.equal(getLatestDraft(task.id, { workspaceDir }).content, '第一版正文');
  assert.equal(existsSync(join(draft.draftDirectory, 'draft.json')), true);
  assert.equal(listReviewQueue({ workspaceDir })[0].contentHash, draft.contentHash);

  const decision = decideReview({
    workspaceDir,
    taskId: task.id,
    decision: 'approved',
    reviewer: 'human',
  });
  assert.equal(decision.version, 1);
  assert.equal(getApprovedDraft(task.id, { workspaceDir }).contentHash, draft.contentHash);

  const revised = saveDraft({
    workspaceDir,
    taskId: task.id,
    kind: 'article',
    title: '测试文章',
    content: '修改后的正文',
  });
  assert.equal(revised.version, 2);
  assert.equal(revised.status, 'pending_review');
  assert.equal(getApprovedDraft(task.id, { workspaceDir }), null);
});

test('review cannot approve a task that is not pending review', (t) => {
  const workspaceDir = workspace(t);
  const task = createTask({ workspaceDir, type: 'content', title: '没有草稿的任务' });
  assert.throws(() => decideReview({
    workspaceDir,
    taskId: task.id,
    decision: 'approved',
    reviewer: 'human',
  }), /not awaiting review/);
});

test('review requires a reason for rejection or revision', (t) => {
  const workspaceDir = workspace(t);
  const task = createTask({ workspaceDir, type: 'content', title: '待审任务' });
  saveDraft({ workspaceDir, taskId: task.id, kind: 'weitoutiao', title: '微头条', content: '正文' });
  assert.throws(() => decideReview({
    workspaceDir,
    taskId: task.id,
    decision: 'rejected',
    reviewer: 'human',
  }), /reason is required/);
});
