import { useEffect, useState } from 'react';
import type { Seat } from '../../core/game.js';
import {
  oneTwoThreePoker, view, legalMoves, valueOf, key, BET_CAP, ROUNDS, REASON_TEXT,
  type Combo, type PokerMove, type PokerReason, type PokerState, type RoundRecord, type GameRecord,
} from '../../games/one-two-three-poker/engine.js';
import { seatName, useMatch, type MatchSetup } from '../match.js';
import { sfx } from '../sound.js';

const PLACES = ['백', '십', '일'];
const fmt = (c: Combo | null) => (c ? c.join('') : '?');
const said = (d: number[] | null) => (d ? `${d.join(', ')}을(를) 썼어` : '');
const GAME_WHY: Record<GameRecord['reason'], string> = { chips: '칩이 더 많음', bankrupt: '상대 파산', tiebreak: '연장전 승리', draw: '무승부' };

export function PokerGame({ setup, onRematch }: { setup: MatchSetup<unknown>; onRematch: () => void }) {
  const m = useMatch(oneTwoThreePoker, setup);
  const s = m.state as PokerState;
  const humans = setup.seats.map((x, i) => (x.kind === 'human' ? i : -1)).filter((i) => i >= 0) as Seat[];
  const [viewer, setViewer] = useState<Seat>(humans[0]);
  const [seenGames, setSeenGames] = useState(0);
  const name = (p: Seat) => seatName(setup.seats, p);

  // 같은 기기 2인: 차례가 바뀌면 화면을 넘겨주기 전에 가립니다.
  const target = m.humanToAct[0] ?? viewer;
  const handoff = humans.length === 2 && !s.over && target !== viewer;
  const v = view(s, viewer);
  const opp: Seat = viewer === 0 ? 1 : 0;
  const myTurn = m.humanToAct.includes(viewer);
  const moves = myTurn ? legalMoves(s, viewer) : [];
  const newGame = v.games.length > seenGames ? v.games[seenGames] : null;

  // 효과음: 카드 내기, 베팅, 라운드 종료, 대국 종료
  const roundsDone = s.games.reduce((n, g) => n + g.rounds.length, 0) + s.rounds.length;
  useEffect(() => {
    const last = m.moves[m.moves.length - 1]?.move as PokerMove | undefined;
    if (!last) return;
    if (s.over) return sfx.end(s.over.winner === null || setup.seats[s.over.winner]?.kind === 'human');
    ({ submit: sfx.card, raise: sfx.chips, call: sfx.chips, check: sfx.tap, fold: sfx.card })[last.type]();
  }, [m.moves.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (roundsDone > 0 && !s.over) setTimeout(sfx.bell, 250);
  }, [roundsDone]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="game poker">
      <section className="table">
        <div className="score">
          <span>{v.bestOf === 3 ? `3판 2선승 · ${v.gameNo}판째` : '한 판'}</span>
          {v.bestOf === 3 && <span>승수 {name(0)} {v.wins[0]} : {v.wins[1]} {name(1)}</span>}
          <span>{v.phase === 'tiebreak' ? '연장전' : `${v.round} / ${ROUNDS} 라운드 · 기본 베팅 ${v.base}`}</span>
        </div>

        <div className="seats">
          {([opp, viewer] as Seat[]).map((p) => (
            <div key={p} className={`seat p${p} ${v.toAct.includes(p) ? 'on' : ''}`}>
              <span className="nm">{name(p)}{v.roundFirst === p && v.phase !== 'tiebreak' ? ' · 선' : ''}</span>
              <span className="chips">칩 {v.chips[p]}</span>
              <span className="bet">이번 라운드 {v.bets[p]}</span>
              <span className="said">{v.declared[p] ? `“${said(v.declared[p])}”` : v.submitted[p] ? '제출함' : v.phase !== 'bet' ? '고르는 중' : ''}</span>
            </div>
          ))}
          <div className="pot">중앙 칩 {v.pot}</div>
        </div>

        <LastRound v={v} name={name} viewer={viewer} />

        {s.over ? (
          <div className="banner">
            <p className="status">{s.over.winner === null ? '무승부' : `${name(s.over.winner)} 최종 승리`}</p>
            <div className="acts"><button className="pri" onClick={onRematch}>다시 하기</button></div>
          </div>
        ) : handoff ? null : myTurn ? (
          v.phase === 'bet' ? <Betting v={v} moves={moves} act={(mv) => m.act(viewer, mv)} /> : <Submit v={v} moves={moves} act={(mv) => m.act(viewer, mv)} />
        ) : (
          <p className="sub wait">{m.botThinking ? '봇이 생각하는 중입니다…' : '상대를 기다리는 중입니다…'}</p>
        )}
      </section>

      <aside className="side">
        <h2>기록지 · {name(viewer)}</h2>
        <RecordSheet rounds={v.rounds} viewer={viewer} name={name} />
      </aside>

      {handoff && (
        <div className="cover">
          <div className="dl">
            <h2>{name(target)} 차례입니다</h2>
            <p>화면을 {name(target)}에게 넘겨주세요. 상대의 카드가 보이지 않도록 가려 두었습니다.</p>
            <div className="acts"><button className="pri" onClick={() => setViewer(target)}>{name(target)}입니다, 보기</button></div>
          </div>
        </div>
      )}
      {newGame && !handoff && (
        <div className="cover">
          <div className="dl">
            <h2>{seenGames + 1}판 종료 · {newGame.winner === null ? '무승부' : `${name(newGame.winner)} 승리`}</h2>
            <p>{GAME_WHY[newGame.reason]} · 칩 {name(0)} {newGame.chips[0]} : {newGame.chips[1]} {name(1)}</p>
            {newGame.tiebreak && <p>연장전: {fmt(newGame.tiebreak.combos[0])} 대 {fmt(newGame.tiebreak.combos[1])}</p>}
            <div className="acts"><button className="pri" onClick={() => setSeenGames(seenGames + 1)}>확인</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

function Submit({ v, moves, act }: { v: ReturnType<typeof view>; moves: PokerMove[]; act: (m: PokerMove) => string | null }) {
  const [pick, setPick] = useState<(number | null)[]>([null, null, null]);
  const [msg, setMsg] = useState('');
  const legal = new Set(moves.map((m) => (m.type === 'submit' ? key(m.combo) : '')));
  const done = pick.every((d) => d !== null);
  const combo = pick as Combo;
  const ok = done && legal.has(key(combo));
  const why = !done ? '' : combo[0] + combo[1] + combo[2] === 0 ? REASON_TEXT.zero : v.myUsedCombos?.includes(key(combo)) ? REASON_TEXT.used : '';

  return (
    <div className="submit">
      <p className="status">{v.phase === 'tiebreak' ? '연장전: 세 자리 숫자를 하나 만드세요' : '카드 제출: 자리마다 한 장씩 고르세요'}</p>
      <div className="places">
        {PLACES.map((label, pos) => (
          <div key={pos} className="place">
            <span>{label}의 자리</span>
            <div className="digits">
              {[0, 1, 2, 3].map((d) => (
                <button key={d} className={pick[pos] === d ? 'on' : ''} disabled={!v.myHand![pos][d]} onClick={() => { const p = [...pick]; p[pos] = d; setPick(p); setMsg(''); }}>
                  {d}<small>{v.myHand![pos][d]}장</small>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="preview">{done ? valueOf(combo).toString().padStart(3, '0') : '___'}</p>
      <p className="msg">{msg || why}</p>
      <div className="acts">
        <button className="pri" disabled={!ok} onClick={() => { const r = act({ type: 'submit', combo: [...combo] as Combo }); if (r) setMsg(REASON_TEXT[r as PokerReason]); else setPick([null, null, null]); }}>
          뒷면으로 내기
        </button>
      </div>
    </div>
  );
}

function Betting({ v, moves, act }: { v: ReturnType<typeof view>; moves: PokerMove[]; act: (m: PokerMove) => string | null }) {
  const raises = moves.filter((m): m is { type: 'raise'; to: number } => m.type === 'raise').map((m) => m.to);
  const [to, setTo] = useState(raises[0] ?? 0);
  const me = v.seat!;
  const opp = me === 0 ? 1 : 0;
  const facing = v.bets[opp] > v.bets[me];
  const has = (t: PokerMove['type']) => moves.some((m) => m.type === t);
  const value = Math.min(Math.max(to, raises[0] ?? 0), raises[raises.length - 1] ?? 0);

  return (
    <div className="betting">
      <p className="status">베팅 · 내 숫자 {fmt(v.myCombo)}</p>
      <p className="sub">{facing ? `상대가 ${v.bets[opp]}개까지 걸었습니다. 콜하려면 ${v.bets[opp] - v.bets[me]}개가 더 필요합니다.` : '추가 베팅이 없습니다.'} 한 라운드 상한은 {BET_CAP}개입니다.</p>
      <div className="acts">
        {has('check') && <button onClick={() => act({ type: 'check' })}>체크</button>}
        {has('call') && <button onClick={() => act({ type: 'call' })}>콜</button>}
        {has('fold') && <button onClick={() => act({ type: 'fold' })}>폴드</button>}
      </div>
      {raises.length > 0 && (
        <div className="raise">
          <label>
            총 베팅을 <strong>{value}</strong>개로
            <input type="range" min={raises[0]} max={raises[raises.length - 1]} value={value} onChange={(e) => setTo(Number(e.target.value))} />
          </label>
          <button className="pri" onClick={() => act({ type: 'raise', to: value })}>{facing ? '레이즈' : '베팅'} (+{value - v.bets[me]})</button>
        </div>
      )}
    </div>
  );
}

function LastRound({ v, name, viewer }: { v: ReturnType<typeof view>; name: (p: Seat) => string; viewer: Seat }) {
  const r: RoundRecord | undefined = v.rounds[v.rounds.length - 1];
  if (!r || v.phase !== 'submit' || v.submitted[viewer]) return null;
  const who = r.winner === null ? '무승부' : `${name(r.winner)} 승리`;
  let text: string;
  if (r.how === 'showdown') text = `${r.round}라운드 승부: ${name(0)} ${fmt(r.combos[0])} 대 ${name(1)} ${fmt(r.combos[1])} → ${who} (중앙 칩 ${r.bets[0] + r.bets[1]})`;
  else if (r.how === 'fold') text = `${r.round}라운드: ${name(r.folder!)} 폴드 → ${who}${r.combos[viewer] ? ` · 내 숫자 ${fmt(r.combos[viewer])}` : ''}`;
  else text = `${r.round}라운드: 낼 수 있는 조합이 없어 ${who}`;
  return <p className="last-round">{text}</p>;
}

function RecordSheet({ rounds, viewer, name }: { rounds: RoundRecord[]; viewer: Seat; name: (p: Seat) => string }) {
  const opp: Seat = viewer === 0 ? 1 : 0;
  return (
    <table className="sheet">
      <thead>
        <tr><th>R</th><th>기본</th><th>내 숫자</th><th>상대의 말</th><th>공개된 상대</th><th>결과</th><th>내 칩</th></tr>
      </thead>
      <tbody>
        {rounds.map((r) => (
          <tr key={r.round}>
            <td>{r.round}</td>
            <td>{r.base}</td>
            <td>{fmt(r.combos[viewer])}</td>
            <td>{r.declared[opp]?.join(', ') ?? '–'}</td>
            <td>{r.shown ? fmt(r.combos[opp]) : r.how === 'fold' ? '폴드' : '–'}</td>
            <td>{r.winner === null ? '무' : r.winner === viewer ? '승' : '패'}{r.how === 'fold' ? `(${name(r.folder!)} 폴드)` : ''}</td>
            <td>{r.chipsAfter[viewer]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
