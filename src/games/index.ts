/**
 * 서버와 브라우저가 함께 쓰는 게임 목록 (화면 없이 엔진과 설정만).
 * 새 게임은 엔진을 만든 뒤 여기에 한 줄, 화면 목록(src/web/registry.ts)에 한 줄 추가합니다.
 */
import type { GameDef, GameResult, Seat } from '../core/game.js';
import { sudokuDuel } from './sudoku-duel/engine.js';
import { oneTwoThreePoker } from './one-two-three-poker/engine.js';
import { oetonggil, PROOF_MS, type PathState } from './oetonggil/engine.js';
import { numberTrick, forfeitResult as trickForfeit, type TrickState } from './number-trick/engine.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = GameDef<any, any, any, any>;

export interface GameSpec {
  def: AnyGame;
  /** 선(첫 차례 좌석)과 게임별 옵션으로 설정을 만듭니다. 서버는 이 함수로만 설정을 만들어, 브라우저가 보낸 설정을 그대로 믿지 않습니다 */
  makeConfig: (first: Seat, options: Record<string, string>) => unknown;
  /** 이 설정의 좌석 수. 없으면 2인 */
  seats?: (config: unknown) => number;
  /** 3인 이상 게임에서 한 사람이 기권·시간 초과했을 때의 결과. 2인 게임은 상대 승리로 고정 */
  forfeit?: (state: unknown, loser: Seat, reason: string) => GameResult;
  /** 시간 규칙과 상관없이 이 상태에서 지금 차례인 사람에게 주는 제한 시간(ms). 외통길의 3분 길 증명 */
  forcedLimitMs?: (state: unknown) => number | null;
}

export const seatCount = (spec: GameSpec, config: unknown): number => spec.seats?.(config) ?? 2;

export const GAME_SPECS: Record<string, GameSpec> = {
  'sudoku-duel': { def: sudokuDuel, makeConfig: (first) => ({ first }) },
  'one-two-three-poker': {
    def: oneTwoThreePoker,
    makeConfig: (first, o) => ({ first, bestOf: Number(o.bestOf) === 1 ? 1 : 3 }),
  },
  'number-trick': {
    def: numberTrick,
    makeConfig: (first, o) => {
      const players = Number(o.players) === 3 ? 3 : 4;
      return { players, first: first < players ? first : 0 };
    },
    seats: (c) => ((c as { players: number }).players === 3 ? 3 : 4),
    forfeit: (s, loser, reason) => trickForfeit(s as TrickState, loser, reason),
  },
  oetonggil: {
    def: oetonggil,
    makeConfig: (first, o) => ({ first, deck: o.deck === 'draft' ? 'draft' : 'basic' }),
    forcedLimitMs: (s) => ((s as PathState).phase === 'proof' ? PROOF_MS : null),
  },
};
