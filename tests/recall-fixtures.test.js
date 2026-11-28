import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateReel } from '../lib/scenes.js';

// Hand-checked renderer fixtures, not live-model accuracy benchmarks.
const fixtures = [
  {
    question: '함수 $f(x)=x^2-3x+1$에 대하여 $f\'(2)$의 값은?',
    analysis: { difficulty: 'easy', answer: '1', domain: 'x는 실수 전체', endpoints: '끝점 조건 없음', caseSplits: [], solution: ["$f'(x)=2x-3$이다.", "$f'(2)=1$이므로 정답은 $1$이다."] },
  },
  {
    question: '함수 $f(x)=x^3-3x$에 대하여 방정식 $f(f(x))=k$가 서로 다른 아홉 실근을 갖도록 하는 정수 $k$의 개수는?',
    analysis: { difficulty: 'hard', answer: '3', domain: 'x는 실수 전체, k는 정수', endpoints: 'k가 두 극값과 같을 때는 서로 다른 실근이 다섯 개이므로 제외한다.',
      caseSplits: ['두 극값 사이: 서로 다른 아홉 실근', '두 극값과 같을 때: 서로 다른 다섯 실근', '그 밖: 서로 다른 한 실근'],
      solution: ["$f'(x)=3(x^2-1)$이므로 극댓값은 $2$, 극솟값은 $-2$이다.",
        '$f(y)=k$가 서로 다른 세 실근을 가지려면 $-2<k<2$이다.',
        '$f(-2)=-2$, $f(2)=2$와 각 구간의 단조성에 의해 이 세 y값은 모두 두 극값 사이에 있다.',
        '각 y값에 대해 $f(x)=y$는 서로 다른 세 실근을 가지며, 서로 다른 y값의 해는 겹치지 않는다.',
        '따라서 총 아홉 실근이며 경계에서는 두 중간값이 각각 세 근과 두 근을 만들어 다섯 실근이 된다.',
        '가능한 정수는 $-1,0,1$이므로 정답은 $3$이다.'] },
  },
];
for (const fixture of fixtures) test(`${fixture.analysis.difficulty} fixture retains every step and decisive case`, () => {
  const { analysis } = fixture; let frame = 0;
  const add = (type, title, caption, refs = [], cases = [], duration = 120) => {
    const scene = { type, startFrame: frame, durationInFrames: duration, title, caption, latex: '', narration: caption, sourceStepIndices: refs, graph: null, cases };
    frame += duration; return scene;
  };
  const scenes = [add('problem', '원문의 조건', fixture.question, [], [], 90),
    ...analysis.solution.map((step, i) => add(i === 0 ? 'highlight' : 'equation', i === 0 ? '핵심 발상' : '필요한 계산', step, [i])),
    add('caseSplit', '경계와 경우', analysis.endpoints, [], [analysis.domain, ...analysis.caseSplits]),
    add('answer', '결론', analysis.solution.at(-1), [analysis.solution.length - 1])];
  const reel = { schemaVersion: 1, questionId: 'fixture', sourceRevision: 1, difficulty: analysis.difficulty, fps: 30, width: 1080, height: 1920, answer: analysis.answer, durationInFrames: frame, scenes };
  assert.ok(validateReel(reel, analysis, 'fixture', 1, { question: fixture.question, conditions: [], choices: [], answerFormat: '단답형' }));
  const broken = structuredClone(reel); broken.scenes.at(-2).cases = [];
  assert.throws(() => validateReel(broken, analysis, 'fixture', 1));
});
