/**
 * 화면이 대국을 다루는 공통 약속(Match).
 * - 한 기기 대국(같은 기기 2인, 봇 대전): useLocalMatch가 엔진을 브라우저에서 직접 돌립니다.
 * - 온라인 대국: online/useOnlineMatch가 서버에서 받은 내 시점(view)만 다룹니다.
 * 게임 화면은 어느 쪽인지 몰라도 되도록 view·legal·act만 씁니다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mulberry32, type BotLevel, type Seat } from '../core/game.js';
import type { AnyGame } from '../games/index.js';

export type { AnyGame };
export type SeatKind = { kind: 'human' } | { kind: 'bot'; level: BotLevel };

export interface MatchSetup<Config> {
  config: Config;
  seats: SeatKind[];
  seed: number;
}

export interface Match {
  /** seat가 볼 수 있는 화면용 상태 (온라인에서는 내 좌석 것만 있습니다) */
  view: (seat: Seat) => unknown;
  /** seat가 지금 둘 수 있는 수 */
  legal: (seat: Seat) => unknown[];
  /** 수를 둡니다 */
  act: (seat: Seat, move: unknown) => void;
  /** 이 기기에서 조작하는 좌석 */
  humans: Seat[];
  /** 지금 행동할 좌석 중 이 기기에서 조작하는 좌석 */
  humanToAct: Seat[];
  /** 상대 차례일 때 보여 줄 말 */
  waiting: string;
  name: (seat: Seat) => string;
  /** 서버에 보내는 중 */
  busy?: boolean;
  online?: boolean;
  /** 다시보기 중 (조작 없음) */
  replay?: boolean;
}

const BOT_DELAY_MS = 450;

export function useLocalMatch(def: AnyGame, setup: MatchSetup<unknown>): Match & { over: boolean; frames: () => unknown[] } {
  const rng = useMemo(() => mulberry32(setup.seed ^ 0x5bd1e995), [setup.seed]);
  const [state, setState] = useState(() => def.init(setup.config, mulberry32(setup.seed)));
  const stateRef = useRef(state);
  stateRef.current = state;
  // 다시보기용: 한 수마다 상태를 남깁니다
  const history = useRef<unknown[]>([state]);

  const act = useCallback(
    (seat: Seat, move: unknown) => {
      const r = def.play(stateRef.current, seat, move);
      if (!r.ok) return;
      stateRef.current = r.state;
      history.current.push(r.state);
      setState(r.state);
    },
    [def],
  );

  const toAct: Seat[] = def.toAct(state);
  const botSeat = toAct.find((s) => setup.seats[s]?.kind === 'bot');
  const humans = setup.seats.map((x, i) => (x.kind === 'human' ? i : -1)).filter((i) => i >= 0);

  useEffect(() => {
    if (botSeat === undefined || !def.bot) return;
    const seat = botSeat;
    const level = (setup.seats[seat] as { level: BotLevel }).level;
    const t = setTimeout(() => {
      const m = def.bot!(stateRef.current, seat, level, rng);
      if (m) act(seat, m);
    }, BOT_DELAY_MS);
    return () => clearTimeout(t);
  }, [state, botSeat, def, setup.seats, rng, act]);

  return {
    view: (seat) => def.view(state, seat),
    legal: (seat) => def.legalMoves(state, seat),
    act,
    humans,
    humanToAct: toAct.filter((s) => setup.seats[s]?.kind === 'human'),
    waiting: botSeat !== undefined ? '봇이 생각하는 중입니다…' : '상대를 기다리는 중입니다…',
    name: (seat) => seatName(setup.seats, seat),
    over: def.result(state) !== null,
    frames: () => {
      // 같은 기기 여럿은 0번(파랑) 시점, 봇 대전은 내 시점으로 봅니다
      const me = (humans[0] ?? 0) as Seat;
      return history.current.map((st) => def.view(st, me));
    },
  } as Match & { over: boolean; frames: () => unknown[] };
}

/** 좌석 색 이름 (같은 기기 여럿) */
export const SEAT_COLORS = ['파랑', '빨강', '초록', '노랑'];
/** 3인 이상 봇 대전의 봇 이름 */
const BOT_NAMES = ['여우', '곰', '부엉이'];

export function seatName(seats: SeatKind[], seat: Seat): string {
  const humans = seats.filter((s) => s.kind === 'human').length;
  if (humans === 1) {
    if (seats[seat].kind === 'human') return '나';
    if (seats.length === 2) return '봇';
    const k = seats.slice(0, seat).filter((s) => s.kind === 'bot').length;
    return `${BOT_NAMES[k] ?? '봇'} 봇`;
  }
  return SEAT_COLORS[seat] ?? `${seat + 1}번`;
}
