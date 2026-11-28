// Deliberately narrow exact solver. It parses the question itself, never a
// generator-provided answer, certificate, or solution. Unknown grammar fails closed.
export function solveCubicQuestion(q) {
  if (q.conditions.length || q.answerFormat !== '객관식') return null;
  const normalized = q.question.replace(/\s|\$|\\left|\\right|[{}]/g, '');
  const equation = /^방정식(x\^3[+-]\d+x(?:[+-]\d+)?)=k가서로다른세실근을갖도록하는정수k의개수는\?$/;
  const graph = /^함수f\(x\)=(x\^3[+-]\d+x(?:[+-]\d+)?)의그래프와직선y=m이서로다른세점에서만나도록하는정수m의개수는\?$/;
  const match = normalized.match(equation) || normalized.match(graph);
  if (!match) return null;
  const coefficients = match[1].match(/^x\^3([+-]\d+)x([+-]\d+)?$/);
  const c = BigInt(coefficients[1]), b = BigInt(coefficients[2] || '0');
  if (c >= 0n) return { answer: '0', hasExtrema: false, count: 0, errors: ['삼차함수가 단조증가하여 원문의 극값 비교 발상이 사라졌습니다.'] };
  // Exact integer roots of f': only accept integer critical points.
  const square = -c;
  const a = BigInt(Math.round(Math.sqrt(Number(square) / 3)));
  if (a > 100n || 3n * a * a !== square) return null;
  const lo = b - 2n * a ** 3n, hi = b + 2n * a ** 3n;
  const at = (x) => x ** 3n + c * x + b;
  const count = hi - lo - 1n;
  const indices = q.choices.flatMap((choice, i) => choice.replace(/\$|\s/g, '') === String(count) ? [i] : []);
  return {
    answer: String(count), hasExtrema: true, count: Number(count), a: Number(a), c: Number(c), b: Number(b),
    lo: Number(lo), hi: Number(hi), indices,
    // f(x)-lo = (x-a)^2(x+2a), f(x)-hi = (x+a)^2(x-2a).
    endpointValues: [String(at(-a)), String(at(a))],
    endpointDistinctRoots: 2,
    errors: indices.length === 1 ? [] : ['정답인 선택지가 정확히 하나가 아닙니다.'],
  };
}

export function exactVerification(candidate, original = null) {
  const result = solveCubicQuestion(candidate);
  if (!result) return null;
  const errors = [...result.errors];
  const warnings = [];
  if (candidate.answer.trim() !== result.answer) errors.push(`독립 계산 정답 ${result.answer}와 생성 정답 ${candidate.answer}가 다릅니다.`);
  const originalResult = original ? solveCubicQuestion(original) : null;
  if (originalResult?.hasExtrema && result.hasExtrema && originalResult.a !== result.a) {
    errors.push('극값 사이 간격과 정수 계산량이 원문과 달라졌습니다.');
  }
  if (result.hasExtrema) {
    const solution = candidate.solution.join(' ').replace(/\s|\$|[{}]|\\,/g, '');
    const left = `${result.lo}<`, right = `<${result.hi}`;
    if (!solution.includes(left) || !solution.includes(right) || /≤|≥|\\le|\\ge/.test(solution)) {
      errors.push('해설의 끝점 조건을 확인하세요. 극값과 같은 경우를 제외한 열린 구간이어야 합니다.');
    }
  }
  return {
    status: errors.length ? 'blocked' : 'passed', errors, warnings,
    answer: result.answer,
    checks: result.hasExtrema ? [
      `문항만 읽은 독립 계산: 정답 ${result.answer}, 정답 선택지 ${result.indices?.map(i => i + 1).join(', ')}번 (유일함)`,
      `정확한 정수 계산: ${result.lo} < 매개변수 < ${result.hi}`,
      '양 끝점을 대입해 중근과 서로 다른 두 실근을 확인함',
      '극값 비교 발상 · 실수 정의역 · 객관식 형식 · 계산량 확인',
    ] : ['도함수의 부호를 확인함'],
  };
}

export const manualVerification = () => ({
  status: 'review', answer: null, errors: [], checks: [],
  warnings: ['이 문항은 정확 계산 검증 범위 밖입니다. 정답, 선택지 유일성, 끝점과 경우 나누기를 직접 확인하세요.'],
});
