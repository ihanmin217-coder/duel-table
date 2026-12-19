import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Seat } from '../../core/game.js';
import {
  CARDS, PROOF_MS, REASON_TEXT, check, type PathMove, type PathReason, type PathState, type Placement,
} from '../../games/oetonggil/engine.js';
import { CELLS, N, PIECE_SIDES, cellName, possibleRoutes, slotName } from '../../games/oetonggil/routes.js';
import type { StartCard } from '../../games/oetonggil/cards.js';
import type { Match } from '../match.js';

/** 조각 이름 (화면 읽기용) */
const PIECE_NAME = ['', '위와 오른쪽', '위아래 직선', '위와 왼쪽', '오른쪽과 아래', '좌우 직선', '아래와 왼쪽'];
/** 고르기 버튼 순서: 직선 둘, 곡선 넷 */
const PALETTE = [5, 2, 4, 6, 1, 3];
const MID: [number, number][] = [[30, 0], [60, 30], [30, 60], [0, 30]];

/** 길 조각 그림 (60×60). 곡선은 칸 가운데를 지나는 부드러운 곡선 */
export function piecePath(p: number): string {
  const [a, b] = PIECE_SIDES[p];
  const [x1, y1] = MID[a], [x2, y2] = MID[b];
  return (a + 2) % 4 === b ? `M${x1} ${y1}L${x2} ${y2}` : `M${x1} ${y1}Q30 30 ${x2} ${y2}`;
}

function Piece({ p, cls = '' }: { p: number; cls?: string }) {
  return (
    <svg viewBox="0 0 60 60" aria-hidden="true" className={`piece ${cls}`}>
      <path d={piecePath(p)} />
    </svg>
  );
}

/** 시작 카드 미리 보기 (추리기, 규칙 그림) */
export function CardPreview({ K }: { K: StartCard }) {
  const c = 20, X = 14, Y = 24;
  let grid = '';
  for (let i = 0; i <= 6; i++) grid += `M${X + c * i} ${Y}V${Y + 120}M${X} ${Y + c * i}H${X + 120}`;
  const arrow = ([i, d]: [number, number], out: boolean) => {
    const dx = [0, 1, 0, -1][d], dy = [-1, 0, 1, 0][d];
    const x = X + c * (i % 6) + 10 + dx * 16, y = Y + c * Math.floor(i / 6) + 10 + dy * 16;
    // 입구는 판 안쪽을, 출구는 판 바깥쪽을 가리킵니다
    const rot = d * 90 + (out ? 0 : 180);
    return <path key={out ? 'o' : 'i'} d="M-5 3.5L0 -4.5L5 3.5Z" transform={`translate(${x} ${y}) rotate(${rot})`} className={out ? 'exit' : 'entry'} />;
  };
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" className="ow-card">
      <path d={grid} className="grid" />
      {K.t.map(([i, p]) => (
        <svg key={i} x={X + c * (i % 6)} y={Y + c * Math.floor(i / 6)} width="20" height="20" viewBox="0 0 60 60" className="piece fixed">
          <path d={piecePath(p)} />
        </svg>
      ))}
      {K.n.map(([s, v]) => {
        const x = s < 6 ? X + 132 : X + c * (s - 6) + 10, y = s < 6 ? Y + c * s + 10 : 11;
        return (
          <g key={s}>
            <circle cx={x} cy={y} r="8.5" className="numdot" />
            <text x={x} y={y + 4.5} textAnchor="middle" fontSize="12" fontWeight="700" className="numtxt">{v}</text>
          </g>
        );
      })}
      {arrow(K.in, false)}
      {arrow(K.out, true)}
    </svg>
  );
}

