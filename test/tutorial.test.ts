import { describe, expect, it } from 'vitest';
import { oneTwoThreePoker as poker } from '../src/games/one-two-three-poker/engine.js';
import { numberTrick as trick } from '../src/games/number-trick/engine.js';
import { pokerComeback, pokerTutor, trickComeback, TRICK_WIN_CARD } from '../src/web/tutorial/endgames.js';

/** 남은 차례를 정해진 방식으로 끝까지 둡니다 */
function finish<S>(def: { toAct(s: S): number[]; play(s: S, seat: number, m: unknown): any; result(s: S): any }, s: S, pick: (s: S, seat: number) => unknown) {
  while (!def.result(s)) {
    const seat = def.toAct(s)[0];
    const r = def.play(s, seat, pick(s, seat));
    expect(r.ok).toBe(true);
    s = r.state;
  }
  return def.result(s);
}

describe('튜토리얼 마지막 연습 문제', () => {
  it('포커: 마지막 라운드에서 뒤진 채 시작하고, 어떤 조합을 내도 이깁니다', () => {
    const s = pokerComeback();
    expect(s.round).toBe(10);
    expect(s.chips[0] + s.bets[0]).toBeLessThan(s.chips[1] + s.bets[1]);
    for (const m of poker.legalMoves(s, 0)) {
      let t = s;
      // 상대(1번)가 먼저 내도 되고, 나중에 내도 됩니다
      t = (poker.play(t, 0, m) as { state: typeof s }).state;
      const res = finish(poker, t, (x, seat) => (seat === 0 ? { type: 'raise', to: 12 } : pokerTutor(x, seat)));
      expect(res.winner).toBe(0);
    }
  });

  it('넘버 트릭: 00으로 동률을 만들면 1등, 다른 카드를 내면 집니다', () => {
    const s = trickComeback();
    expect(s.round).toBe(3);
    expect(trick.toAct(s)).toEqual([0]);
    expect(s.scores).toEqual([27, 37, 29, 26]);
    expect(s.table).toEqual([14, 4, 34]);
    const first = (x: typeof s, seat: number) => trick.legalMoves(x, seat)[0];
    for (const m of trick.legalMoves(s, 0)) {
      const res = finish(trick, (trick.play(s, 0, m) as { state: typeof s }).state, first);
      expect(res.winner === 0).toBe(m.card === TRICK_WIN_CARD);
    }
  });
});
