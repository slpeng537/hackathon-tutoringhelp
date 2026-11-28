import { z } from 'zod';
import katex from 'katex';
import { solveCubicQuestion } from './verify.js';
import { mathSvg } from './pdf.js';

const point = z.object({ x: z.number().min(-10000).max(10000), y: z.number().min(-10000).max(10000), label: z.string().max(50) }).strict();
export const plotSchema = z.object({
  functionId: z.enum(['polynomial', 'geometry']),
  coefficients: z.array(z.number().min(-10000).max(10000)).max(6),
  xRange: z.array(z.number().min(-10000).max(10000)).length(2),
  yRange: z.array(z.number().min(-10000).max(10000)).length(2),
  horizontalLineY: z.number().min(-10000).max(10000).nullable(),
  points: z.array(point).max(20),
  segments: z.array(z.object({ from: z.number().int().min(0).max(19), to: z.number().int().min(0).max(19), label: z.string().max(50) }).strict()).max(20),
}).strict();
export const reelSchema = z.object({
  schemaVersion: z.literal(1), questionId: z.string(), sourceRevision: z.number().int().min(1),
  difficulty: z.enum(['easy', 'average', 'hard']), fps: z.literal(30), width: z.literal(1080), height: z.literal(1920),
  durationInFrames: z.number().int().min(300).max(1800), answer: z.string().max(500),
  scenes: z.array(z.object({
    type: z.enum(['problem', 'equation', 'graph', 'geometry', 'caseSplit', 'highlight', 'answer']),
    startFrame: z.number().int().min(0), durationInFrames: z.number().int().min(30).max(600),
    title: z.string().min(1).max(60), caption: z.string().max(180), latex: z.string().max(500),
    narration: z.string().max(220), sourceStepIndices: z.array(z.number().int().min(0).max(30)).max(10),
    graph: plotSchema.nullable(), cases: z.array(z.string().max(150)).max(4),
  }).strict()).min(3).max(20),
}).strict();

export function validateLatex(tex) {
  if (!tex) return;
  if (/\\(?:href|url|html|includegraphics|require|def|gdef|newcommand)/.test(tex)) throw new Error('지원하지 않는 수식 명령입니다.');
  katex.renderToString(tex, { throwOnError: true, trust: false, maxExpand: 200, strict: 'error' });
}
function textLines(text, size) {
  let units = 0;
  const plain = text.replace(/\$([^$]+)\$/g, (_, tex) => {
    const box = mathSvg(tex, size);
    if (box.width > 880 || box.height > 260) throw new Error('본문 수식이 화면보다 큽니다. 짧은 수식 장면으로 나누어 주세요.');
    units += box.width / size + 2;
    return '';
  });
  for (const char of plain) units += /[\u0000-\u007f]/.test(char) ? .62 : 1;
  return Math.max(1, Math.ceil(units * size / 880));
}
export function validateReel(input, analysis, questionId, sourceRevision, source = null) {
  const reel = reelSchema.parse(input);
  if (reel.questionId !== questionId || reel.sourceRevision !== sourceRevision) throw new Error('원문 버전과 영상 정보가 다릅니다.');
  if (analysis && reel.answer.trim() !== analysis.answer.trim()) throw new Error('원문 정답과 영상 정답이 다릅니다.');
  if (analysis?.difficulty && reel.difficulty !== analysis.difficulty) throw new Error('원문 분석과 영상의 난도 정보가 다릅니다.');
  let frame = 0;
  for (const scene of reel.scenes) {
    if (scene.startFrame !== frame) throw new Error('장면 시간에 빈 구간이나 겹침이 있습니다.');
    frame += scene.durationInFrames;
    validateLatex(scene.latex);
    const formula = scene.latex ? mathSvg(scene.latex, scene.latex.length > 65 ? 47 : 66) : null;
    if (formula && (formula.width > 880 || formula.height > 350)) throw new Error('수식이 영상 화면보다 큽니다. 수식을 나누어 다시 만들어 주세요.');
    const estimatedHeight = textLines(scene.title, 66) * 93 + 55 + (formula ? Math.max(formula.height, 106) + 100 : 0)
      + (scene.graph ? 650 : 0) + scene.cases.reduce((n, c) => n + textLines(c, 45) * 84 + 46, 0)
      + textLines(scene.caption, scene.graph ? 43 : 49) * 92 + 40;
    if (estimatedHeight > 1600) throw new Error('한 장면의 글과 수식이 너무 많습니다. 장면을 나누어 다시 만들어 주세요.');
    for (const text of [scene.caption, ...scene.cases]) for (const match of text.matchAll(/\$([^$]+)\$/g)) validateLatex(match[1]);
    if (analysis && scene.sourceStepIndices.some(i => i >= analysis.solution.length)) throw new Error('원문 풀이에 없는 단계를 참조했습니다.');
    if (['graph', 'geometry'].includes(scene.type) && !scene.graph) throw new Error('그래프 데이터가 없습니다.');
    if (scene.graph) {
      const g = scene.graph;
      if (source) {
        const cubic = solveCubicQuestion(source);
        if (!cubic?.hasExtrema || g.functionId !== 'polynomial' || JSON.stringify(g.coefficients) !== JSON.stringify([1, 0, cubic.c, cubic.b])) throw new Error('그래프가 원문 함수와 일치하는지 확인할 수 없습니다. 수식 장면으로 다시 만들어 주세요.');
      }
      if (g.xRange[1] <= g.xRange[0] || g.yRange[1] <= g.yRange[0]) throw new Error('그래프 범위가 올바르지 않습니다.');
      if (scene.type === 'graph' && (g.functionId !== 'polynomial' || g.coefficients.length < 2)) throw new Error('지원하지 않는 함수입니다.');
      for (const p of g.points) if (p.x < g.xRange[0] || p.x > g.xRange[1] || p.y < g.yRange[0] || p.y > g.yRange[1]) throw new Error('그래프 점이 표시 범위 밖에 있습니다.');
      if (g.horizontalLineY !== null && (g.horizontalLineY < g.yRange[0] || g.horizontalLineY > g.yRange[1])) throw new Error('수평선이 표시 범위 밖에 있습니다.');
      if (g.segments.some(s => s.from >= g.points.length || s.to >= g.points.length)) throw new Error('보조선의 점 번호가 올바르지 않습니다.');
      for (const p of g.points) if (g.functionId === 'polynomial') {
        const y = g.coefficients.reduce((v, c) => v * p.x + c, 0);
        if (Math.abs(y - p.y) > 0.00001) throw new Error('표시한 점이 함수 위에 있지 않습니다.');
      }
    }
  }
  if (frame !== reel.durationInFrames || reel.scenes[0].type !== 'problem' || reel.scenes.at(-1).type !== 'answer') throw new Error('영상의 시작·끝 또는 전체 시간이 올바르지 않습니다.');
  if (!reel.scenes.some(s => s.type === 'highlight')) throw new Error('핵심 발상 장면이 필요합니다.');
  if (analysis) {
    // A live scene's mathematics must be copied verbatim from stored solution
    // steps. New graph claims are deliberately disallowed for arbitrary sources.
    const solutionMath = [...analysis.solution, source?.question || '', ...(source?.conditions || [])].flatMap(s => [...s.matchAll(/\$([^$]+)\$/g)].map(m => m[1].replace(/\s/g, '')));
    for (const s of reel.scenes) if (s.latex && !solutionMath.includes(s.latex.replace(/\s/g, ''))) throw new Error('영상 수식이 저장된 원문 풀이와 다릅니다.');
    const covered = new Set(reel.scenes.flatMap(s => s.sourceStepIndices));
    if (analysis.solution.some((_, i) => !covered.has(i))) throw new Error('원문 풀이의 필수 단계가 빠졌습니다.');
    const recall = [analysis.domain, analysis.endpoints, ...analysis.caseSplits];
    const allowed = [...analysis.solution, ...recall];
    for (const s of reel.scenes) {
      if (s.type !== 'problem' && !allowed.includes(s.caption)) throw new Error('영상 설명이 저장된 풀이와 다릅니다.');
      if (s.cases.some(c => !recall.includes(c))) throw new Error('영상의 경우 나누기가 원문 분석과 다릅니다.');
    }
    const shown = reel.scenes.flatMap(s => [s.caption, ...s.cases]);
    if (recall.some(note => note && !shown.includes(note))) throw new Error('정의역·끝점·경우 나누기의 필수 조건이 빠졌습니다.');
  }
  return reel;
}