/** 남은 시간 2:59 */
const clockText = (ms: number) => {
  const t = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

type Over = { winner: Seat; reason: string; detail?: { cells?: number[]; possible?: number[] | null } };

function describe(mv: PathMove): string {
  switch (mv.t) {
    case 'cut': return `${mv.card + 1}번 카드를 뺌`;
    case 'pick': return `${mv.card + 1}번 카드로 시작`;
    case 'tile': return `${mv.cells.map((c) => cellName(c[0])).join(', ')}에 길${mv.num ? ` · ${slotName(mv.num.s)}에 숫자 ${mv.num.v}` : ''}`;
    case 'call': return '"막혔다!" 선언';
    case 'prove': return '길 증명 성공';
    case 'concede': return '막힘 인정';
  }
}

export function OetonggilGame({ m, onRematch }: { m: Match; onRematch?: () => void }) {
  const s = m.view(m.humanToAct[0] ?? m.humans[0] ?? 0) as PathState;
  const name = m.name;
  const me = m.humanToAct[0];
  const myTurn = me !== undefined && !s.over;
  const over = s.over as Over | null;
  const [sel, setSel] = useState(5);
  const [pend, setPend] = useState<Placement[]>([]);
  const [slot, setSlot] = useState<number | null>(null);
  const [num, setNum] = useState<{ s: number; v: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [left, setLeft] = useState(PROOF_MS);

  const reset = () => { setPend([]); setSlot(null); setNum(null); };
  // 상대가 두거나 단계가 바뀌면 고르던 것을 비웁니다
  useEffect(() => { reset(); setMsg(''); }, [s.log.length, s.phase]);

  // 한 기기 대국의 길 증명 3분 (온라인은 서버 시계가 지킵니다)
  const proving = myTurn && s.phase === 'proof';
  useEffect(() => {
    if (!proving || m.online || m.replay) return;
    const t0 = Date.now();
    setLeft(PROOF_MS);
    const t = setInterval(() => {
      const l = PROOF_MS - (Date.now() - t0);
      setLeft(l);
      if (l <= 0) { clearInterval(t); m.act(me!, { t: 'concede' }); }
    }, 250);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [proving, s.log.length]);

  // 누가 놓은 타일인지 (시작 카드 타일은 검은 펜)
  const owner = useMemo(() => {
    const o: (Seat | null)[] = Array(CELLS).fill(null);
    for (const e of s.log) if (e.move.t === 'tile' || e.move.t === 'prove') for (const [i] of e.move.cells) o[i] = e.seat;
    return o;
  }, [s.log]);
  const lastCells = useMemo(() => {
    const e = s.log[s.log.length - 1];
    return new Set(e && (e.move.t === 'tile' || e.move.t === 'prove') ? e.move.cells.map((c) => c[0]) : []);
  }, [s.log]);

  // 끝난 뒤: 완성된 길, 또는 증명 실패 때 실제로 있었던 길
  const won = new Set(over?.detail?.cells ?? []);
  const ghost = useMemo(() => {
    if (!over || s.card < 0 || !(over.reason === 'blocked' || (over.reason === 'timeout' && s.phase === 'proof'))) return null;
    if (over.detail && 'possible' in over.detail) return over.detail.possible ?? null;
    const r = possibleRoutes(s.card, s.tiles, s.nums)[0];
    return r ? Array.from(r.p) : null;
  }, [over, s.card, s.tiles, s.nums]);

  const K = s.card >= 0 ? CARDS[s.card] : null;
  const canEdit = myTurn && (s.phase === 'play' || s.phase === 'proof');

  const clickCell = (i: number) => {
    if (!canEdit || s.tiles[i]) return;
    setMsg('');
    const k = pend.findIndex((x) => x[0] === i);
    if (k >= 0) {
      const next = pend.slice();
      if (pend[k][1] === sel) next.splice(k, 1);
      else next[k] = [i, sel];
      setPend(next);
    } else {
      if (s.phase === 'play' && pend.length >= 3) { setMsg('길은 한 턴에 3개까지 놓을 수 있습니다.'); return; }
      setPend([...pend, [i, sel]]);
    }
  };
  const clickSlot = (q: number) => {
    if (!myTurn || s.phase !== 'play') return;
    if (s.nums[q]) { setMsg('이미 숫자가 놓인 칸입니다.'); return; }
    if (s.tokens[me!] < 1) { setMsg('남은 숫자권이 없습니다.'); return; }
    setMsg('');
    if (num?.s === q) { setNum(null); setSlot(null); return; }
    setSlot(q);
  };

  const send = (mv: PathMove) => {
    if (me === undefined) return;
    const bad = check(s, me, mv) as PathReason | null;
    if (bad) { setMsg(REASON_TEXT[bad]); return; }
    m.act(me, mv);
  };
  const commit = () => {
    if (!pend.length) { setMsg('길 타일을 1개 이상 놓아야 합니다. 숫자만 놓을 수는 없습니다.'); return; }
    send({ t: 'tile', cells: pend, ...(num ? { num } : {}) });
  };
  const prove = () => {
    if (me === undefined) return;
    const bad = check(s, me, { t: 'prove', cells: pend }) as PathReason | null;
    if (bad) { setMsg(REASON_TEXT[bad]); return; }
    // 완성인지는 엔진이 판정합니다. 아니면 그대로 두고 다시 고칠 수 있습니다
    const t = s.tiles.slice();
    pend.forEach(([i, p]) => (t[i] = p));
    if (!possibleRoutes(s.card, t, s.nums).some((r) => r.cells.every((i) => t[i]))) { setMsg(REASON_TEXT.proof); return; }
    m.act(me, { t: 'prove', cells: pend });
  };

  // 키보드: 1~6 길 모양, Enter 놓기, Esc 취소
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!canEdit || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (/^[1-6]$/.test(e.key)) setSel(PALETTE[Number(e.key) - 1]);
      else if (e.key === 'Escape') reset();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ----- 상태 문구 -----
  let status: string, sub: string;
  const caller = s.caller;
  if (over) {
    status = `${name(over.winner)} 승리`;
    const loser = name(over.winner === 0 ? 1 : 0);
    sub = {
      build: '길을 완성했습니다.',
      proved: `"막혔다!" 선언이 틀렸습니다. ${name(over.winner)} 쪽이 길을 증명했습니다.`,
      blocked: ghost ? `${loser} 쪽이 증명하지 못했습니다. 사실은 흐리게 보이는 길로 완성할 수 있었습니다.` : '"막혔다!" 선언이 맞았습니다. 완성할 수 있는 길이 없습니다.',
      timeout: caller !== null && s.phase === 'proof' ? `증명 시간 3분이 지났습니다.${ghost ? ' 흐리게 보이는 길로 완성할 수 있었습니다.' : ''}` : `${loser} 쪽의 시간이 다 되었습니다.`,
      resign: `${loser} 쪽이 기권했습니다.`,
    }[over.reason] ?? '';
  } else if (s.phase === 'draft') {
    const step = s.cut === null ? '뺄 카드 1장' : '남은 2장 중 시작할 카드';
    status = `${name(s.turn)} 차례 · ${step} 고르기`;
    sub = myTurn ? (s.cut === null ? '선공이 펼친 3장 중 1장을 뺍니다. 그다음 후공이 남은 2장 중 1장을 고릅니다.' : '고른 카드가 이번 판의 시작 배치가 됩니다.') : m.waiting;
  } else if (s.phase === 'proof') {
    status = `${name(caller!)}: "막혔다!"`;
    sub = myTurn
      ? `${m.online ? '3분' : `남은 시간 ${clockText(left)}`} 안에 빈칸에 타일을 더해 완성된 길을 보여 주세요. 개수 제한이 없고 자유롭게 바꿀 수 있습니다.`
      : `${name(s.turn)} 쪽이 3분 안에 길을 증명해야 합니다. 못 하면 ${name(caller!)} 쪽이 이깁니다.`;
  } else {
    status = `${name(s.turn)} 차례`;
    sub = myTurn
      ? s.tiles.every((x) => x) ? '빈칸이 없는데 길이 완성되지 않았습니다. "막혔다!"를 선언해야 합니다.' : '길 타일을 한 줄로 1~3개 놓고, 원하면 숫자를 1개 놓습니다. 길을 완성할 수 없어 보이면 "막혔다!"를 선언하세요.'
      : m.waiting;
  }

  // ----- 판 -----
  const io = (i: number, d: number) => {
    if (!K) return <span className="ow-io" />;
    const isIn = K.in[0] === i && K.in[1] === d, isOut = K.out[0] === i && K.out[1] === d;
    return <span className="ow-io">{isIn ? <b className="entry" aria-label="입구">입</b> : isOut ? <b className="exit" aria-label="출구">출</b> : null}</span>;
  };
  const numCell = (q: number) => {
    const v = s.nums[q] || (num?.s === q ? num.v : 0);
    const cls = ['ow-num', v ? 'on' : '', num?.s === q || slot === q ? 'pend' : '', myTurn && s.phase === 'play' && !s.nums[q] ? 'live' : ''].filter(Boolean).join(' ');
    return (
      <button key={`n${q}`} className={cls} onClick={() => clickSlot(q)} aria-label={`${slotName(q)} 숫자 칸 ${v ? `숫자 ${v}` : '비어 있음'}`}>
        {v || ''}
      </button>
    );
  };
  const cells: ReactNode[] = [<span key="c0" />];
  for (let c = 0; c < N; c++) cells.push(numCell(N + c));
  cells.push(<span key="c1" />, <span key="c2" />);
  cells.push(<span key="t0" />);
  for (let c = 0; c < N; c++) cells.push(<span key={`ti${c}`}>{io(c, 0)}</span>);
  cells.push(<span key="t1" />, <span key="t2" />);
  for (let r = 0; r < N; r++) {
    cells.push(<span key={`l${r}`}>{io(r * N, 3)}</span>);
    for (let c = 0; c < N; c++) {
      const i = r * N + c;
      const pp = pend.find((x) => x[0] === i)?.[1];
      const t = s.tiles[i];
      const g = !t && ghost?.[i];
      const cls = ['ow-cell', pp ? 'pend' : '', lastCells.has(i) && !over ? 'last' : '', won.has(i) ? 'w' : '', canEdit && !t ? 'live' : ''].filter(Boolean).join(' ');
      const ink = owner[i] === null ? 'fixed' : `p${owner[i]}`;
      cells.push(
        <button key={i} className={cls} onClick={() => clickCell(i)} aria-label={`${cellName(i)} ${t ? `${PIECE_NAME[t]} 길` : pp ? `${PIECE_NAME[pp]} 길(놓는 중)` : '빈칸'}`}>
          {t ? <Piece p={t} cls={ink} /> : pp ? <Piece p={pp} cls={`p${me ?? 0} ghosty`} /> : g ? <Piece p={g} cls="ghost" /> : null}
        </button>,
      );
    }
    cells.push(<span key={`r${r}`}>{io(r * N + N - 1, 1)}</span>);
    cells.push(numCell(r));
  }
  cells.push(<span key="b0" />);
  for (let c = 0; c < N; c++) cells.push(<span key={`bi${c}`}>{io(30 + c, 2)}</span>);
  cells.push(<span key="b1" />, <span key="b2" />);

  return (
    <div className="game ow">
      {s.phase === 'draft' && !over ? (
        <div className="ow-draft">
          {s.offer.map((c) => {
            const out = s.cut === c;
            const can = myTurn && !out;
            return (
              <button key={c} className={out ? 'x' : ''} disabled={!can} onClick={() => send(s.cut === null ? { t: 'cut', card: c } : { t: 'pick', card: c })}>
                <span>{c + 1}번{out ? ' (뺀 카드)' : ''}</span>
                <CardPreview K={CARDS[c]} />
                <small>최소 {CARDS[c].min}개로 완성</small>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="ow-board-wrap">
          <div className="ow-board" role="grid" aria-label="외통길 판">{cells}</div>
          <p className="ow-key"><b className="entry">입</b> 입구 <b className="exit">출</b> 출구 {K && <span>· 시작 카드 {s.card + 1}번</span>}</p>
        </div>
      )}

      <aside className="side">
        <div className="who">
          {([0, 1] as Seat[]).map((p) => (
            <div key={p} className={`p${p} ${!over && s.turn === p ? 'on' : ''}`}>
              <span className="nm">{name(p)}</span>
              <small>{s.first === p ? '선공' : '후공'}{over?.winner === p ? ' · 승리' : ''}</small>
              <small>남은 숫자권 {s.tokens[p]}개</small>
            </div>
          ))}
        </div>
        <div>
          <p className="status">{status}</p>
          <p className="sub">{sub}</p>
        </div>
        {canEdit && (
          <>
            <div>
              <h2>놓을 길 모양</h2>
              <div className="ow-pal">
                {PALETTE.map((p, k) => (
                  <button key={p} aria-pressed={sel === p} onClick={() => setSel(p)} aria-label={`${PIECE_NAME[p]} 길 (${k + 1})`} title={`${k + 1}`}>
                    <Piece p={p} />
                  </button>
                ))}
              </div>
            </div>
            {slot !== null && s.phase === 'play' && (
              <div>
                <h2>{slotName(slot)}에 놓을 숫자</h2>
                <div className="ow-vals">
                  {[1, 2, 3, 4, 5, 6].map((v) => (
                    <button key={v} className={num?.s === slot && num.v === v ? 'on' : ''} onClick={() => { setNum({ s: slot, v }); setSlot(null); }}>{v}</button>
                  ))}
                </div>
              </div>
            )}
            <p className="msg">{msg}</p>
            {s.phase === 'play' ? (
              <div className="acts">
                <button disabled={!pend.length && !num && slot === null} onClick={reset}>선택 취소</button>
                <button className="danger" onClick={() => send({ t: 'call' })}>막혔다!</button>
                <button className="pri" disabled={!pend.length} onClick={commit}>
                  {pend.length ? `길 ${pend.length}개${num ? ` + 숫자 ${num.v}` : ''} 놓기` : '놓기'}
                </button>
              </div>
            ) : (
              <div className="acts">
                <button disabled={!pend.length} onClick={reset}>모두 지우기</button>
                <button onClick={() => send({ t: 'concede' })}>막힘 인정</button>
                <button className="pri" disabled={!pend.length} onClick={prove}>증명 완료</button>
              </div>
            )}
          </>
        )}
        {s.phase === 'draft' && myTurn && <p className="msg">{msg}</p>}
        {over && onRematch && (
          <div className="acts">
            <button className="pri" onClick={onRematch}>다시 하기</button>
          </div>
        )}
        <h2>수순</h2>
        <ol className="log">
          {s.log.map((e, n) => (
            <li key={n}>
              <b>{n + 1}</b>
              <span className={`p${e.seat}`}>{name(e.seat)} · {describe(e.move)}</span>
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
