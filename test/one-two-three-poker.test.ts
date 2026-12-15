import { describe, expect, it } from 'vitest';
import { mulberry32, replay, type BotLevel, type RecordedMove, type Seat } from '../src/core/game.js';
import {
  oneTwoThreePoker as P, init, play, legalMoves, view, declare, availableCombos, toAct,
  type PokerMove, type PokerState, type Combo,
} from '../src/games/one-two-three-poker/engine.js';

const ok = (s: PokerState, seat: Seat, m: PokerMove) => {
  const r = play(s, seat, m);
  if (!r.ok) throw new Error(`거절: ${r.reason} (${JSON.stringify(m)})`);
  return r.state;
};
const sub = (c: Combo): PokerMove => ({ type: 'submit', combo: c });
const total = (s: PokerState) => s.chips[0] + s.chips[1] + s.bets[0] + s.bets[1];

describe('카드와 조합', () => {
  it('참조표: 말한 종류별로 가능한 조합 수가 룰북과 같다', () => {
    const all = availableCombos(init({ bestOf: 1, first: 0 }).hands[0], []);
    const count = (said: number[]) => all.filter((c) => declare(c).join() === said.join()).length;
    expect(count([1])).toBe(7);
    expect(count([2])).toBe(7);
    expect(count([3])).toBe(7);
    expect(count([1, 2])).toBe(12);
    expect(count([1, 3])).toBe(12);
    expect(count([2, 3])).toBe(12);
    expect(count([1, 2, 3])).toBe(6);
    expect(all).toHaveLength(63);
  });

  it('정보 공개는 0과 자리, 장수를 숨긴다', () => {
    expect(declare([1, 2, 3])).toEqual([1, 2, 3]);
    expect(declare([1, 0, 2])).toEqual([1, 2]);
    expect(declare([2, 2, 1])).toEqual([1, 2]);
    expect(declare([3, 0, 0])).toEqual([3]);
  });

  it('000, 이미 낸 조합, 없는 카드는 낼 수 없다', () => {
    let s = init({ bestOf: 1, first: 0 });
    expect(play(s, 0, sub([0, 0, 0]))).toMatchObject({ ok: false, reason: 'zero' });
    s = ok(s, 0, sub([1, 2, 3]));
    s = ok(s, 1, sub([1, 1, 1]));
    s = ok(s, 0, { type: 'check' });
    s = ok(s, 1, { type: 'check' });
    expect(play(s, 0, sub([1, 2, 3]))).toMatchObject({ ok: false, reason: 'used' });
    // 백의 자리 3을 세 번 쓰면 네 번째는 없음
    s.hands[0][0][3] = 0;
    expect(play(s, 0, sub([3, 0, 1]))).toMatchObject({ ok: false, reason: 'card' });
  });
});

