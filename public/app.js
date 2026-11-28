const main = document.querySelector('#main');
const footer = document.querySelector('#footer');
const photos = document.querySelector('#photos');
const replacement = document.querySelector('#replacement');
const dialog = document.querySelector('#photo-dialog');
let session = null, step = 0, live = false, uploading = false, replaceId = null;
let screen = 'home', students = [], trash = [], folder = null, levelTestAvailable = false;
let authRequired = false, authConfigured = false, demoMode = false, maxQuestions = 100, pollTimer = null, reelHandle = null;
let uploadMaxBytes = null;
const drafts = new Map();
const dirtyRequests = new Map();
const busy = new Set();
let nickname = localStorage.getItem('tutor-nickname') || '';
let lesson = `${new Date().getMonth() + 1}월 ${new Date().getDate()}일 오답`;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icons = { photo: '<svg class="photo-icon" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="4" y="5" width="24" height="23" rx="5" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="13" r="2.5" stroke="currentColor" stroke-width="1.5"/><path d="m6 24 7-7 5 5 4-4 5 6" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>' };

function math(text) {
  return String(text).split(/(\$\$[\s\S]*?\$\$|\$[^$]+\$)/g).map(token => {
    if (!token.startsWith('$')) return esc(token).replace(/\n/g, '<br>');
    try { return window.katex.renderToString(token.replace(/^\$\$?|\$\$?$/g, ''), { throwOnError: true, displayMode: token.startsWith('$$'), trust: false, strict: 'error', maxExpand: 200 }); }
    catch { return `<span class="katex-error" title="수식 표기를 확인하세요">${esc(token)}</span>`; }
  }).join('');
}
function notice(message) {
  const box = document.querySelector('#notice'); box.textContent = message; box.classList.add('show');
  clearTimeout(notice.timer); notice.timer = setTimeout(() => box.classList.remove('show'), 6500);
}
async function api(path, data) {
  const response = await fetch(path, data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '요청을 처리하지 못했습니다.');
  return result;
}
const base = () => `/api/sessions/${session.id}`;
function remember() { localStorage.setItem('tutor-session', session.id); localStorage.setItem('tutor-nickname', session.nickname); }
async function showHome() {
  [students, trash] = await Promise.all([api('/api/students'), api('/api/trash')]); screen = 'home'; session = null; folder = null; render(); window.scrollTo({ top: 0 });
}
async function showFolder(id = folder?.student.id) {
  folder = await api(`/api/students/${id}`); screen = 'folder'; session = null; render(); window.scrollTo({ top: 0 });
}
function homeView() {
  return `<div class="eyebrow">선생님의 수학 작업실</div><h1>학생별 오답을<br>한곳에.</h1><p class="hero-copy">학생 폴더에서 지난 학습지를 찾고,<br>새로운 오답 연습을 시작하세요.</p>
    <section class="card"><div class="card-title"><h2>학생 폴더</h2><span class="badge gray">${students.length}명</span></div>
    ${students.length ? `<div class="folder-list">${students.map(s => `<button class="folder-card" data-open-student="${s.id}"><span class="folder-icon" aria-hidden="true">▰</span><span><strong>${esc(s.name)}</strong><small>숙제 ${s.sessionCount}회 · 생성한 문제 ${s.generatedCount}개</small></span><span class="folder-open">열기</span></button>`).join('')}</div>` : '<p class="folder-empty">첫 학생 폴더를 만들어 주세요.<br>학생 이름으로 오답을 모아 둘 수 있어요.</p>'}
    <form id="student-form"><label class="field"><span>새 학생 폴더</span><input type="text" name="name" placeholder="학생 이름" required maxlength="30" autocomplete="off"></label><button class="button soft full" type="submit">학생 폴더 만들기</button></form></section>
    <section class="card"><div class="card-title"><h2>레벨 테스트</h2><span class="badge gray">공통 시험지</span></div><p class="small muted">첫 수업 전에 사용할 고정 시험지입니다.</p>
    ${levelTestAvailable ? '<a class="button full level-download" href="/api/level-test" download>레벨 테스트 PDF 다운로드</a>' : '<p class="hint">시험지 PDF가 아직 등록되지 않았습니다. 등록되면 여기에서 내려받을 수 있어요.</p>'}</section>
    ${trash.length ? `<details class="card"><summary>휴지통 · ${trash.length}개</summary>${trash.map(s => `<div class="back-row"><span>${esc(s.name)}</span><button class="button text" data-restore="${s.id}">복원</button></div>`).join('')}</details>` : ''}`;
}
function folderView() {
  return `<button class="button text" data-home>학생 폴더로</button><div class="eyebrow">학생 폴더</div><h1>${esc(folder.student.name)}</h1>
    <details class="rename-folder"><summary>폴더 이름 수정 · 관리</summary><form id="rename-form"><label class="field"><span>학생 이름</span><input type="text" name="name" required maxlength="30" value="${esc(folder.student.name)}"></label><button class="button soft full" type="submit">이름 저장</button></form><button class="button text" data-trash>폴더를 휴지통으로 이동</button></details>
    <button class="button primary full new-upload" data-new>새 학생 답안 올리기</button>
    <div class="section-heading"><h2>저장된 오답 학습지</h2><span class="badge gray">${folder.sessions.length}회</span></div>
    ${folder.sessions.length ? folder.sessions.map(s => `<article class="card history-card"><h3>${esc(s.lesson)}</h3><p class="small muted">${new Date(s.updatedAt).toLocaleDateString('ko-KR')} · 원문 ${s.questionCount}개 · 생성 ${s.generatedCount}개 · 승인 ${s.approvedCount}개</p><div class="actions"><button class="button soft" data-open-session="${s.id}">${s.generatedCount ? '오답 목록 보기' : '이어서 작업'}</button>${s.approvedCount ? `<a class="button" href="/api/sessions/${s.id}/pdf" target="_blank" rel="noopener">학습지 PDF</a>` : ''}</div></article>`).join('') : '<div class="card folder-empty">아직 저장된 오답이 없어요.<br>새 답안을 올려 첫 학습지를 만들어 보세요.</div>'}`;
}
function stepper() {
  return `<ol class="stepper" aria-label="작업 단계">${['사진 등록', '원문 확인', '문제 검토'].map((label, i) => `<li class="${step === i ? 'active' : ''}"><button data-step="${i}" ${!session?.records.length && i > 0 ? 'disabled' : ''} ${step === i ? 'aria-current="step"' : ''}><span class="step-num">${i + 1}</span>${label}</button></li>`).join('')}</ol>`;
}
function formFields(q, kind) {
  return `<label class="field"><span>문제 본문 <em>수식은 $...$로 입력</em></span><textarea name="question" rows="4" required maxlength="3000" data-dirty="${kind}">${esc(q.question)}</textarea></label>
    <label class="field"><span>조건 <em>조건마다 줄을 바꿔 주세요</em></span><textarea name="conditions" rows="2" maxlength="6000" data-dirty="${kind}">${esc(q.conditions.join('\n'))}</textarea></label>
    <label class="field"><span>답 형식</span><select name="answerFormat" data-dirty="${kind}"><option ${q.answerFormat === '객관식' ? 'selected' : ''}>객관식</option><option ${q.answerFormat === '단답형' ? 'selected' : ''}>단답형</option></select></label>
    <label class="field"><span>선택지 <em>기호 없이 한 줄에 하나씩</em></span><textarea name="choices" rows="3" maxlength="2500" data-dirty="${kind}">${esc(q.choices.join('\n'))}</textarea></label>`;
}
function questionView(q) {
  return `<div class="question">${math(q.question)}</div>${q.conditions.length ? `<div class="conditions">${q.conditions.map(x => `<p>${math(x)}</p>`).join('')}</div>` : ''}
    ${q.choices.length ? `<div class="choices">${q.choices.map((c, i) => `<div>${['①', '②', '③', '④', '⑤'][i]}&nbsp; ${math(c)}</div>`).join('')}</div>` : ''}`;
}
function sourceCard(r, index) {
  const p = busy.has(r.id) || r.processing;
  return `<article class="card record-card ${p ? 'pending' : ''}" data-record="${r.id}">
    <div class="record-top"><span class="record-title">문항 ${String(index + 1).padStart(2, '0')}</span><span class="badge ${r.confirmed ? 'green' : 'gray'}">${r.confirmed ? '원문 확인 완료' : '원문 확인 필요'}</span></div>
    <button class="photo" data-action="zoom" aria-label="문항 ${index + 1} 사진 확대"><img src="${r.photoUrl}" alt="숙제 문항 ${index + 1} 사진"><span class="photo-label">⤢ 사진 확대</span></button>
    <div class="back-row"><span class="small muted">${esc(r.name)}</span><button class="button text" data-action="replace">사진 교체</button></div>
    ${r.error ? `<p class="error-text">${esc(r.error)}</p><button class="button full" data-action="retry">다시 인식하기</button>` : ''}
    ${r.source?.needsClearer ? `<div class="error-text"><strong>더 선명한 사진이 필요해요</strong><p>${r.source.concerns.map(esc).join('<br>')}</p><p>가려진 그래프와 조건이 모두 보이도록 다시 촬영해 주세요.</p></div>` : ''}
    ${r.source ? `<form data-source-form="${r.id}">${formFields(drafts.get(`${r.id}:source`) || r.source, 'source')}<div class="preview"><div class="preview-label">인식 내용 미리보기</div>${questionView(drafts.get(`${r.id}:source`) || r.source)}</div><button class="button ${r.confirmed ? 'soft' : 'primary'} full" type="submit" ${r.source.needsClearer ? 'disabled' : ''}>${r.confirmed ? '수정한 원문 다시 확인' : '원문을 확인했어요'}</button></form>` : ''}
    ${p ? '<p class="progress-message">원문을 저장하고 있어요…</p>' : ''}
  </article>`;
}
function analysisView(analysis) {
  return `<details><summary>원문 풀이와 핵심 발상</summary><div class="solution"><h4>원문 정답 · ${math(analysis.answer)}</h4>${analysis.solution.map(s => `<p>${math(s)}</p>`).join('')}
    <h4>학생이 발견할 발상</h4><p>${math(analysis.insight)}</p><h4>발상으로 이어지는 단서</h4><ul>${analysis.clues.map(x => `<li>${math(x)}</li>`).join('')}</ul>
    <h4>경우 나누기</h4>${analysis.caseSplits.map(x => `<p>${math(x)}</p>`).join('')}
    <h4>정의역 · 해 개수 · 끝점</h4><p>${math(analysis.domain)}</p><p>${math(analysis.solutionCount)}</p><p>${math(analysis.endpoints)}</p>
    <h4>손계산량 · 답 형식</h4><p>${math(analysis.calculation)}</p><p>${esc(analysis.answerFormat)}</p><h4>주의할 함정</h4>${(analysis.pitfalls || []).map(p => `<p>${math(p)}</p>`).join('')}</div></details>`;
}
function verificationView(v) {
  const label = v.status === 'passed' ? '검산을 통과했어요' : v.status === 'blocked' ? '오류가 있어 승인을 막았어요' : '선생님의 추가 확인이 필요해요';
  return `<div class="verification ${v.status}"><strong>${label}</strong>${v.errors.map(x => `<p>${math(x)}</p>`).join('')}${v.warnings.map(x => `<p>${math(x)}</p>`).join('')}
    ${v.checks.length ? `<details><summary>검증 내용 보기</summary><ul>${v.checks.map(x => `<li>${math(x)}</li>`).join('')}</ul></details>` : ''}</div>`;
}
function reviewCard(r, index) {
  const p = busy.has(r.id) || r.processing;
  if (!r.confirmed) return `<article class="card"><div class="record-top"><strong>문항 ${String(index + 1).padStart(2, '0')}</strong><span class="badge gray">원문 미확인</span></div><p class="small muted">사진과 인식된 수식을 먼저 확인해 주세요.</p><button class="button soft full" data-step="1">원문 확인하기</button></article>`;
  return `<article class="card record-card ${r.excluded ? 'excluded' : ''} ${p ? 'pending' : ''}" data-record="${r.id}">
    <div class="record-top"><span class="record-title">연습 ${String(index + 1).padStart(2, '0')}</span><span class="badge ${r.approved ? 'green' : r.excluded ? 'gray' : ''}">${r.excluded ? '제외됨' : r.approved ? '승인 완료' : '검토 중'}</span></div>
    <details><summary>확인한 원문 보기</summary><div class="solution">${questionView(r.source)}</div></details>
    ${r.analysis ? analysisView(r.analysis) : '<p class="hint">확인한 원문을 한 번 분석해 영상과 연습 문제에 재사용합니다.</p>'}
    ${stageView(r)}
    ${r.reel ? `<button class="button soft full" data-reels>원문 풀이 릴스 보기</button>` : r.analysis ? '<button class="button full" data-action="reel">원문 풀이 릴스 만들기</button>' : ''}
    <label class="mode-label" for="mode-${r.id}">연습 문제 만들기 방식</label><select id="mode-${r.id}" class="mode-select" data-mode><option value="numbers" ${r.mode === 'numbers' ? 'selected' : ''}>수치 변형</option><option value="type" ${r.mode === 'type' ? 'selected' : ''}>같은 유형 새 문제</option></select>
    ${r.candidate && r.verification ? `<div class="preview">${questionView(r.candidate)}</div>${verificationView(r.verification)}
      <details><summary>정답 · 해설 · 원문과의 차이</summary><div class="solution"><h4>정답 · ${math(r.candidate.answer)}</h4>${r.candidate.solution.map(s => `<p>${math(s)}</p>`).join('')}<h4>원문과 달라진 점</h4><ul>${r.candidate.changes.map(c => `<li>${math(c)}</li>`).join('')}</ul></div></details>
      <details><summary>연습 문제 수정</summary><form data-edit-form="${r.id}">${formFields(drafts.get(`${r.id}:candidate`) || r.candidate, 'candidate')}<p class="small muted">수정하면 승인이 해제됩니다. 저장 후 다시 검산합니다.</p><button class="button soft full" type="submit">수정 저장하고 다시 검산</button></form></details>
      <label class="approval-check"><input type="checkbox" data-review-check ${r.approved ? 'checked' : ''}><span>${r.verification.status === 'review' ? '미확인 검증 항목과 정답을 직접 확인했고, ' : ''}발상과 난이도, 수능 문체를 검토했어요.</span></label>
      <button class="button ${r.approved ? 'soft' : 'primary'} full" data-action="approve" ${r.approved || r.dirty || r.verification.status === 'blocked' || r.excluded ? 'disabled' : ''}>${r.approved ? '✓ 학습지에 담았어요' : '이 문제 승인하기'}</button>
      <div class="actions"><button class="button" data-action="generate">다시 만들기</button><button class="button" data-action="exclude">${r.excluded ? '제외 취소' : '학습지에서 제외'}</button></div>`
      : `<p class="hint purple">원문 분석을 바탕으로 한 문제를 만들고, 별도 풀이로 정답을 비교합니다.</p><button class="button primary full" data-action="${r.analysis ? 'generate' : 'analyze'}">${r.analysis ? '연습 문제 만들기' : '원문 풀이 분석하기'}</button>`}
    ${p ? '<p class="progress-message">문항을 만들고 독립 풀이로 검산하고 있어요…</p>' : ''}
  </article>`;
}
function stageView(r) {
  const names = { analysis: '원문 분석', reel: '풀이 릴스', variant: '연습 문제', verification: '독립 검증' };
  const labels = { complete: '완료', running: '준비 중', failed: '다시 시도 필요' };
  return `<div class="stage-list" aria-live="polite">${r.queued ? '<p>차례를 기다리고 있어요.</p>' : ''}${Object.entries(r.stages || {}).map(([name, state]) => `<p>${names[name] || '처리'} · ${labels[state.status] || '대기'}${state.error ? `<br><span class="stage-error">${esc(state.error)}</span>` : ''}</p>`).join('')}</div>`;
}
async function openReels() {
  if (!session?.records.some(r => r.reel)) return notice('준비된 원문 풀이 영상이 아직 없어요.');
  if (!window.mountReels) await new Promise((resolve, reject) => {
    const script = document.createElement('script'); script.src = '/build/reels.js'; script.onload = resolve; script.onerror = () => reject(new Error('영상 재생기를 불러오지 못했습니다.')); document.head.appendChild(script);
  });
  const close = () => { reelHandle?.unmount(); reelHandle = null; };
  const approve = async id => {
    try { session = await api(`${base()}/records/${id}/reel-approve`, { reviewAcknowledged: true }); reelHandle?.update(session.records.filter(r => r.confirmed)); }
    catch (error) { notice(error.message); }
  };
  reelHandle = window.mountReels(document.querySelector('#reel-root'), session.records.filter(r => r.confirmed), close, approve);
}
function watchProcessing() {
  if (pollTimer || !session) return;
  const id = session.id;
  const tick = async () => {
    pollTimer = null;
    if (session?.id !== id) return;
    try {
      session = await api(`/api/sessions/${id}`);
      const field = document.activeElement;
      if (!field?.dataset?.dirty) render(); else updateFooter();
      reelHandle?.update(session.records.filter(r => r.confirmed));
      if (session.records.some(r => r.processing)) pollTimer = setTimeout(tick, 1000);
    } catch (error) { notice(error.message); }
  };
  pollTimer = setTimeout(tick, 300);
}
function updateFooter() {
  if (screen !== 'work' || !session?.records.length) { footer.hidden = true; return; }
  footer.hidden = false;
  const records = session.records;
  const confirmed = records.filter(r => r.confirmed).length;
  const approved = records.filter(r => r.approved && !r.excluded && !r.dirty && !drafts.has(`${r.id}:source`) && !drafts.has(`${r.id}:candidate`)).length;
  if (step === 0) footer.innerHTML = `<div class="dock-copy"><strong>사진 ${records.length}장</strong><span>문항별로 원문을 확인해 주세요</span></div><button class="button primary" data-step="1">원문 확인하기</button>`;
  else if (step === 1) footer.innerHTML = `<div class="dock-copy"><strong>${confirmed} / ${records.length} 원문 확인</strong><span>확인한 문항부터 만들 수 있어요</span></div><button class="button primary" data-step="2" ${!confirmed ? 'disabled' : ''}>연습 문제 검토</button>`;
  else footer.innerHTML = `<div class="dock-copy"><strong>${approved}문항 승인</strong><span>정답과 해설은 PDF에서 제외</span></div>${approved && !busy.size ? `<a class="button primary" href="${base()}/pdf" target="_blank" rel="noopener" data-pdf>학습지 PDF 열기</a>` : '<button class="button primary" disabled>학습지 PDF 열기</button>'}`;
}
function render() {
  if (authRequired) {
    footer.hidden = true;
    main.innerHTML = `<div class="eyebrow">교사용 수학 작업실</div><h1>수업 전,<br>풀이를 다시 떠올리다.</h1><p class="hero-copy">원문 풀이 릴스와 검증한 오답 연습을<br>학생 폴더에 모아 두세요.</p><form id="login-form" class="card"><h2>작업실 로그인</h2><label class="field"><span>작업실 비밀번호</span><input name="password" type="password" required autocomplete="current-password" maxlength="1024" ${authConfigured ? '' : 'disabled'}></label><button class="button primary full" ${authConfigured ? '' : 'disabled'}>로그인</button>${authConfigured ? '' : '<p class="hint">아직 작업실 비밀번호가 설정되지 않았습니다. 아래에서 샘플을 체험할 수 있어요.</p>'}</form><button class="button soft full" data-demo-login>샘플 작업실 체험</button><p class="intro-footnote">체험 데이터는 다른 작업실과 분리되며 12시간 뒤 만료됩니다.<br>출시 요금 기준 · 원문 1문항 150원</p>`;
    return;
  }
  if (screen === 'home' || screen === 'folder') { main.innerHTML = `<div class="workspace-bar"><span>${demoMode ? '분리된 샘플 작업실' : '교사용 작업실'}</span><button class="button text" data-logout>로그아웃</button></div>${screen === 'home' ? homeView() : folderView()}`; updateFooter(); return; }
  const hasPhotos = !!session?.records.length;
  if (!hasPhotos) {
    main.innerHTML = `<div class="eyebrow">오답에서 시작하는 맞춤 연습</div><h1>오답 한 장,<br>다음 실력으로.</h1><p class="hero-copy">학생이 보낸 오답에서, 꼭 필요한 연습까지.<br>원문을 확인하고 나만의 학습지를 만드세요.</p>${stepper()}
      <form id="session-form" class="card"><div class="card-title"><h2>${esc(folder.student.name)}의 새 오답</h2><span class="badge gray">새 숙제</span></div><input name="nickname" type="hidden" value="${esc(folder.student.name)}"><label class="field"><span>숙제 회차</span><input name="lesson" type="text" placeholder="예: 11월 4주차 · 미분" value="${esc(lesson)}" maxlength="80" required></label></form>
      <section class="card"><div class="card-title"><h2>오답 사진을 올려 주세요</h2></div><button class="upload-zone" data-upload>${icons.photo}<strong>갤러리에서 사진 선택</strong><span>여러 장을 한 번에 선택할 수 있어요</span></button><p class="upload-note">사진 한 장에 문제 하나씩 · 문항과 선택지가 모두 보이게<br>JPG, PNG, WebP · 한 장 최대 12MB</p><div class="divider">먼저 가볍게 살펴보세요</div><button class="button soft full" data-sample>샘플 사진으로 체험하기</button></section>
      <p class="intro-footnote">${live ? '사진은 인식 API로 처리됩니다.' : 'API 키 없이 샘플 사진으로 전체 과정을 체험할 수 있어요.'}<br>사진과 학습지는 학생 폴더에 자동 저장됩니다.</p>`;
  } else {
    main.innerHTML = `<div class="session-strip"><div><strong>${esc(session.nickname)}</strong><small>${esc(session.lesson)}</small></div><button class="new-session" data-new>새 숙제</button></div>${stepper()}
      <div class="section-heading"><h2>${['오답 사진', '원문을 확인해 주세요', '한 번 더, 제대로 연습'][step]}</h2><span class="badge gray">${session.records.length}문항</span></div>
      <p class="small muted">${['한 장에 한 문제씩, 선명한 사진으로 올려 주세요.', '수식·조건·선택지를 사진과 대조해 주세요.', '발상과 난이도는 선생님이 마지막으로 판단해 주세요.'][step]}</p>
      ${step === 2 ? `<div class="batch-actions"><button class="button primary full" data-process>확인한 문항 한 번에 준비 · 이어서 준비</button>${session.records.some(r => r.reel) ? '<button class="button soft full" data-reels>준비된 원문 풀이 릴스 보기</button>' : ''}</div>` : ''}
      ${step === 0 ? `<section class="card">${session.records.map((r, i) => `<div class="thumb-row"><button class="photo" style="width:62px;flex-shrink:0" data-record="${r.id}" data-action="zoom" aria-label="문항 ${i + 1} 사진 확대"><img src="${r.photoUrl}" alt="문항 ${i + 1}"></button><div><strong>문항 ${String(i + 1).padStart(2, '0')}</strong><span>${r.error ? '인식 설정 확인 필요' : r.source?.needsClearer ? '재촬영 필요' : r.confirmed ? '원문 확인 완료' : '인식 완료 · 원문 확인 필요'}</span></div></div>`).join('')}</section><button class="upload-zone" data-upload>${icons.photo}<strong>사진 추가하기</strong><span>이 숙제에 오답을 더 담을 수 있어요</span></button>` : step === 1 ? session.records.map(sourceCard).join('') : session.records.map(reviewCard).join('')}
      ${step === 2 ? '<p class="hint">PDF에는 승인한 문제와 풀이 공간만 담깁니다. 열린 PDF에서 휴대폰의 공유·저장 기능을 사용하세요.</p>' : ''}`;
  }
  main.insertAdjacentHTML('afterbegin', '<button class="button text" data-folder>학생의 오답 목록으로</button>');
  if (uploading) main.insertAdjacentHTML('afterbegin', '<p class="busy-banner" role="status">사진을 올리고 문제를 인식하고 있어요. 여러 장은 차례로 처리합니다…</p>');
  updateFooter();
}
function captureSessionForm() {
  const form = document.querySelector('#session-form');
  if (form) { const data = new FormData(form); nickname = String(data.get('nickname')).trim(); lesson = String(data.get('lesson')).trim(); }
  return form;
}
async function ensureSession(demo = false) {
  if (session) return;
  const form = captureSessionForm();
  if (demo && !nickname) { nickname = '샘플 학생'; form.elements.nickname.value = nickname; }
  if (!form.reportValidity()) throw new Error('학생 별명과 숙제 회차를 입력해 주세요.');
  session = await api('/api/sessions', { studentId: folder.student.id, nickname, lesson }); remember();
}
async function resizePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    for (const maxSide of [2400, 1800, 1400]) {
      const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (photo && photo.size <= uploadMaxBytes) return photo;
    }
  } catch {
    throw new Error('사진을 읽지 못했습니다. JPG 또는 PNG 사진을 선택해 주세요.');
  } finally {
    URL.revokeObjectURL(url);
  }
  throw new Error('사진이 너무 큽니다. 더 작은 사진을 선택해 주세요.');
}
async function readFile(file) {
  if (uploadMaxBytes && file.size > uploadMaxBytes) file = await resizePhoto(file);
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('사진을 읽지 못했습니다.')); reader.readAsDataURL(file); });
}
async function addPhotos(files) {
  const selected = Array.from(files);
  if (!selected.length) return;
  if (selected.some(f => f.size > 12 * 1024 * 1024)) return notice('사진 한 장은 12MB 이하로 선택하세요.');
  if (selected.length + (session?.records.length || 0) > maxQuestions) return notice(`한 숙제에는 최대 ${maxQuestions}문항까지 담을 수 있어요.`);
  uploading = true;
  try {
    await ensureSession(); render();
    for (const file of selected) session = await api(`${base()}/photos`, { images: [{ name: file.name, data: await readFile(file) }] });
    step = 1; remember(); notice('사진을 올렸어요. 원문과 수식을 확인해 주세요.');
  } catch (error) { notice(error.message); }
  finally { uploading = false; photos.value = ''; render(); window.scrollTo({ top: 0 }); }
}
function getQuestion(form) {
  const data = new FormData(form);
  return { question: String(data.get('question')).trim(), conditions: String(data.get('conditions')).split('\n').map(x => x.trim()).filter(Boolean), choices: String(data.get('choices')).split('\n').map(x => x.trim()).filter(Boolean), answerFormat: data.get('answerFormat') };
}
async function recordAction(id, action, data = {}) {
  if (busy.has(id)) return;
  const pending = dirtyRequests.get(id); if (pending) await pending;
  busy.add(id); render();
  try {
    session = await api(`${base()}/records/${id}/${action}`, data);
    remember();
    if (['confirm', 'edit', 'replace', 'retry'].includes(action)) { drafts.delete(`${id}:source`); drafts.delete(`${id}:candidate`); }
    if (action === 'confirm') notice('원문을 저장했어요. 문제 검토에서 풀이를 준비해 주세요.');
    if (action === 'approve') notice('승인한 문제를 학습지에 담았어요.');
  } catch (error) {
    notice(error.message);
    try { session = await api(base()); } catch {}
  } finally { busy.delete(id); render(); }
}
function openPhoto(id) {
  const r = session.records.find(r => r.id === id);
  document.querySelector('#zoom-image').src = r.photoUrl;
  document.querySelector('#zoom-image').style.width = '100%';
  document.querySelector('#zoom-range').value = '100';
  document.querySelector('#zoom-value').value = '100%';
  dialog.showModal();
}

