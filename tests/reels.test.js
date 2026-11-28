import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sampleReel, validateReel } from '../lib/scenes.js';
import { sampleSource, sampleAnalysis } from '../lib/demo.js';
import { usageCost } from '../lib/ai-runtime.js';

const fixture = () => sampleReel('question-1', 1, sampleAnalysis);
test('sample reel preserves original equations, answer, boundaries, cases, and revision', () => {
  const reel = validateReel(fixture(), sampleAnalysis, 'question-1', 1, sampleSource);
  assert.equal(reel.answer, '3');
  assert.equal(reel.scenes.at(-1).type, 'answer');
  assert.ok(reel.scenes.some(s => s.type === 'graph'));
  assert.ok(reel.scenes.some(s => s.type === 'caseSplit'));
});
test('malformed, stale, inconsistent, and executable scene data are rejected', () => {
  for (const mutate of [
    r => { r.schemaVersion = 2; },
    r => { r.sourceRevision = 2; },
    r => { r.answer = '4'; },
    r => { r.scenes[1].startFrame = 119; },
    r => { r.scenes[2].durationInFrames = 99999; },
    r => { r.scenes[1].latex = '\\notARealLatexCommand'; },
    r => { r.scenes[1].latex = '\\href{javascript:alert(1)}{x}'; },
    r => { r.scenes[1].latex = 'x+'.repeat(180) + 'x'; },
    r => { r.scenes[3].graph.xRange = [2, -2]; },
    r => { r.scenes[3].graph.coefficients = [1, 0, 3, 0]; },
    r => { r.scenes[3].graph.points[0].y = 500; },
    r => { r.scenes[4].cases = []; },
    r => { r.scenes[4].cases = ['$\\unknown$']; },
    r => { r.scenes[0].type = 'javascript'; },
  ]) { const reel = fixture(); mutate(reel); assert.throws(() => validateReel(reel, sampleAnalysis, 'question-1', 1, sampleSource)); }
});
test('geometry and case-split templates accept only validated coordinates and indices', () => {
  const reel = fixture();
  reel.scenes[3].type = 'geometry';
  reel.scenes[3].graph = { functionId: 'geometry', coefficients: [], xRange: [-1, 4], yRange: [-1, 4], horizontalLineY: null, points: [{ x: 0, y: 0, label: '점 O' }, { x: 3, y: 0, label: '점 A' }, { x: 0, y: 3, label: '점 B' }], segments: [{ from: 0, to: 1, label: '변 OA' }, { from: 1, to: 2, label: '변 AB' }] };
  assert.ok(validateReel(reel, null, 'question-1', 1));
  reel.scenes[3].graph.segments[0].to = 15;
  assert.throws(() => validateReel(reel, null, 'question-1', 1));
});
test('usage accounting charges cached input separately and never counts reasoning twice', () => {
  assert.equal(usageCost({ input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 200, output_tokens_details: { reasoning_tokens: 150 } }), (600 * .1 + 400 * .01 + 200 * .5) / 1e6);
});