describe('라운드 진행', () => {
  it('룰북 진행 예시: 5라운드, A 303 vs B 211', () => {
    let s = init({ bestOf: 1, first: 0 });
    // 1~4라운드는 둘 다 체크, 무승부가 나지 않게 A가 이기도록
    const fillers: [Combo, Combo][] = [[[1, 0, 1], [1, 0, 0]], [[1, 0, 2], [0, 0, 1]], [[2, 1, 0], [0, 1, 0]], [[2, 1, 1], [0, 0, 2]]];
    for (const [a, b] of fillers) {
      s = ok(s, 0, sub(a)); s = ok(s, 1, sub(b));
      s = ok(s, 0, { type: 'check' }); s = ok(s, 1, { type: 'check' });
    }
    expect(s.round).toBe(5);
    expect(s.roundFirst).toBe(0);
    const before = [...s.chips];
    expect(s.bets).toEqual([2, 2]);
    s = ok(s, 0, sub([3, 0, 3]));
    expect(view(s, 1).declared).toEqual([null, null]); // 상대가 아직 안 냄
    s = ok(s, 1, sub([2, 1, 1]));
    expect(view(s, 1).declared).toEqual([[3], [1, 2]]);
    expect(view(s, 1).myCombo).toEqual([2, 1, 1]);
    expect(toAct(s)).toEqual([0]);
    s = ok(s, 0, { type: 'raise', to: 5 });
    s = ok(s, 1, { type: 'call' });
    expect(s.round).toBe(6);
    expect(s.roundFirst).toBe(0);
    expect(s.rounds[4]).toMatchObject({ how: "showdown", winner: 0, bets: [5, 5] });
    expect(s.chips[0]).toBe(before[0] - 3 + 10 - 2); // 3개 더 걸고, 중앙의 10개를 가져가고, 6라운드 기본 베팅 2
    expect(total(s)).toBe(60);
  });

  it('폴드하면 상대가 칩을 가져가고 카드는 공개되지 않는다', () => {
    let s = init({ bestOf: 1, first: 0 });
    s = ok(s, 0, sub([3, 3, 3])); s = ok(s, 1, sub([1, 0, 0]));
    s = ok(s, 0, { type: 'raise', to: 4 });
    s = ok(s, 1, { type: 'fold' });
    expect(s.chips).toEqual([30 + 1 - 1, 29 - 1]); // A: 30-4+5, 2라운드 기본 베팅 1
    const r = view(s, 1).rounds[0];
    expect(r.combos).toEqual([null, [1, 0, 0]]);
    expect(view(s, null).rounds[0].combos).toEqual([null, null]);
    expect(s.roundFirst).toBe(0);
  });

  it('숫자가 같으면 각자 건 칩을 돌려받고 선은 그대로', () => {
    let s = init({ bestOf: 1, first: 1 });
    s = ok(s, 0, sub([1, 2, 3])); s = ok(s, 1, sub([1, 2, 3]));
    s = ok(s, 1, { type: 'check' }); s = ok(s, 0, { type: 'check' });
    expect(s.rounds[0].winner).toBe(null);
    expect(s.roundFirst).toBe(1);
    expect(s.chips).toEqual([29, 29]);
  });

  it('한 라운드 베팅 상한은 기본 베팅 포함 12개', () => {
    let s = init({ bestOf: 1, first: 0 });
    s = ok(s, 0, sub([1, 0, 0])); s = ok(s, 1, sub([0, 0, 1]));
    const raises = legalMoves(s, 0).filter((m) => m.type === 'raise').map((m) => (m as { to: number }).to);
    expect(Math.max(...raises)).toBe(12);
    expect(play(s, 0, { type: 'raise', to: 13 })).toMatchObject({ ok: false });
    s = ok(s, 0, { type: 'raise', to: 12 });
    expect(legalMoves(s, 1).map((m) => m.type)).toEqual(['call', 'fold']);
  });

  it('칩이 모자라면 올인하고, 넘치는 칩은 돌려준 뒤 바로 승부', () => {
    let s = init({ bestOf: 1, first: 0 });
    s.chips = [27, 2]; // 기본 베팅 1을 낸 뒤 B는 2개 남음
    s = ok(s, 0, sub([3, 0, 0])); s = ok(s, 1, sub([0, 0, 1]));
    s = ok(s, 0, { type: 'raise', to: 10 });
    s = ok(s, 1, { type: 'call' }); // B는 3개까지만 낼 수 있음
    expect(s.rounds[0].bets).toEqual([3, 3]);
    expect(s.games[0]).toMatchObject({ winner: 0, reason: 'bankrupt' });
    expect(s.over).toMatchObject({ winner: 0, reason: 'match' });
  });

  it('기본 베팅으로 올인하면 베팅 없이 바로 승부', () => {
    let s = init({ bestOf: 1, first: 0 });
    s.chips[1] = 0; // B는 기본 베팅 1로 올인한 상태
    s = ok(s, 0, sub([0, 0, 1])); s = ok(s, 1, sub([0, 0, 2]));
    expect(s.rounds[0]).toMatchObject({ how: 'showdown', winner: 1 });
    expect(s.round).toBe(2);
  });

  it('남은 카드로 낼 수 있는 조합이 없으면 그 라운드는 패배', () => {
    const s = init({ bestOf: 1, first: 0 });
    // 9라운드가 끝났고 A에게 0만 남은 상황을 만든다
    s.round = 9;
    s.hands[0] = [0, 1, 2].map(() => [3, 0, 0, 0]);
    s.submitted = [[1, 1, 1], [1, 1, 1]];
    s.phase = 'bet';
    s.pending = [0, 1];
    let t = ok(s, 0, { type: 'check' });
    t = ok(t, 1, { type: 'check' });
    const r10 = t.rounds[t.rounds.length - 1];
    expect(r10).toMatchObject({ round: 10, how: 'nocombo', winner: 1 });
  });
});

