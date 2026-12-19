/**
 * 튜토리얼: 규칙 설명을 읽고, 실제 판에서 직접 두어 보며 익힙니다.
 * 규칙 문장은 각 게임의 규칙서(rules.ts)에서 가져옵니다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mulberry32, type BotLevel, type Seat } from '../../core/game.js';
import type { SudokuState } from '../../games/sudoku-duel/engine.js';
import type { Match } from '../match.js';
import type { GameEntry } from '../registry.js';
import { chokeWin, lineWin } from './sudokuPuzzles.js';
import { blockPuzzle, finishPuzzle } from './oetonggilPuzzles.js';
import type { PathState } from '../../games/oetonggil/engine.js';
import { pokerComeback, pokerTutor, trickComeback } from './endgames.js';

/** 튜토리얼 전용 상대: 정해 둔 방식으로 둡니다 */
type TutorBot = (state: never, seat: Seat) => unknown;
type Opponent = BotLevel | TutorBot | null;

const winner = (s: unknown) => (s as { over: { winner: number | null } | null }).over?.winner;

/** 튜토리얼용 판: 정해 둔 상태에서 시작하고, 상대는 쉬운 봇이 둡니다 */
function useSandbox(game: GameEntry, make: () => unknown, bot: Opponent, key: string) {
  const def = game.def;
  const [cur, setCur] = useState(() => ({ key, state: make() as unknown, moves: 0 }));
  // 판이 바뀌면 그 자리에서 새 판으로 갈아 끼웁니다(이전 판 상태로 그리지 않게)
  let live = cur;
  if (cur.key !== key) { live = { key, state: make(), moves: 0 }; setCur(live); }
  const state = live.state;
  const moves = live.moves;
  const ref = useRef(state);
  ref.current = state;
  const rng = useMemo(() => mulberry32(Date.now() & 0xffff), [key]);
  const setState = (st: unknown, mv?: number) => setCur((c) => ({ key: c.key, state: st, moves: mv ?? c.moves }));

  const act = useCallback((seat: Seat, move: unknown) => {
    const r = def.play(ref.current, seat, move);
    if (!r.ok) return;
    ref.current = r.state;
    setCur((c) => ({ key: c.key, state: r.state, moves: c.moves + (seat === 0 ? 1 : 0) }));
  }, [def]);

  const toAct = state == null ? [] : def.toAct(state);
  // 내 좌석(0)이 아닌 차례는 모두 봇이 둡니다 (3인 이상 게임은 봇이 여럿)
  const botSeat = bot ? toAct.find((p) => p !== 0) : undefined;
  const botTurn = botSeat !== undefined;
  useEffect(() => {
    if (botSeat === undefined || (typeof bot !== 'function' && !def.bot)) return;
    const t = setTimeout(() => {
      const mv = typeof bot === 'function' ? bot(ref.current as never, botSeat) : def.bot!(ref.current, botSeat, bot!, rng);
      if (mv) act(botSeat, mv);
    }, 600);
    return () => clearTimeout(t);
  }, [state, botTurn, botSeat, def, bot, rng, act]);

  const m: Match = {
    view: (seat) => def.view(state, seat),
    legal: (seat) => def.legalMoves(state, seat),
    act,
    humans: [0],
    humanToAct: toAct.includes(0) ? [0] : [],
    waiting: bot ? '상대가 생각하는 중입니다…' : '',
    name: (seat) => (seat === 0 ? '나' : game.seatsFor({}) > 2 ? `${['여우', '곰', '부엉이'][seat - 1] ?? '상대'} 봇` : '상대'),
  };
  return { m, state, moves, reset: () => { const s = make(); ref.current = s; setState(s, 0); } };
}

interface Step {
  title: string;
  text: string;
  svg?: string;
  /** 직접 두는 단계: 어떤 판에서 시작하고 언제 통과하는지 */
  play?: { board: string; make: () => unknown; bot: Opponent; done: (state: unknown, myMoves: number) => boolean; fail?: (state: unknown) => boolean; goal: string };
}

const sudokuOver = (s: unknown) => (s as SudokuState).over;

