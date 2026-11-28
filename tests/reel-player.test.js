import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { sampleReel } from '../lib/scenes.js';
import { sampleAnalysis, sampleSource } from '../lib/demo.js';

const bundle = await readFile(new URL('../public/build/reels.js', import.meta.url), 'utf8');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test) { for (let i = 0; i < 150; i++) { if (test()) return; await wait(10); } assert.fail('Player state did not update'); }

test('actual Remotion feed mounts one active player; controls and scrolling make no API calls', async () => {
  const dom = new JSDOM('<!doctype html><div class="app-shell"></div><div id="root"></div>', { url: 'http://localhost', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  let observer, requests = 0, cancelled = 0;
  w.fetch = async () => { requests++; throw new Error('Unexpected fetch during playback'); };
  w.IntersectionObserver = class { constructor(callback) { this.callback = callback; observer = this; } observe() {} disconnect() {} };
  w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.speechSynthesis = { cancel() { cancelled++; }, getVoices: () => [{ lang: 'ko-KR' }], speak() {} };
  w.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  Object.defineProperty(w.HTMLElement.prototype, 'offsetWidth', { get: () => 390 });
  Object.defineProperty(w.HTMLElement.prototype, 'offsetHeight', { get: () => 693 });
  w.eval(bundle);
  const records = Array.from({ length: 20 }, (_, i) => ({ id: `q-${i}`, sourceRevision: 1, source: sampleSource, analysis: sampleAnalysis, reel: sampleReel(`q-${i}`, 1, sampleAnalysis), reelReview: 'passed' }));
  const handle = w.mountReels(d.querySelector('#root'), records, () => {}, () => {});
  try {
    await until(() => d.querySelector('.reel-player') && observer);
    assert.equal(d.querySelectorAll('.reel-slot').length, 20);
    assert.equal(d.querySelectorAll('.reel-player').length, 1);
    assert.equal(d.querySelector('.app-shell').inert, true);
    const button = label => [...d.querySelectorAll('button')].find(b => b.textContent.includes(label));
    await until(() => button('일시정지'));
    button('일시정지').click(); await until(() => button('재생'));
    button('핵심 보기').click(); await until(() => d.querySelector('.reel-player').textContent.includes('핵심 · 두 극값 사이'));
    button('처음부터').click(); await until(() => d.querySelector('.reel-player').textContent.includes('서로 다른 세 실근'));
    button('음성 켜기').click();
    button('원문 · 전체 풀이').click(); await until(() => d.querySelector('.reel-source'));
    assert.match(d.querySelector('.reel-source').textContent, /전체 풀이/);
    [...d.querySelectorAll('.reel-source button')][0].click();
    observer.callback([{ isIntersecting: true, intersectionRatio: 1, target: d.querySelector('[data-index="1"]') }]);
    await until(() => d.querySelector('.reel-overlay>header').textContent.includes('2 / 20'));
    assert.equal(d.querySelectorAll('.reel-player').length, 1);
    observer.callback([{ isIntersecting: false, intersectionRatio: 0, target: d.querySelector('[data-index="1"]') }]);
    await until(() => d.querySelectorAll('.reel-player').length === 0);
    observer.callback([{ isIntersecting: true, intersectionRatio: 1, target: d.querySelector('[data-index="2"]') }]);
    await until(() => d.querySelectorAll('.reel-player').length === 1);
    assert.ok(cancelled > 0);
    assert.equal(requests, 0);
  } finally { handle.unmount(); assert.equal(d.querySelector('.app-shell').inert, false); dom.window.close(); }
});
