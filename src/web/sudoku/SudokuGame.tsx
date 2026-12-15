import { useEffect, useState } from 'react';
import type { Seat } from '../../core/game.js';
import {
  sudokuDuel, ALL_CELLS, REASON_TEXT, bannedDigits, check, destination, regionOf,
  type SudokuReason, type SudokuState,
} from '../../games/sudoku-duel/engine.js';
import { seatName, useMatch, type MatchSetup } from '../match.js';
import { sfx } from '../sound.js';

const pos = (i: number) => `${Math.floor(i / 9) + 1}행 ${(i % 9) + 1}열`;
const KIND = { row: '가로줄', col: '세로줄', region: '구역' } as const;

export function SudokuGame({ setup, onRematch }: { setup: MatchSetup<unknown>; onRematch: () => void }) {
  const m = useMatch(sudokuDuel, setup);
  const s = m.state as SudokuState;
  const [sel, setSel] = useState(-1);
  const [pend, setPend] = useState(0);
  const [msg, setMsg] = useState('');
  const name = (p: Seat) => seatName(setup.seats, p);
  const me = m.humanToAct[0];
  const canPlay = me !== undefined && !s.over;
  const k = destination(s);
  const inDest = (i: number) => !s.cells[i] && (!k || regionOf(i) === k);
  const ban = s.over ? [] : bannedDigits(s, s.turn);
  const lastMove = s.log[s.log.length - 1];
  const over = s.over as null | { winner: Seat; reason: 'line' | 'choke'; detail: { cell?: number; lines?: { kind: keyof typeof KIND; cells: number[] }[]; region?: number } };
  const winCells = new Set(over?.reason === 'line' ? over.detail.lines!.flatMap((l) => l.cells) : []);

  const commit = () => {
    if (!canPlay || sel < 0 || !pend) return;
    const reason = check(s, me, { i: sel, d: pend }) as SudokuReason | null;
    if (reason) {
      setMsg(`${pend}: ${REASON_TEXT[reason]}`);
      setPend(0);
      return;
    }
    m.act(me, { i: sel, d: pend });
    setSel(-1);
    setPend(0);
    setMsg('');
  };

  // 효과음: 숫자를 적을 때 연필 소리, 끝나면 종료음
  useEffect(() => {
    if (!m.moves.length) return;
    if (s.over) sfx.end(setup.seats[s.over.winner!]?.kind === 'human');
    else sfx.pencil();
  }, [m.moves.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // 키보드: 숫자, Enter, Esc
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!canPlay) return;
      if (/^[1-9]$/.test(e.key) && sel >= 0) setPend(Number(e.key));
      else if (e.key === 'Enter') commit();
      else if (e.key === 'Escape') { setSel(-1); setPend(0); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  let status: string, sub: string;
  if (over) {
    status = `${name(over.winner)} 승리`;
    sub = over.reason === 'line'
      ? `${over.detail.lines!.map((l) => KIND[l.kind]).join('·')} 완성 (${pos(over.detail.cell!)})`
      : `${name(over.winner === 0 ? 1 : 0)} 쪽이 ${over.detail.region}번 구역에 쓸 수 있는 숫자가 없어 질식`;
  } else if (!k) {
    status = `${name(s.turn)} 차례 · 첫 수`;
    sub = '빈 판 어디에나 둡니다. 이 숫자가 상대의 행선지가 됩니다.';
  } else {
    status = `${name(s.turn)} 차례 · ${k}번 구역`;
    sub = m.botThinking ? '봇이 생각하는 중입니다…' : `직전 수가 ${k}이므로 ${k}번 구역에 적어야 합니다.`;
  }

  return (
    <div className="game sudoku">
      <div className="board-wrap">
        <div className="regs">{[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <div key={n}>{n}</div>)}</div>
        <div className="board" role="grid" aria-label="스도쿠 듀얼 판">
          {ALL_CELLS.map((i) => {
            const c = s.cells[i];
            const r = Math.floor(i / 9), col = i % 9;
            const cls = ['c', col % 3 === 2 && col < 8 ? 'r3' : '', r % 3 === 2 && r < 8 ? 'b3' : '', c ? `p${c.seat}` : '',
              canPlay && inDest(i) ? 'dest' : '', i === sel ? 'sel' : '', lastMove?.i === i && !over ? 'last' : '', winCells.has(i) ? 'w' : '',
              i === sel && pend && !c ? 'pend' : ''].filter(Boolean).join(' ');
            return (
              <button key={i} className={cls} aria-label={pos(i)} onClick={() => { if (canPlay && inDest(i)) { setSel(i); setPend(0); setMsg(''); } }}>
                <span className="d">{c ? c.d : i === sel && pend ? pend : ''}</span>
                <span className="s">{c ? c.n : ''}</span>
              </button>
            );
          })}
        </div>
      </div>

      <aside className="side">
        <div className="who">
          {([0, 1] as Seat[]).map((p) => (
            <div key={p} className={`p${p} ${!over && s.turn === p ? 'on' : ''}`}>
              <span className="nm">{name(p)}</span>
              <small>{s.first === p ? '선공' : '후공'}{over?.winner === p ? ' · 승리' : ''}</small>
              <div className="ban" title="최근 3개 금지">
                {bannedDigits(s, p).length ? bannedDigits(s, p).map((d, j) => <i key={j}>{d}</i>) : <small>금지 숫자 없음</small>}
              </div>
            </div>
          ))}
        </div>
        <div>
          <p className="status">{status}</p>
          <p className="sub">{sub}</p>
        </div>
        {!over && (
          <>
            <div className="pad">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => (
                <button key={d} className={pend === d ? 'on' : ''} disabled={!canPlay || sel < 0 || ban.includes(d)} onClick={() => { setPend(d); setMsg(''); }}>
                  {d}
                </button>
              ))}
            </div>
            <p className="msg">{msg}</p>
            <div className="acts">
              <button disabled={sel < 0} onClick={() => { setSel(-1); setPend(0); }}>취소</button>
              <button className="pri" disabled={!canPlay || sel < 0 || !pend} onClick={commit}>두기</button>
            </div>
          </>
        )}
        {over && (
          <div className="acts">
            <button className="pri" onClick={onRematch}>다시 하기</button>
          </div>
        )}
        <h2>수순</h2>
        <ol className="log">
          {s.log.map((e, n) => (
            <li key={n}>
              <b>{n + 1}</b>
              <span className={`p${e.seat}`}>{name(e.seat)} · {pos(e.i)} · {regionOf(e.i)}번 구역에 <strong>{e.d}</strong></span>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