function sudokuSteps(game: GameEntry): Step[] {
  const card = (n: number) => game.rules.cards[n];
  const empty = () => game.def.init(game.makeConfig(0, {}), mulberry32(1));
  return [
    { title: card(0).title, text: card(0).text, svg: card(0).svg },
    { title: card(1).title, text: `${card(1).text} 빈 판의 아무 칸이나 고르고 숫자를 골라 '두기'를 누르세요.`, play: { board: 'free', make: empty, bot: 'easy', goal: '첫 수 두기', done: (_s, n) => n >= 1 } },
    { title: card(2).title, text: `${card(2).text} 상대가 둔 숫자를 보고, 형광펜이 칠해진 구역에 두어 보세요.`, play: { board: 'free', make: empty, bot: 'easy', goal: '행선지 구역에 한 수 더 두기', done: (_s, n) => n >= 2 } },
    { title: card(3).title, text: card(3).text, svg: card(3).svg },
    { title: card(4).title, text: `${card(4).text} 오른쪽 '나' 칸에 지금 못 쓰는 숫자가 보입니다. 두 수 더 두면서 확인해 보세요.`, play: { board: 'free', make: empty, bot: 'easy', goal: '두 수 더 두기', done: (_s, n) => n >= 4 } },
    { title: `연습 문제: ${card(5).title}`, text: `${card(5).text} 상대가 2를 적어서 이번에는 2번 구역에 두어야 합니다. 맨 윗줄을 완성해서 이겨 보세요.`, play: { board: 'line', make: lineWin, bot: null, goal: '줄을 완성해서 이기기', done: (s) => (sudokuOver(s) as { winner: number } | null)?.winner === 0, fail: (s) => !sudokuOver(s) && (s as SudokuState).turn === 1 } },
    { title: `연습 문제: ${card(6).title}`, text: `${card(6).text} 지금은 7번 구역에 두어야 합니다. 6번 구역을 잘 보고, 상대를 그 구역으로 보내 질식시켜 보세요.`, play: { board: 'choke', make: chokeWin, bot: null, goal: '상대를 질식시켜 이기기', done: (s) => (sudokuOver(s) as { winner: number; reason: string } | null)?.reason === 'choke' && (sudokuOver(s) as { winner: number }).winner === 0, fail: (s) => !sudokuOver(s) && (s as SudokuState).turn === 1 } },
    { title: '승리했습니다!', svg: card(7).svg, text: `줄 완성과 질식, 두 가지 방법으로 모두 이겼습니다. ${card(7).title}: ${card(7).text} 이제 봇과 한 판 두어 보거나, 로비에서 다른 사람과 대국해 보세요.` },
  ];
}

function pokerSteps(game: GameEntry): Step[] {
  const sm = game.rules.summary;
  const make = () => game.def.init(game.makeConfig(0, { bestOf: '1' }), mulberry32(Date.now() & 0xffff));
  const rounds = (s: unknown) => (s as { rounds: unknown[] }).rounds?.length ?? 0;
  const tutor = pokerTutor as TutorBot;
  return [
    { title: '준비', text: sm[0] },
    { title: '카드 내기', text: `${sm[1]} ${sm[2]} 판에서 자리마다 카드를 한 장씩 골라 '뒷면으로 내기'를 눌러 보세요. 베팅 차례가 오면 체크나 콜을 눌러도 됩니다.`, play: { board: 'poker', make, bot: tutor, goal: '첫 라운드 끝내기', done: (s) => rounds(s) >= 1 } },
    { title: '공개와 베팅', text: `${sm[3]} ${sm[4]} ${sm[5]} 높은 조합을 냈다면 베팅을 올려 칩을 더 가져와 보세요.`, play: { board: 'poker', make, bot: tutor, goal: '두 라운드 더 끝내기', done: (s) => rounds(s) >= 3 } },
    { title: '승리 조건', text: sm[6] },
    {
      title: '연습 문제: 마지막 라운드 역전',
      text: '마지막 10라운드, 칩이 28 대 32로 뒤져 있습니다. 기록지를 보면 상대는 백의 자리 1·2·3을 모두 써서 0만 남았고, 나는 백의 자리 3이 남아 있습니다. 백의 자리 3으로 승부해서 역전해 보세요. 베팅을 올리면 더 크게 이깁니다.',
      play: { board: 'poker-final', make: pokerComeback, bot: tutor, goal: '마지막 라운드를 이겨서 판 승리하기', done: (s) => winner(s) === 0, fail: (s) => winner(s) != null && winner(s) !== 0 },
    },
    { title: '승리했습니다!', text: '역전승입니다. 실제 대국에서는 상대가 이렇게 쉽게 져 주지 않습니다. 기록지로 상대가 쓴 카드를 세어 보면 남은 카드를 짐작할 수 있습니다. 이제 봇과 한 판 두어 보거나, 로비에서 다른 사람과 대국해 보세요.' },
  ];
}