export function sampleReel(id, revision, analysis) {
  const scene = (type, startFrame, durationInFrames, title, caption, latex, narration, sourceStepIndices, graph = null) => ({ type, startFrame, durationInFrames, title, caption, latex, narration, sourceStepIndices, graph, cases: [] });
  const reel = {
    schemaVersion: 1, questionId: id, sourceRevision: revision, difficulty: 'average', fps: 30, width: 1080, height: 1920,
    durationInFrames: 930, answer: '3', scenes: [
      scene('problem', 0, 120, '서로 다른 세 실근', '정수 k의 개수를 구한다.', 'x^3-3x=k', '원문은 서로 다른 세 실근을 갖게 하는 정수 케이의 개수를 묻는다.', [0]),
      scene('highlight', 120, 150, '핵심 · 두 극값 사이', '수평선이 삼차함수와 세 번 만나야 한다.', 'f(x)=x^3-3x', '극댓값과 극솟값 사이에 수평선이 있어야 한다.', [0, 1]),
      scene('equation', 270, 150, '극값을 먼저 확인', '극댓값 2 · 극솟값 −2', "f'(x)=3(x^2-1)", '미분하면 극점은 마이너스 일과 일이다. 극댓값은 이, 극솟값은 마이너스 이다.', [0, 1]),
      scene('graph', 420, 210, '세 교점과 경계', 'k가 극값과 같으면 중근이 생긴다.', '-2<k<2', '마이너스 이와 이 사이는 세 교점이다. 끝점에서는 서로 다른 두 실근이므로 제외한다.', [2], { functionId: 'polynomial', coefficients: [1, 0, -3, 0], xRange: [-2.3, 2.3], yRange: [-6, 6], horizontalLineY: 0, points: [{ x: -1, y: 2, label: '극대 2' }, { x: 1, y: -2, label: '극소 −2' }], segments: [] }),
      scene('caseSplit', 630, 150, '끝점과 경우를 대조', '', '', '극값과 같을 때는 두 실근, 그 밖에서는 한 실근이다. 끝점은 제외한다.', [2]),
      scene('answer', 780, 150, '정답 · ③', '가능한 정수는 −1, 0, 1. 모두 3개.', '-1,0,1', '가능한 정수는 마이너스 일, 영, 일. 정답은 삼 번이다.', [3]),
    ],
  };
  if (analysis) {
    for (const scene of reel.scenes) if (scene.type !== 'problem') scene.caption = analysis.solution[scene.sourceStepIndices.at(-1)];
    reel.scenes[1].cases = [analysis.domain];
    reel.scenes[4].caption = analysis.endpoints; reel.scenes[4].cases = analysis.caseSplits;
  }
  return reel;
}
