import test from 'node:test';
import assert from 'node:assert/strict';
import { assertHumanApproval } from '../src/approval-guard.js';

test('public side effects are blocked without an interactive terminal', () => {
  assert.throws(
    () => assertHumanApproval({ action: 'public publish', isInteractive: false }),
    /requires an interactive human confirmation/
  );
});

test('public side effects require an explicit yes confirmation', () => {
  assert.throws(
    () => assertHumanApproval({ action: 'comment reply', isInteractive: true, answer: 'y' }),
    /explicit human confirmation/
  );
  assert.equal(
    assertHumanApproval({ action: 'public publish', isInteractive: true, answer: 'YES' }),
    true
  );
});
