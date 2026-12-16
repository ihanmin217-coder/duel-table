/**
 * 서버와 브라우저가 함께 쓰는 게임 목록 (화면 없이 엔진과 설정만).
 * 새 게임은 엔진을 만든 뒤 여기에 한 줄, 화면 목록(src/web/registry.ts)에 한 줄 추가합니다.
 */
import type { GameDef, Seat } from '../core/game.js';
import { sudokuDuel } from './sudoku-duel/engine.js';
import { oneTwoThreePoker } from './one-two-three-poker/engine.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = GameDef<any, any, any, any>;

export interface GameSpec {
  def: AnyGame;
  /** 선(첫 차례 좌석)과 게임별 옵션으로 설정을 만듭니다. 서버는 이 함수로만 설정을 만들어, 브라우저가 보낸 설정을 그대로 믿지 않습니다 */
  makeConfig: (first: Seat, options: Record<string, string>) => unknown;
}

export const GAME_SPECS: Record<string, GameSpec> = {
  'sudoku-duel': { def: sudokuDuel, makeConfig: (first) => ({ first }) },
  'one-two-three-poker': {
    def: oneTwoThreePoker,
    makeConfig: (first, o) => ({ first, bestOf: Number(o.bestOf) === 1 ? 1 : 3 }),
  },
};