function trickSteps(game: GameEntry): Step[] {
  const card = (n: number) => game.rules.cards[n];
  const make = () => game.def.init(game.makeConfig(0, { players: '4' }), mulberry32(Date.now() & 0xffff));
  const tricks = (s: unknown) => (s as { log: unknown[] }).log?.length ?? 0;
  return [
    { title: card(0).title, text: card(0).text, svg: card(0).svg },
    { title: card(1).title, text: card(1).text, svg: card(1).svg },
    { title: card(2).title, text: `${card(2).text} 이번 트릭은 내가 선입니다. 손패에서 카드를 한 장 내 보세요. 낼 수 없는 카드는 눌리지 않습니다.`, play: { board: 'trick', make, bot: 'easy', goal: '첫 트릭 끝내기', done: (s) => tricks(s) >= 1 } },
    { title: card(3).title, text: `${card(3).text} 가운데 숫자 개수를 보면서 가장 많은 숫자에 붙어 보세요.`, play: { board: 'trick', make, bot: 'easy', goal: '트릭 두 번 더 끝내기', done: (s) => tricks(s) >= 3 } },
    { title: card(4).title, text: card(4).text, svg: card(4).svg },
    { title: card(5).title, text: card(5).text, svg: card(5).svg },
    { title: card(6).title, text: card(6).text, svg: card(6).svg },
    {
      title: '연습 문제: 마지막 트릭 역전',
      text: '3라운드라 점수가 2배이고, 남은 트릭은 둘입니다. 나는 27점, 1등은 37점입니다. 테이블에 14·04·34가 나와 4가 셋입니다. 내 손의 00을 내면 0도 셋이 되어 동률이 되고, 가장 작은 카드가 혼자 4점의 2배인 8점을 얻습니다. 동률을 만들어 역전해 보세요.',
      play: { board: 'trick-final', make: trickComeback, bot: 'easy', goal: '동률을 만들어 1등으로 끝내기', done: (s) => winner(s) === 0, fail: (s) => (s as { over: unknown }).over != null && winner(s) !== 0 },
    },
    { title: '승리했습니다!', text: '동률 한 번으로 10점 차를 뒤집었습니다. 실제 대국에서는 다수에 붙어 점수를 쌓을지, 동률로 판을 깰지 매 트릭 고르게 됩니다. 이제 봇과 한 판 해 보거나, 로비에서 다른 사람들과 대국해 보세요.' },
  ];
}

