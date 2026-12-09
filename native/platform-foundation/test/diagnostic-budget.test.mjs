import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnosticBudget } from './diagnostic-budget.mjs';

test('slow diagnostic child cannot become success after blocking timer delivery', () => {
  const budget = diagnosticBudget(300, 5000);
  const slow = budget.run(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 5000)']);
  assert.equal(slow.error?.code, 'ETIMEDOUT');
  assert.notEqual(slow.status, 0);
  assert.throws(() => budget.check(), /deadline exceeded/);
  assert.throws(() => budget.run(process.execPath, ['-e', 'process.exit(0)']), /deadline exceeded/);
});

test('per-command timeout fails without consuming a longer diagnostic allowance', () => {
  const budget = diagnosticBudget(10_000, 100);
  const slow = budget.run(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 5000)']);
  assert.equal(slow.error?.code, 'ETIMEDOUT');
  assert.notEqual(slow.status, 0);
  budget.check();
});
