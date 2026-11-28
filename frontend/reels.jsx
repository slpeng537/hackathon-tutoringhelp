import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Player } from '@remotion/player';
import { AbsoluteFill, useCurrentFrame, interpolate } from 'remotion';
import katex from 'katex';

const palette = { background: '#090f1d', blue: '#7cc6ff', yellow: '#ffd56b', green: '#83e3b7', white: '#f2f5fd', muted: '#a9b5cf' };
const cancelSpeech = () => window.speechSynthesis?.cancel();
export function MathText({ text, display = false }) {
  const markup = useMemo(() => {
    try { return katex.renderToString(text, { displayMode: display, throwOnError: true, trust: false, strict: 'error', maxExpand: 200 }); }
    catch { return null; }
  }, [text, display]);
  return markup ? <span dangerouslySetInnerHTML={{ __html: markup }} /> : <span>수식 표기를 확인해 주세요.</span>;
}
export function RichText({ text }) {
  return <>{text.split(/(\$[^$]+\$)/g).map((part, i) => part.startsWith('$') ? <MathText key={i} text={part.slice(1, -1)} /> : <React.Fragment key={i}>{part}</React.Fragment>)}</>;
}
function PolynomialPlot({ graph, progress }) {
  const clipId = useId();
  const g = graph, width = 900, height = 650, margin = 60;
  const px = x => margin + (x - g.xRange[0]) / (g.xRange[1] - g.xRange[0]) * (width - 2 * margin);
  const py = y => height - margin - (y - g.yRange[0]) / (g.yRange[1] - g.yRange[0]) * (height - 2 * margin);
  const value = x => g.coefficients.reduce((n, c) => n * x + c, 0);
  const path = useMemo(() => Array.from({ length: 241 }, (_, i) => {
    const x = g.xRange[0] + (g.xRange[1] - g.xRange[0]) * i / 240;
    return `${i ? 'L' : 'M'}${px(x).toFixed(2)},${py(value(x)).toFixed(2)}`;
  }).join(' '), [graph]);
  // The trusted sample animation moves from three intersections to a labelled
  // tangency. Arbitrary expression strings are never executed.
  const line = g.horizontalLineY === null ? null : interpolate(progress, [0, .5, .8, 1], [g.horizontalLineY, g.horizontalLineY, g.points[0]?.y ?? g.horizontalLineY, g.points[0]?.y ?? g.horizontalLineY], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const tangency = line !== null && g.points.some(p => Math.abs(p.y - line) < .0001);
  return <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={g.functionId === 'geometry' ? '조건을 나타내는 좌표 도형' : '함수와 수평선의 교점'} style={{ width: '100%' }}>
    <defs><clipPath id={clipId}><rect x={margin} y={margin} width={width - margin * 2} height={height - margin * 2} /></clipPath></defs>
    {g.yRange[0] <= 0 && g.yRange[1] >= 0 ? <path d={`M${margin} ${py(0)}H${width - margin}`} stroke="#7b89a6" strokeWidth="3" /> : null}
    {g.xRange[0] <= 0 && g.xRange[1] >= 0 ? <path d={`M${px(0)} ${margin}V${height - margin}`} stroke="#7b89a6" strokeWidth="3" /> : null}
    <text x={width - 65} y={py(0) - 18} fill={palette.muted} fontSize="38">x</text>
    <text x={px(0) + 20} y="50" fill={palette.muted} fontSize="38">y</text>
    <g clipPath={`url(#${clipId})`}>
      {g.functionId === 'polynomial' ? <path d={path} stroke={palette.blue} fill="none" strokeWidth="7" /> : null}
      {g.segments.map((s, i) => <line key={i} x1={px(g.points[s.from].x)} y1={py(g.points[s.from].y)} x2={px(g.points[s.to].x)} y2={py(g.points[s.to].y)} stroke={palette.blue} strokeWidth="6" />)}
      {line !== null ? <path d={`M${margin} ${py(line)}H${width - margin}`} stroke={palette.yellow} strokeWidth="5" /> : null}
    </g>
    {g.points.map((p, i) => <g key={i}><circle cx={px(p.x)} cy={py(p.y)} r="10" fill={palette.green} /><text x={px(p.x) + 15} y={py(p.y) - 25} fill={palette.green} fontSize="38">{p.label}</text></g>)}
    {line !== null ? <text x="75" y="45" fill={palette.yellow} fontSize="38">{tangency ? '경계 · 중근 발생' : `수평선 y = ${line.toFixed(1)}`}</text> : null}
    <text x="75" y={height - 15} fill={palette.blue} fontSize="34">{g.functionId === 'geometry' ? '파랑 · 주어진 도형' : '파랑 · 원문의 함수'}</text>
  </svg>;
}
export function ReelComposition({ reel }) {
  const frame = useCurrentFrame();
  const scene = reel.scenes.find(s => frame >= s.startFrame && frame < s.startFrame + s.durationInFrames) || reel.scenes.at(-1);
  const local = frame - scene.startFrame;
  const entrance = interpolate(local, [0, 12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const accent = scene.type === 'answer' ? palette.green : scene.type === 'highlight' || scene.type === 'caseSplit' ? palette.yellow : palette.blue;
  return <AbsoluteFill style={{ background: palette.background, color: palette.white, fontFamily: '-apple-system, "Apple SD Gothic Neo", sans-serif', padding: '110px 70px 100px', overflow: 'hidden' }}>
    <div style={{ color: palette.muted, fontSize: 36, letterSpacing: 4, marginBottom: 48 }}>{scene.type === 'answer' ? '결론' : scene.type === 'highlight' ? '결정적 발상' : '원문 풀이'}</div>
    <div style={{ opacity: entrance, transform: `translateY(${(1 - entrance) * 24}px)` }}>
      <h2 style={{ fontSize: 66, lineHeight: 1.4, color: accent, margin: '0 0 55px', letterSpacing: -2 }}>{scene.title}</h2>
      {scene.latex ? <div style={{ fontSize: scene.latex.length > 65 ? 47 : 66, color: accent, lineHeight: 1.6, margin: '30px 0 70px' }}><MathText text={scene.latex} display /></div> : null}
      {scene.graph ? <PolynomialPlot graph={scene.graph} progress={local / scene.durationInFrames} /> : null}
      {scene.cases.length ? <div style={{ display: 'grid', gap: 22, marginBottom: 35 }}>{scene.cases.map((c, i) => <div key={i} style={{ borderLeft: `5px solid ${palette.yellow}`, padding: '12px 22px', fontSize: 45 }}><RichText text={c} /></div>)}</div> : null}
      <div style={{ fontSize: scene.graph ? 43 : 49, lineHeight: 1.85, marginTop: 40, overflowWrap: 'anywhere' }}><RichText text={scene.caption} /></div>
    </div>
    <div style={{ position: 'absolute', bottom: 55, left: 70, right: 70, height: 5, background: '#263149' }}><div style={{ height: '100%', width: `${100 * frame / reel.durationInFrames}%`, background: accent }} /></div>
  </AbsoluteFill>;
}
function ActiveReel({ record, onApprove }) {
  const reel = record.reel, ref = useRef(null);
  const [frame, setFrame] = useState(0), [playing, setPlaying] = useState(false), [muted, setMuted] = useState(true), [speed, setSpeed] = useState(1), [message, setMessage] = useState('');
  const [sourceOpen, setSourceOpen] = useState(false);
  const sceneIndex = Math.max(0, reel.scenes.findIndex(s => frame >= s.startFrame && frame < s.startFrame + s.durationInFrames));
  const gesture = useRef(false);
  useEffect(() => {
    const player = ref.current;
    const update = event => setFrame(event.detail.frame);
    const play = () => setPlaying(true), pause = () => { setPlaying(false); cancelSpeech(); };
    player.addEventListener('frameupdate', update); player.addEventListener('play', play); player.addEventListener('pause', pause); player.addEventListener('ended', pause);
    const visibility = () => { if (document.hidden) player.pause(); };
    document.addEventListener('visibilitychange', visibility);
    // Silent visual playback has no media-autoplay dependency. The play button
    // remains available if a device blocks automatic playback.
    player.play();
    return () => { player.pause(); cancelSpeech(); player.removeEventListener('frameupdate', update); player.removeEventListener('play', play); player.removeEventListener('pause', pause); player.removeEventListener('ended', pause); document.removeEventListener('visibilitychange', visibility); };
  }, []);
  useEffect(() => {
    cancelSpeech();
    if (muted || !playing || !gesture.current || !window.speechSynthesis) return;
    const voice = window.speechSynthesis.getVoices().find(v => v.lang.startsWith('ko'));
    if (!voice) { setMessage('한국어 음성을 사용할 수 없어 자막으로 재생합니다.'); return; }
    const speech = new SpeechSynthesisUtterance(reel.scenes[sceneIndex].narration);
    speech.lang = 'ko-KR'; speech.voice = voice; speech.rate = speed;
    window.speechSynthesis.speak(speech);
    return cancelSpeech;
  }, [sceneIndex, muted, playing, speed]);
  function seek(value) { cancelSpeech(); ref.current.seekTo(Number(value)); setFrame(Number(value)); }
  const toggle = () => { gesture.current = true; cancelSpeech(); ref.current.toggle(); };
  return <>
    <div className="reel-player"><Player acknowledgeRemotionLicense ref={ref} component={ReelComposition} inputProps={{ reel }} durationInFrames={reel.durationInFrames} compositionWidth={1080} compositionHeight={1920} fps={30} playbackRate={speed} controls={false} clickToPlay={false} initiallyMuted style={{ height: '100%', maxWidth: '100%', aspectRatio: '9/16' }} /></div>
    <div className="reel-controls">
      <label className="reel-seek">재생 위치 <input aria-label="재생 위치" type="range" min="0" max={reel.durationInFrames - 1} value={frame} onChange={e => seek(e.target.value)} /><span>{Math.floor(frame / 30)} / {reel.durationInFrames / 30}초</span></label>
      <div className="reel-buttons"><button onClick={toggle}>{playing ? '일시정지' : '재생'}</button><button onClick={() => { seek(0); ref.current.play(); }}>처음부터</button><button onClick={() => seek(reel.scenes.find(s => s.type === 'highlight')?.startFrame || 0)}>핵심 보기</button><button disabled={record.reelReview !== 'passed' && !record.reelApproved} aria-pressed={!muted} onClick={() => { gesture.current = true; cancelSpeech(); setMuted(m => !m); }}>{muted ? '음성 켜기' : '음성 끄기'}</button><label>속도 <select aria-label="재생 속도" value={speed} onChange={e => { cancelSpeech(); setSpeed(Number(e.target.value)); }}><option value="1">1배</option><option value="1.5">1.5배</option><option value="2">2배</option></select></label></div>
      <div className="reel-buttons"><button onClick={() => { ref.current.pause(); setSourceOpen(true); }}>원문 · 전체 풀이</button><button disabled={record.reelApproved} onClick={() => onApprove(record.id)}>{record.reelApproved ? '원문 일치 확인 완료' : '원문과 일치 확인'}</button></div>
      <p className="reel-help">{message || (record.reelApproved ? '위아래로 넘기면 다음 원문 풀이가 재생됩니다.' : '원문 정답·수식·경계 조건을 대조해 주세요. 음성은 기기마다 다를 수 있어요.')}</p>
    </div>
    {sourceOpen ? <div className="reel-source" role="dialog" aria-label="원문과 전체 풀이"><button onClick={() => setSourceOpen(false)}>닫기</button><h2>원문</h2><p><RichText text={record.source.question} /></p>{record.source.conditions.map((c, i) => <p key={i}><RichText text={c} /></p>)}{record.source.choices.map((c, i) => <p key={i}>{['①', '②', '③', '④', '⑤'][i]} <RichText text={c} /></p>)}<h2>전체 풀이</h2>{record.analysis.solution.map((s, i) => <p key={i}><RichText text={s} /></p>)}<h2>핵심 발상</h2><p><RichText text={record.analysis.insight} /></p><h2>끝점 · 주의할 점</h2><p><RichText text={record.analysis.endpoints} /></p><h2>음성 대본</h2>{reel.scenes.map((s, i) => <p key={i}>{s.narration}</p>)}</div> : null}
  </>;
}
function ReelFeed({ records, onClose, onApprove }) {
  const [active, setActive] = useState(0);
  const activeRef = useRef(active); activeRef.current = active;
  const feed = useRef(null);
  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      const visible = entries.find(entry => entry.isIntersecting && entry.intersectionRatio >= .6);
      if (visible) setActive(Number(visible.target.dataset.index));
      else if (entries.some(entry => Number(entry.target.dataset.index) === activeRef.current && !entry.isIntersecting)) setActive(-1);
    }, { root: feed.current, threshold: .6 });
    for (const slot of feed.current.querySelectorAll('[data-index]')) observer.observe(slot);
    const escape = event => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('keydown', escape);
    return () => { observer.disconnect(); cancelSpeech(); document.removeEventListener('keydown', escape); };
  }, [records.length, onClose]);
  return <div className="reel-overlay" role="dialog" aria-modal="true" aria-label="원문 풀이 릴스">
    <header><strong>{active < 0 ? '위아래로 넘겨 문항을 선택하세요' : `원문 풀이 · ${active + 1} / ${records.length}`}</strong><button onClick={onClose}>닫기</button></header>
    <div className="reel-feed" ref={feed}>{records.map((r, i) => <section key={r.id} data-index={i} className="reel-slot" aria-label={`문항 ${i + 1} 원문 풀이`}>
      {active === i && r.reel ? <ActiveReel key={`${r.id}-${r.sourceRevision}`} record={r} onApprove={onApprove} /> : <div className="reel-wait"><h2>문항 {i + 1}</h2><p>{r.reel ? '화면에 들어오면 재생됩니다.' : '원문 풀이를 준비하고 있어요. 준비된 문항부터 볼 수 있습니다.'}</p></div>}
    </section>)}</div>
  </div>;
}
window.mountReels = (container, records, onClose, onApprove) => {
  const root = createRoot(container);
  const app = document.querySelector('.app-shell');
  const previousFocus = document.activeElement;
  if (app) app.inert = true;
  document.body.classList.add('reel-open');
  const update = items => root.render(<ReelFeed records={items} onClose={onClose} onApprove={onApprove} />);
  update(records);
  return { update, unmount: () => { cancelSpeech(); root.unmount(); document.body.classList.remove('reel-open'); if (app) app.inert = false; previousFocus?.focus?.(); } };
};