describe('판과 대국', () => {
  it('10라운드 후 칩이 같으면 연장전, 3판 2선승에서 무승부 판은 다시 한다', () => {
    let s = init({ bestOf: 3, first: 0 });
    // 매 라운드 같은 숫자를 내서 무승부 → 10라운드 후 칩 동일
    for (let r = 0; r < 10; r++) {
      const c = availableCombos(s.hands[0], s.usedCombos[0])[0];
      s = ok(s, 0, sub(c)); s = ok(s, 1, sub(c));
      s = ok(s, toAct(s)[0], { type: 'check' }); s = ok(s, toAct(s)[0], { type: 'check' });
    }
    expect(s.phase).toBe('tiebreak');
    const left = availableCombos(s.hands[0], s.usedCombos[0]);
    s = ok(s, 0, sub(left[0])); s = ok(s, 1, sub(left[0]));
    expect(s.games[0]).toMatchObject({ winner: null, reason: 'draw' });
    expect(s.wins).toEqual([0, 0]);
    expect(s.gameNo).toBe(2);
    expect(s.gameFirst).toBe(1); // 판마다 선 교대
    expect(s.chips).toEqual([29, 29]);
  });
});

describe('봇끼리 자동 대국', () => {
  const pairs: [BotLevel, BotLevel][] = [['easy', 'easy'], ['normal', 'easy'], ['hard', 'normal']];
  for (const [a, b] of pairs) {
    it(`${a} vs ${b}: 3판 2선승 100대국이 규칙대로 끝나고, 칩 합계 60 유지, 기보 재현`, () => {
      const rng = mulberry32(11);
      for (let g = 0; g < 100; g++) {
        const seed = 1000 + g;
        let s = P.init({ bestOf: 3 }, mulberry32(seed));
        const moves: RecordedMove<PokerMove>[] = [];
        let n = 0;
        while (!s.over) {
          const seat = P.toAct(s)[0];
          const m = P.bot!(s, seat, seat === 0 ? a : b, rng)!;
          expect(m).not.toBeNull();
          // 봇이 고른 수는 언제나 합법
          const r = P.play(s, seat, m);
          expect(r.ok).toBe(true);
          if (!r.ok) break;
          moves.push({ seat, move: m });
          s = r.state;
          expect(total(s)).toBe(60);
          // 상대가 제출한 조합은 보이지 않아야 함
          const v = P.view(s, seat);
          const opp = seat === 0 ? 1 : 0;
          for (const r2 of v.rounds) if (!r2.shown) expect(r2.combos[opp]).toBeNull();
          expect(++n).toBeLessThan(2000);
        }
        expect(replay(P, { bestOf: 3 }, seed, moves)).toEqual(s);
      }
    }, 120_000);
  }

  it('어려움 봇은 쉬움 봇을 대부분 이긴다', () => {
    const rng = mulberry32(5);
    let wins = 0;
    const games = 60;
    for (let g = 0; g < games; g++) {
      const hardSeat = (g % 2) as Seat;
      let s = P.init({ bestOf: 3 }, rng);
      while (!s.over) {
        const seat = P.toAct(s)[0];
        s = ok(s, seat, P.bot!(s, seat, seat === hardSeat ? 'hard' : 'easy', rng)!);
      }
      if (s.over!.winner === hardSeat) wins++;
    }
    expect(wins / games).toBeGreaterThan(0.6);
  }, 120_000);
});
