/** 스도쿠 듀얼 튜토리얼 연습 문제 (규칙 카드의 그림과 같은 판). 나 = 0번 좌석(파랑) */
import type { SudokuState } from '../../games/sudoku-duel/engine.js';

type Entry = [cell: number, digit: number, seat: 0 | 1];

/** 수순(log) 순서대로 적힌 판을 만듭니다. 마지막 수는 상대가 둔 것이어야 합니다 */
export function puzzle(entries: Entry[], first: 0 | 1): SudokuState {
  const cells: SudokuState['cells'] = Array(81).fill(null);
  entries.forEach(([i, d, seat], n) => { cells[i] = { d, seat, n: n + 1 }; });
  const last = entries[entries.length - 1];
  return { cells, first, turn: last[2] === 0 ? 1 : 0, last: last[1], log: entries.map(([i, d, seat]) => ({ seat, i, d })), over: null };
}

/** 완성 승리: 맨 윗줄의 빈칸(2번 구역)에 7을 적으면 줄이 완성됩니다 */
export const lineWin = (): SudokuState =>
  puzzle(
    [[1, 1, 1], [0, 3, 0], [3, 6, 1], [2, 9, 0], [6, 8, 1], [5, 2, 0], [8, 5, 1], [7, 4, 0], [30, 2, 1]],
    1,
  );

/** 질식 승리: 7번 구역에 6을 적으면 상대가 6번 구역에 쓸 숫자가 없습니다 */
export const chokeWin = (): SudokuState =>
  puzzle(
    [[70, 5, 0], [80, 2, 1], [44, 6, 0], [34, 2, 1], [46, 8, 0], [42, 4, 1], [33, 1, 0], [40, 5, 1], [35, 3, 0], [7, 8, 1], [53, 9, 0], [51, 7, 1]],
    0,
  );
