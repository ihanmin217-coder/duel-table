/** 다시보기: 대국을 처음부터 한 수씩 넘겨 봅니다. 게임 화면을 그대로 쓰되 조작은 막습니다 */
import { useEffect, useState } from 'react';
import type { Seat } from '../core/game.js';
import type { Match } from './match.js';
import type { GameEntry } from './registry.js';

export function ReplayViewer({ game, frames, name, seat, onClose }: { game: GameEntry; frames: unknown[]; name: (s: Seat) => string; seat: Seat; onClose: () => void }) {
  const last = frames.length - 1;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    if (i >= last) { setPlaying(false); return; }
    const t = setTimeout(() => setI((x) => Math.min(last, x + 1)), 900);
    return () => clearTimeout(t);
  }, [playing, i, last]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
      else if (e.key === 'ArrowRight') setI((x) => Math.min(last, x + 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [last]);

  const m: Match = {
    view: () => frames[i],
    legal: () => [],
    act: () => {},
    humans: [seat],
    humanToAct: [],
    waiting: '다시보기 중입니다',
    name,
    replay: true,
  };

  return (
    <section className="replay">
      <div className="replay-bar">
        <strong>다시보기</strong>
        <span className="step">{i === 0 ? '시작' : `${i}수`} / {last}수</span>
        <div className="ctl">
          <button onClick={() => { setPlaying(false); setI(0); }} aria-label="처음으로">⏮</button>
          <button onClick={() => { setPlaying(false); setI((x) => Math.max(0, x - 1)); }} aria-label="한 수 앞으로">◀</button>
          <button className="pri" onClick={() => { if (i >= last) setI(0); setPlaying((p) => !p); }}>{playing ? '멈춤' : '자동 재생'}</button>
          <button onClick={() => { setPlaying(false); setI((x) => Math.min(last, x + 1)); }} aria-label="한 수 뒤로">▶</button>
          <button onClick={() => { setPlaying(false); setI(last); }} aria-label="끝으로">⏭</button>
        </div>
        <input type="range" min={0} max={last} value={i} onChange={(e) => { setPlaying(false); setI(Number(e.target.value)); }} aria-label="수순" />
        <button className="close" onClick={onClose}>닫기</button>
      </div>
      <div className="replay-body">
        <game.Component m={m} />
      </div>
    </section>
  );
}
