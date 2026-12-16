/**
 * 한 기기 안에서 대국을 진행하는 공통 컨트롤러 (같은 기기 2인, 봇 대전).
 * 온라인 대국에서는 이 자리를 서버가 대신하고, 화면은 view만 받습니다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mulberry32, type BotLevel, type GameDef, type RecordedMove, type Seat } from '../core/game.js';

export type SeatKind = { kind: 'human' } | { kind: 'bot'; level: BotLevel };

export interface MatchSetup<Config> {
  config: Config;
  seats: SeatKind[];
  seed: number;
}

// 어떤 게임이든 담을 수 있도록 넓게 받습니다.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = GameDef<any, any, any, any>;

export interface Match {
  state: unknown;
  moves: RecordedMove<unknown>[];
  /** 수를 둡니다. 반칙이면 이유 코드를 돌려줍니다 */
  act: (seat: Seat, move: unknown) => string | null;
  /** 지금 행동할 좌석 중 사람인 좌석 */
  humanToAct: Seat[];
  botThinking: boolean;
}

const BOT_DELAY_MS = 450;

export function useMatch(def: AnyGame, setup: MatchSetup<unknown>): Match {
  const rng = useMemo(() => mulberry32(setup.seed ^ 0x5bd1e995), [setup.seed]);
  const [state, setState] = useState(() => def.init(setup.config, mulberry32(setup.seed)));
  const [moves, setMoves] = useState<RecordedMove<unknown>[]>([]);
  const stateRef = useRef(state);
  stateRef.current = state;

  const act = useCallback(
    (seat: Seat, move: unknown): string | null => {
      const r = def.play(stateRef.current, seat, move);
      if (!r.ok) return r.reason;
      stateRef.current = r.state;
      setState(r.state);
      setMoves((m) => [...m, { seat, move }]);
      return null;
    },
    [def],
  );

  const toAct = def.toAct(state);
  const botSeat = toAct.find((s) => setup.seats[s]?.kind === 'bot');
  const humanToAct = toAct.filter((s) => setup.seats[s]?.kind === 'human');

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

  return { state, moves, act, humanToAct, botThinking: botSeat !== undefined };
}

export function seatName(seats: SeatKind[], seat: Seat): string {
  const humans = seats.filter((s) => s.kind === 'human').length;
  if (humans === 1) return seats[seat].kind === 'human' ? '나' : '봇';
  return seat === 0 ? '파랑' : '빨강';
}
