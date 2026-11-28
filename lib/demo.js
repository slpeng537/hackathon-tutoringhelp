export const sampleSource = {
  question: '방정식 $x^3-3x=k$가 서로 다른 세 실근을 갖도록 하는 정수 $k$의 개수는?',
  conditions: [], choices: ['1', '2', '3', '4', '5'], answerFormat: '객관식',
  needsClearer: false, concerns: [],
};
export const sampleAnalysis = {
  difficulty: 'average', pitfalls: ['극값과 같은 경우에는 중근이 생기므로 정수 끝점을 포함하지 않는다.'],
  answer: '3',
  solution: [
    '$f(x)=x^3-3x$라 하면 $f\'(x)=3(x^2-1)$이다.',
    '$x=-1$에서 극댓값 $2$, $x=1$에서 극솟값 $-2$를 갖는다.',
    '서로 다른 세 실근을 가지려면 $-2<k<2$이어야 한다. 끝점에서는 중근이 생기므로 제외한다.',
    '가능한 정수는 $-1,0,1$이므로 정답은 ③이다.',
  ],
  insight: '삼차함수의 극댓값과 극솟값 사이에 수평선이 있어야 세 교점이 생긴다.',
  clues: ['서로 다른 세 실근', '우변의 정수 매개변수', '미분하면 인수분해되는 삼차식'],
  caseSplits: ['극솟값 < k < 극댓값: 세 실근', 'k가 극값과 같을 때: 서로 다른 두 실근', '그 밖: 한 실근'],
  calculation: '미분 1회, 극값 대입 2회, 정수 3개 세기. 간단한 정수 연산.',
  domain: 'x는 실수 전체, k는 정수', solutionCount: '열린 구간 안에서만 서로 다른 세 실근',
  endpoints: 'k = -2, 2는 중근을 가지므로 제외', answerFormat: '객관식',
};
export const publicQuestion = ({ question, conditions, choices, answerFormat }) => ({ question, conditions, choices, answerFormat });
export const sameSample = (q) => JSON.stringify(publicQuestion(q)) === JSON.stringify(publicQuestion(sampleSource));

export function demoCandidate(mode, attempt = 0) {
  const shift = [4, 6, -3, 1][attempt % 4];
  const term = shift < 0 ? `${shift}` : `+${shift}`;
  const lo = shift - 2, hi = shift + 2;
  const expression = `x^3-3x${term}`;
  return {
    question: mode === 'numbers'
      ? `방정식 $${expression}=k$가 서로 다른 세 실근을 갖도록 하는 정수 $k$의 개수는?`
      : `함수 $f(x)=${expression}$의 그래프와 직선 $y=m$이 서로 다른 세 점에서 만나도록 하는 정수 $m$의 개수는?`,
    conditions: [], choices: ['1', '2', '3', '4', '5'], answerFormat: '객관식', answer: '3',
    solution: [
      `$f(x)=${expression}$라 하면 $f\'(x)=3(x^2-1)$이다.`,
      `$f(-1)=${hi}$, $f(1)=${lo}$이므로 극댓값은 $${hi}$, 극솟값은 $${lo}$이다.`,
      `서로 다른 세 ${mode === 'numbers' ? '실근' : '교점'}을 가지는 조건은 $${lo}<${mode === 'numbers' ? 'k' : 'm'}<${hi}$이다. 끝점에서는 중근이 생겨 제외한다.`,
      `가능한 정수는 $${lo + 1},${lo + 2},${lo + 3}$이므로 정답은 ③이다.`,
    ],
    changes: [
      `상수항을 $0$에서 $${shift}$로 바꾸어 극값을 함께 이동했다.`,
      ...(mode === 'type' ? ['방정식의 실근 개수를 그래프와 수평선의 교점 개수로 제시했다.'] : []),
      '정의역, 세 실근의 조건, 끝점 제외, 계산량과 객관식 형식을 유지했다.',
    ],
  };
}
