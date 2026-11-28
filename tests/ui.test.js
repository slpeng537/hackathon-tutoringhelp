import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import katex from 'katex';
import { createApp } from '../server.js';

delete process.env.OPENAI_API_KEY;
const server = createApp({ dataDir: null, auth: false });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
async function setup() {
  const dom = new JSDOM(html, { url: origin, runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.fetch = (path, options) => fetch(new URL(path, origin), options);
  dom.window.katex = katex;
  dom.window.scrollTo = () => {};
  Object.defineProperty(dom.window, 'innerWidth', { value: 390 });
  const dialog = dom.window.document.querySelector('dialog');
  dialog.showModal = () => dialog.setAttribute('open', '');
  dialog.close = () => dialog.removeAttribute('open');
  await dom.window.eval(`(async () => { ${source}\n })()`);
  return dom;
}
async function until(predicate, description) {
  for (let i = 0; i < 200; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.fail(`Timed out: ${description}`);
}
async function newStudent(dom, name) {
  const d = dom.window.document;
  d.querySelector('#student-form [name=name]').value = name;
  d.querySelector('#student-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => d.querySelector('[data-new]'), 'student folder created');
  d.querySelector('[data-new]').click();
  await until(() => d.querySelector('#session-form'), 'new upload inside folder');
}

test('actual Korean UI handlers: gallery → confirm → generate → approve → PDF; edit clears approval', async () => {
  const dom = await setup();
  const w = dom.window, d = w.document;
  assert.ok(d.querySelector('#student-form'));
  await newStudent(dom, '민준');
  const photo = await readFile(new URL('../public/assets/sample-homework.png', import.meta.url));
  const input = d.querySelector('#photos');
  Object.defineProperty(input, 'files', { value: [new w.File([photo], '숙제.png', { type: 'image/png' })] });
  input.dispatchEvent(new w.Event('change'));
  await until(() => d.querySelector('[data-source-form]') && !d.querySelector('.busy-banner'), 'gallery upload renders original');
  assert.equal(d.querySelectorAll('[data-record]').length, 1);
  assert.ok(d.querySelector('.katex'));
  assert.equal(d.querySelectorAll('.katex-error').length, 0);
  d.querySelector('[data-action=zoom]').click();
  assert.equal(d.querySelector('dialog').open, true);
  const zoom = d.querySelector('#zoom-range'); zoom.value = '200'; zoom.dispatchEvent(new w.Event('input'));
  assert.equal(d.querySelector('#zoom-image').style.width, '200%');
  d.querySelector('#close-photo').click();
  assert.equal(d.querySelector('dialog').open, false);
  d.querySelector('[data-source-form]').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => d.querySelector('[data-step="2"]') && d.querySelector('#footer button')?.disabled === false && !d.querySelector('.pending'), 'original solved');
  d.querySelector('[data-step="2"]').click();
  d.querySelector('[data-action=analyze]').click();
  await until(() => d.querySelector('[data-action=generate]') && !d.querySelector('.pending'), 'original analyzed once');
  d.querySelector('[data-action=generate]').click();
  await until(() => d.querySelector('[data-action=approve]') && !d.querySelector('.pending'), 'practice generated');
  assert.match(d.querySelector('.verification').textContent, /検|검산을 통과/);
  const answerDetails = [...d.querySelectorAll('details')].find(el => el.querySelector('summary').textContent === '정답 · 해설 · 원문과의 차이');
  assert.equal(answerDetails.open, false);
  assert.equal(d.querySelectorAll('.katex-error').length, 0);
  // Approval requires a deliberate final tutor review.
  d.querySelector('[data-action=approve]').click();
  assert.equal(d.querySelector('[data-pdf]'), null);
  d.querySelector('[data-review-check]').checked = true;
  d.querySelector('[data-action=approve]').click();
  await until(() => d.querySelector('[data-pdf]'), 'approved PDF link');
  const link = d.querySelector('[data-pdf]');
  assert.equal(link.target, '_blank');
  const response = await fetch(link.href);
  assert.equal(response.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await response.arrayBuffer()).subarray(0, 4).toString(), '%PDF');
  d.querySelector('[data-folder]').click();
  await until(() => d.querySelector('[data-open-session]'), 'saved session in student folder');
  assert.ok(d.querySelector('.history-card a[href$="/pdf"]'));
  d.querySelector('#rename-form [name=name]').value = '민준 수학';
  d.querySelector('#rename-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => d.querySelector('h1').textContent === '민준 수학', 'folder renamed');
  d.querySelector('[data-home]').click();
  await until(() => d.querySelector('[data-open-student]'), 'folder home');
  const studentButton = [...d.querySelectorAll('[data-open-student]')].find(el => el.textContent.includes('민준 수학'));
  assert.ok(studentButton);
  studentButton.click();
  await until(() => d.querySelector('[data-open-session]'), 'folder reopened');
  d.querySelector('[data-open-session]').click();
  await until(() => d.querySelector('[data-edit-form]'), 'saved generated questions reopened');
  const edited = d.querySelector('[data-edit-form] [name=question]');
  edited.value = edited.value.replace('+4', '+6');
  edited.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(d.querySelector('[data-pdf]'), null);
  await until(() => d.querySelector('[data-action=approve]').disabled, 'unsaved edit invalidation');
  dom.window.close();
});

test('sample workflow stays inside the selected student folder', async () => {
  const dom = await setup();
  const d = dom.window.document;
  await newStudent(dom, '샘플 학생');
  d.querySelector('[data-sample]').click();
  await until(() => d.querySelector('[data-source-form]') && !d.querySelector('.busy-banner'), 'sample recognized');
  assert.match(d.querySelector('.session-strip').textContent, /샘플 학생/);
  assert.ok(d.querySelector('[data-source-form] [name=question]').value.includes('x^3-3x=k'));
  dom.window.close();
});
