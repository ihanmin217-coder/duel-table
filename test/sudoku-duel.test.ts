import { describe, expect, it } from 'vitest';
import { mulberry32, replay, type BotLevel, type Seat } from '../src/core/game.js';
import { sudokuDuel, init, play, legalMoves, check, regionOf, bannedDigits, type SudokuState } from '../src/games/sudoku-duel/engine.js';
import { sudokuBot } from '../src/games/sudoku-duel/bot.js';

const ok = (s: SudokuState, seat: Seat, i: number, d: number) => {
  const r = play(s, seat, { i, d });
  if (!r.ok) throw new Error(`반칙: ${r.reason}`);
  return r.state;
};
/** 행, 열(1부터) → 칸 번호 */
const at = (r: number, c: number) => (r - 1) * 9 + (c - 1);

describe('판 기하', () => {
  it('구역 번호는 왼쪽 위 1 ~ 오른쪽 아래 9', () => {
    expect(regionOf(at(1, 1))).toBe(1);
    expect(regionOf(at(1, 9))).toBe(3);
    expect(regionOf(at(5, 5))).toBe(5);
    expect(regionOf(at(9, 1))).toBe(7);
    expect(regionOf(at(9, 9))).toBe(9);
  });
});

describe('기본 규칙', () => {
  it('선공은 빈 판 아무 칸에 둘 수 있다', () => {
    const s = init({ first: 0 });
    expect(legalMoves(s)).toHaveLength(81 * 9);
  });

  it('직전 숫자가 상대의 행선지 구역이 된다', () => {
    let s = init({ first: 0 });
    s = ok(s, 0, at(1, 1), 5);
    expect(check(s, 1, { i: at(1, 2), d: 3 })).toBe('dest');
    expect(legalMoves(s).every((m) => regionOf(m.i) === 5)).toBe(true);
    s = ok(s, 1, at(5, 5), 3);
    expect(legalMoves(s).every((m) => regionOf(m.i) === 3)).toBe(true);
  });

  it('차례가 아니면 둘 수 없다', () => {
    const s = init({ first: 0 });
    expect(check(s, 1, { i: 0, d: 1 })).toBe('turn');
  });

  it('가로줄·세로줄·구역 중복을 막는다', () => {
    let s = init({ first: 0 });
    s = ok(s, 0, at(4, 1), 5); // 4번 구역의 왼쪽 → 상대는 5번 구역
    s = ok(s, 1, at(4, 4), 4); // 같은 가로줄의 5번 구역 → 나는 4번 구역
    const t = ok(init({ first: 0 }), 0, at(5, 5), 5); // 정중앙 5번 구역에 5 → 상대도 5번 구역
    expect(check(t, 1, { i: at(4, 4), d: 5 })).toBe('region');
    expect(check(s, 0, { i: at(4, 2), d: 4 })).toBe('row');
    expect(check(s, 0, { i: at(6, 2), d: 4 })).toBe(null);
  });

  it('자기가 최근에 쓴 숫자 3개는 쓸 수 없고, 4번째 전 숫자는 풀린다', () => {
    // 규칙서 예: A가 5, 2, 8을 쓴 뒤 4를 쓰면 다음에는 2, 8, 4가 막히고 5가 풀림
    const s: SudokuState = { ...init({ first: 0 }), log: [5, 2, 8].map((d, n) => ({ seat: 0, i: n, d })) };
    expect(bannedDigits(s, 0)).toEqual([5, 2, 8]);
    const s2: SudokuState = { ...s, log: [...s.log, { seat: 0, i: 3, d: 4 }] };
    expect(bannedDigits(s2, 0)).toEqual([2, 8, 4]);
    expect(bannedDigits(s2, 1)).toEqual([]);
  });

  it('최근 3개 금지는 반칙 사유로 거절된다', () => {
    let s = init({ first: 0 });
    s = ok(s, 0, at(1, 1), 5);
    s = ok(s, 1, at(4, 4), 1);
    expect(check(s, 0, { i: at(1, 2), d: 5 })).toBe('recent');
  });

  it('반칙 수는 상태를 바꾸지 않는다', () => {
    const s = init({ first: 0 });
    const r = play(s, 0, { i: 0, d: 0 });
    expect(r.ok).toBe(false);
    expect(s.log).toHaveLength(0);
  });
});

describe('봇끼리 자동 대국', () => {
  const levels: [BotLevel, BotLevel][] = [['easy', 'easy'], ['normal', 'easy'], ['normal', 'normal']];
  for (const [a, b] of levels) {
    it(`${a} vs ${b}: 100판 모두 규칙대로 끝나고 기보로 다시 만들 수 있다`, () => {
      const rng = mulberry32(42);
      for (let g = 0; g < 100; g++) {
        const first = (g % 2) as Seat;
        let s = sudokuDuel.init({ first }, rng);
        const moves: { seat: Seat; move: { i: number; d: number } }[] = [];
        while (!s.over) {
          const seat = s.turn;
          const m = sudokuBot(s, seat === 0 ? a : b, rng)!;
          expect(m).not.toBeNull();
          const r = sudokuDuel.play(s, seat, m);
          expect(r.ok).toBe(true);
          if (!r.ok) break;
          moves.push({ seat, move: m });
          s = r.state;
          expect(moves.length).toBeLessThanOrEqual(81);
        }
        expect(['line', 'choke']).toContain(s.over!.reason);
        // 질식이면 진 쪽은 정말 둘 수 있는 수가 없어야 한다
        if (s.over!.reason === 'choke') expect(legalMoves({ ...s, over: null })).toHaveLength(0);
        const again = replay(sudokuDuel, { first }, 0, moves);
        expect(again).toEqual(s);
      }
    }, 120_000);
  }

  it('어려움 봇은 보통 봇을 대부분 이긴다', () => {
    const rng = mulberry32(7);
    let hardWins = 0;
    const games = 20;
    for (let g = 0; g < games; g++) {
      const hardSeat = (g % 2) as Seat;
      let s = init({ first: 0 });
      while (!s.over) {
        const lvl: BotLevel = s.turn === hardSeat ? 'hard' : 'normal';
        const m = sudokuBot(s, lvl, rng, { hardLimitMs: 300, softLimitMs: 100 })!;
        s = ok(s, s.turn, m.i, m.d);
      }
      if (s.over!.winner === hardSeat) hardWins++;
    }
    expect(hardWins).toBeGreaterThanOrEqual(13);
  }, 60_000);
});