function oetonggilSteps(game: GameEntry): Step[] {
  const card = (n: number) => game.rules.cards[n];
  const won = (s: unknown) => (s as PathState).over?.winner === 0;
  const make = () => game.def.init(game.makeConfig(0, {}), mulberry32(Date.now() & 0xffff));
  return [
    { title: card(0).title, text: card(0).text, svg: card(0).svg },
    { title: card(1).title, text: card(1).text, svg: card(1).svg },
    { title: card(2).title, text: `${card(2).text} 판 아래의 '놓을 길 모양'에서 모양을 고르고 빈칸을 눌러 놓은 뒤 '놓기'를 누르세요. 같은 모양으로 다시 누르면 빠지고, 다른 모양으로 누르면 바뀝니다.`, play: { board: 'free', make, bot: 'easy', goal: '길 타일을 놓아 한 턴 두기', done: (_s, n) => n >= 1 } },
    { title: card(3).title, text: `${card(3).text} 판 위쪽이나 오른쪽의 빈 숫자 칸을 누르면 숫자를 고를 수 있습니다. 이번 턴에는 길과 함께 숫자도 놓아 보세요.`, play: { board: 'free', make, bot: 'easy', goal: '길과 숫자를 함께 놓기', done: (s) => (s as PathState).tokens[0] < 3 } },
    { title: '연습 문제: 길 완성', text: '빈칸 세 개가 한 줄로 나란히 남았습니다. 흐름에 맞는 모양을 골라 한 번에 메워 길을 완성해 보세요.', play: { board: 'finish', make: finishPuzzle, bot: null, goal: '길을 완성해서 이기기', done: won, fail: (s) => !(s as PathState).over && (s as PathState).turn === 1 } },
    { title: `연습 문제: ${card(4).title}`, text: `${card(4).text} 상대가 방금 숫자를 놓아 이 판은 더는 완성할 수 없게 되었습니다. 숫자가 놓인 줄의 타일 수를 세어 보고 "막혔다!"를 선언해 보세요.`, play: { board: 'block', make: blockPuzzle, bot: 'easy', goal: '"막혔다!"를 선언해서 이기기', done: won, fail: (s) => !(s as PathState).over && (s as PathState).log.some((e) => e.seat === 0 && e.move.t === 'tile') } },
    { title: card(5).title, svg: card(5).svg, text: `${card(5).text} 이제 봇과 한 판 두어 보거나, 로비에서 다른 사람과 대국해 보세요.` },
  ];
}

export function Tutorial({ game, onBot, onClose }: { game: GameEntry; onBot: () => void; onClose: () => void }) {
  const steps = useMemo(() => (game.id === 'sudoku-duel' ? sudokuSteps(game) : game.id === 'number-trick' ? trickSteps(game) : game.id === 'oetonggil' ? oetonggilSteps(game) : pokerSteps(game)), [game]);
  const [i, setI] = useState(0);
  const step = steps[i];
  // 같은 판(board)을 쓰는 단계끼리는 이어서 둡니다. 설명만 있는 단계에서도 앞 판을 그대로 둡니다
  const playStep = [...steps.slice(0, i + 1)].reverse().find((x) => x.play)?.play;
  const board = playStep?.board ?? 'none';
  const sb = useSandbox(game, playStep?.make ?? (() => null), playStep?.bot ?? null, board);
  const done = !step.play || step.play.done(sb.state, sb.moves);
  const failed = !!step.play && !done && !!step.play.fail?.(sb.state);
  const last = i === steps.length - 1;

  return (
    <section className="tutorial">
      <header className="tut-head">
        <p className="eyebrow">{game.name} 튜토리얼 · {i + 1} / {steps.length}</p>
        <ol className="tut-dots" aria-hidden="true">{steps.map((_, k) => <li key={k} className={k < i ? 'done' : k === i ? 'on' : ''} />)}</ol>
      </header>
      <div className={`tut-body ${step.play ? (game.id === 'sudoku-duel' || game.id === 'oetonggil' ? 'with-board' : 'stack') : ''}`}>
        <div className="tut-text">
          <h1>{step.title}</h1>
          <p>{step.text}</p>
          {!step.play && step.svg && <div className="tut-svg" dangerouslySetInnerHTML={{ __html: step.svg }} />}
          {step.play && (
            <p className={`tut-goal ${done ? 'ok' : failed ? 'bad' : ''}`}>
              {done ? '잘했습니다! 다음으로 넘어가세요.' : failed ? '아쉽습니다. 다시 해 보세요.' : `할 일: ${step.play.goal}`}
            </p>
          )}
          <div className="acts">
            <button onClick={i === 0 ? onClose : () => setI(i - 1)}>{i === 0 ? '나가기' : '이전'}</button>
            {step.play && (failed || step.play.fail) && <button onClick={sb.reset}>다시 하기</button>}
            {last ? (
              <>
                <button onClick={onClose}>로비로</button>
                <button className="pri" onClick={onBot}>봇과 한 판</button>
              </>
            ) : (
              <button className="pri" disabled={!done} onClick={() => setI(i + 1)}>다음</button>
            )}
          </div>
        </div>
        {step.play && <div className="tut-board"><game.Component key={board} m={sb.m} /></div>}
      </div>
    </section>
  );
}
