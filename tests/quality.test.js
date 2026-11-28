import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleSource, demoCandidate } from '../lib/demo.js';
import { exactVerification, solveCubicQuestion } from '../lib/verify.js';
import { blindSolve } from '../lib/ai.js';

test('valid vertical-shift variant preserves the insight and gives 2 < k < 6', () => {
  const candidate = demoCandidate('numbers');
  const result = solveCubicQuestion(candidate);
  assert.equal(result.answer, '3');
  assert.deepEqual([result.lo, result.hi], [2, 6]);
  assert.equal(result.endpointDistinctRoots, 2);
  assert.deepEqual(result.endpointValues, ['6', '2']);
  assert.equal(exactVerification(candidate, sampleSource).status, 'passed');
});
test('a strictly increasing cubic loses the insight and is blocked', () => {
  const candidate = demoCandidate('numbers');
  candidate.question = '방정식 $x^3+3x=k$가 서로 다른 세 실근을 갖도록 하는 정수 $k$의 개수는?';
  const result = exactVerification(candidate, sampleSource);
  assert.equal(result.status, 'blocked');
  assert.match(result.errors.join(' '), /발상이 사라/);
});
test('an incorrect closed endpoint is blocked even if the declared answer is right', () => {
  const candidate = demoCandidate('numbers');
  candidate.solution[2] = '서로 다른 세 실근 조건은 $2\\le k<6$이다.';
  const result = exactVerification(candidate, sampleSource);
  assert.equal(result.status, 'blocked');
  assert.match(result.errors.join(' '), /끝점/);
});
test('duplicate correct choices and incorrect answers cannot pass', () => {
  const candidate = demoCandidate('numbers');
  candidate.choices[1] = '3';
  assert.equal(exactVerification(candidate, sampleSource).status, 'blocked');
  candidate.choices[1] = '2'; candidate.answer = '4';
  assert.equal(exactVerification(candidate, sampleSource).status, 'blocked');
});
test('all bundled regenerations and both modes are independently solvable', () => {
  for (const mode of ['numbers', 'type']) for (let i = 0; i < 4; i++) {
    assert.equal(exactVerification(demoCandidate(mode, i), sampleSource).status, 'passed');
  }
});
test('unrecognized grammar or extra conditions require review, never a fabricated pass', () => {
  const candidate = demoCandidate('numbers');
  candidate.conditions = ['$x>0$'];
  assert.equal(exactVerification(candidate, sampleSource), null);
});
test('blind solver receives only the candidate question, conditions, choices, and format', async () => {
  const candidate = { ...demoCandidate('numbers'), answer: 'SECRET_ANSWER', solution: ['SECRET_SOLUTION'], changes: ['SECRET_CHANGES'] };
  let seen;
  await blindSolve(candidate, async (kind, schema, prompt) => { seen = prompt; return {}; });
  assert.ok(seen.includes(candidate.question));
  assert.ok(!seen.includes('SECRET'));
  assert.ok(!seen.includes('insight'));
});