document.addEventListener('click', async event => {
  const control = event.target.closest('button,a'); if (!control) return;
  if (control.hasAttribute('data-trash')) {
    if (!confirm('학생 폴더와 오답을 휴지통으로 이동할까요? 홈 화면에서 복원할 수 있습니다.')) return;
    try { await api(`/api/students/${folder.student.id}/trash`, {}); await showHome(); } catch (error) { notice(error.message); } return;
  }
  if (control.dataset.restore) { try { await api(`/api/students/${control.dataset.restore}/restore`, {}); await showHome(); } catch (error) { notice(error.message); } return; }
  if (control.hasAttribute('data-demo-login')) {
    try { await api('/api/auth/demo', {}); const config = await api('/api/config'); authRequired = false; demoMode = true; live = false; levelTestAvailable = config.levelTestAvailable; await showHome(); }
    catch (error) { notice(error.message); } return;
  }
  if (control.hasAttribute('data-logout')) { await api('/api/auth/logout', {}); location.reload(); return; }
  if (control.hasAttribute('data-reels')) { try { await openReels(); } catch (error) { notice(error.message); } return; }
  if (control.hasAttribute('data-process')) {
    try { session = await api(`${base()}/process`, {}); render(); watchProcessing(); } catch (error) { notice(error.message); } return;
  }
  if (control.hasAttribute('data-home') || control.hasAttribute('data-folder') || control.hasAttribute('data-new') || control.dataset.openStudent || control.dataset.openSession) {
    if (uploading || busy.size) return notice('진행 중인 작업이 끝난 뒤 이동해 주세요.');
    await Promise.all(dirtyRequests.values());
    try {
      if (control.hasAttribute('data-home')) await showHome();
      else if (control.hasAttribute('data-folder')) await showFolder();
      else if (control.dataset.openStudent) await showFolder(control.dataset.openStudent);
      else if (control.dataset.openSession) {
        session = await api(`/api/sessions/${control.dataset.openSession}`); screen = 'work';
        step = session.records.some(r => r.candidate || r.analysis) ? 2 : session.records.length ? 1 : 0; render(); watchProcessing(); window.scrollTo({ top: 0 });
      } else { session = null; screen = 'work'; step = 0; nickname = folder.student.name; render(); window.scrollTo({ top: 0 }); }
    } catch (error) { notice(error.message); }
    return;
  }
  if (control.dataset.step !== undefined) { step = Number(control.dataset.step); render(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  if (control.hasAttribute('data-upload')) {
    if (uploading) return;
    const form = captureSessionForm(); if (form && !form.reportValidity()) return;
    photos.click(); return;
  }
  if (control.hasAttribute('data-sample')) {
    if (uploading) return;
    uploading = true;
    try { await ensureSession(true); render(); session = await api(`${base()}/sample`, {}); step = 1; remember(); }
    catch (error) { notice(error.message); }
    finally { uploading = false; render(); window.scrollTo({ top: 0 }); }
    return;
  }
  const id = control.closest('[data-record]')?.dataset.record;
  if (!id) return;
  const action = control.dataset.action;
  if (action === 'zoom') return openPhoto(id);
  if (action === 'replace') { replaceId = id; replacement.click(); return; }
  if (action === 'approve' && !control.closest('article').querySelector('[data-review-check]').checked) return notice('발상·난이도·문체 검토 항목을 체크해 주세요.');
  if (action) await recordAction(id, action, action === 'approve' ? { reviewAcknowledged: true } : action === 'generate' ? { requestId: crypto.randomUUID() } : {});
});
document.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  if (form.id === 'login-form') {
    try { await api('/api/auth/login', { password: String(new FormData(form).get('password')) }); const config = await api('/api/config'); authRequired = false; demoMode = false; live = config.live; levelTestAvailable = config.levelTestAvailable; await showHome(); }
    catch (error) { notice(error.message); } return;
  }
  if (form.id === 'student-form' || form.id === 'rename-form') {
    const submit = form.querySelector('button'); submit.disabled = true;
    try {
      const data = { name: String(new FormData(form).get('name')).trim() };
      if (form.id === 'student-form') { const student = await api('/api/students', data); await showFolder(student.id); }
      else { folder = await api(`/api/students/${folder.student.id}`, data); render(); notice('폴더 이름을 저장했어요.'); }
    } catch (error) { notice(error.message); submit.disabled = false; }
    return;
  }
  const id = form.dataset.sourceForm || form.dataset.editForm; if (!id) return;
  const data = getQuestion(form);
  if (form.dataset.sourceForm) {
    const r = session.records.find(r => r.id === id);
    await recordAction(id, 'confirm', { ...data, needsClearer: r.source.needsClearer, concerns: r.source.concerns });
  } else await recordAction(id, 'edit', data);
});
document.addEventListener('change', async event => {
  if (event.target.matches('[data-mode]')) {
    const id = event.target.closest('[data-record]').dataset.record;
    await recordAction(id, 'mode', { mode: event.target.value });
  }
});
document.addEventListener('input', event => {
  const field = event.target;
  if (!field.dataset.dirty) return;
  const id = field.closest('[data-record]').dataset.record;
  const r = session.records.find(r => r.id === id);
  const form = field.closest('form');
  drafts.set(`${id}:${field.dataset.dirty}`, getQuestion(form));
  if (field.dataset.dirty === 'source') {
    form.querySelector('.preview').innerHTML = `<div class="preview-label">수정 내용 미리보기</div>${questionView(getQuestion(form))}`;
  }
  r.approved = false;
  const approve = field.closest('article').querySelector('[data-action="approve"]'); if (approve) approve.disabled = true;
  updateFooter();
  if (dirtyRequests.has(id) || r.dirty) return;
  r.dirty = true;
  const promise = api(`${base()}/records/${id}/invalidate`, { kind: field.dataset.dirty }).catch(error => { notice(error.message); }).finally(() => dirtyRequests.delete(id));
  dirtyRequests.set(id, promise);
});
photos.addEventListener('change', () => addPhotos(photos.files));
replacement.addEventListener('change', async () => {
  const file = replacement.files[0]; if (!file) return;
  try {
    if (file.size > 12 * 1024 * 1024) return notice('사진 한 장은 12MB 이하로 선택하세요.');
    await recordAction(replaceId, 'replace', { name: file.name, data: await readFile(file) });
  } catch (error) { notice(error.message); }
  finally { replacement.value = ''; }
});
document.querySelector('#close-photo').addEventListener('click', () => dialog.close());
document.querySelector('#zoom-range').addEventListener('input', event => {
  document.querySelector('#zoom-image').style.width = `${event.target.value}%`;
  document.querySelector('#zoom-value').value = `${event.target.value}%`;
});

try {
  const config = await api('/api/config'); live = config.live; levelTestAvailable = config.levelTestAvailable; authRequired = config.authRequired; authConfigured = config.authConfigured; demoMode = config.demo; maxQuestions = config.maxQuestions || 100;
  uploadMaxBytes = config.uploadMaxBytes;
  if (!authRequired) [students, trash] = await Promise.all([api('/api/students'), api('/api/trash')]);
} catch { notice('서버에 연결할 수 없습니다. 새로고침 후 다시 시도하세요.'); }
render();
