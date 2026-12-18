import { describe, expect, it } from 'vitest';
import { mulberry32, replay, type BotLevel, type RecordedMove, type Seat } from '../src/core/game.js';
import {
  numberTrick as G, init, play, legalMoves, view, judge, followable, nextRoundLead, deckFor, forfeitResult,
  type TrickState, type TrickMove,
} from '../src/games/number-trick/engine.js';

const ok = (s: TrickState, seat: Seat, card: number) => {
  const r = play(s, seat, { card });
  if (!r.ok) throw new Error(`거절: ${r.reason} (${card})`);
  return r.state;
};

describe('구성', () => {
  it('4인은 36장(00~55), 3인은 5가 든 카드를 뺀 25장', () => {
    expect(deckFor(4)).toHaveLength(36);
    expect(deckFor(3)).toHaveLength(25);
    expect(deckFor(3).some((c) => String(c).includes('5'))).toBe(false);
  });
  it('8장씩 받고 4인은 4장, 3인은 1장이 남는다', () => {
    const a = init({ players: 4, first: 0 }, mulberry32(1));
    expect(a.hands.map((h) => h.length)).toEqual([8, 8, 8, 8]);
    expect(a.rest).toHaveLength(4);
    const b = init({ players: 3, first: 0 }, mulberry32(1));
    expect(b.rest).toHaveLength(1);
  });
});

describe('카드 내기 (룰북 예시: 선이 34)', () => {
  it('같은 숫자가 하나라도 든 카드만, 없으면 아무 카드', () => {
    expect(followable([31, 24, 2], 34)).toEqual([31, 24]);
    expect(followable([43, 25, 2], 34)).toEqual([43]);
    expect(followable([50, 11, 2], 34)).toEqual([50, 11, 2]);
    expect(followable([50, 11, 2], undefined)).toEqual([50, 11, 2]);
  });
  it('따라 낼 수 있는데 다른 카드를 내면 거절', () => {
    let s = init({ players: 4, first: 0 }, mulberry32(3));
    s.hands = [[34, 1, 2, 3, 4, 5, 10, 11], [31, 52, 0, 12, 13, 14, 15, 20], [21, 22, 23, 24, 25, 30, 32, 33], [35, 40, 41, 42, 43, 44, 45, 51]];
    s = ok(s, 0, 34);
    expect(play(s, 1, { card: 0 })).toMatchObject({ ok: false, reason: 'follow' });
    expect(play(s, 2, { card: 21 })).toMatchObject({ ok: false, reason: 'turn' });
    expect(legalMoves(s, 1).map((m) => m.card)).toEqual([31, 13, 14]);
  });
});

describe('트릭 승자와 점수 (룰북 예시, 맨 앞이 선)', () => {
  it('31, 32, 34, 12 → 3이 최다, 34가 2점, 31·32가 1점', () => {
    expect(judge([31, 32, 34, 12])).toMatchObject({ winner: 2, points: [1, 1, 2, 0], tie: false, top: [3], count: 3 });
  });
  it('22, 24, 20, 41 → 2가 최다(4개), 24가 2점', () => {
    expect(judge([22, 24, 20, 41])).toMatchObject({ winner: 1, points: [1, 2, 1, 0], count: 4 });
  });
  it('34, 30, 14, 11 → 1이 최다, 14가 2점, 11이 1점', () => {
    expect(judge([34, 30, 14, 11])).toMatchObject({ winner: 2, points: [0, 0, 2, 1], top: [1] });
  });
  it('31, 32, 34, 44 → 3과 4 동률, 가장 작은 31이 혼자 4점', () => {
    expect(judge([31, 32, 34, 44])).toMatchObject({ winner: 0, points: [4, 0, 0, 0], tie: true, top: [3, 4] });
  });
});

describe('라운드 진행', () => {
  it('새 라운드의 선은 총점이 가장 낮은 사람의 왼쪽 사람', () => {
    expect(nextRoundLead([5, 2, 7, 4], 0)).toEqual({ lowest: 1, lead: 2 });
    // 동점: 직전 첫 선(2)의 왼쪽(3)부터 세어 먼저 나오는 사람
    expect(nextRoundLead([1, 3, 3, 1], 2)).toEqual({ lowest: 3, lead: 0 });
    expect(nextRoundLead([1, 3, 3, 1], 0)).toEqual({ lowest: 3, lead: 0 });
    expect(nextRoundLead([1, 3, 3, 1], 3)).toEqual({ lowest: 0, lead: 1 });
  });

  it('트릭 승자가 다음 선이 되고, 마지막 라운드는 2배', () => {
    let s = init({ players: 4, first: 1 }, mulberry32(9));
    s.hands = [[12, 0, 1, 2, 3, 4, 5, 10], [31, 6, 7, 8, 9, 11, 13, 14], [32, 15, 16, 17, 18, 19, 20, 21], [34, 22, 23, 24, 25, 26, 27, 28]];
    s = ok(s, 1, 31);
    s = ok(s, 2, 32);
    s = ok(s, 3, 34);
    s = ok(s, 0, 12);
    expect(s.scores).toEqual([0, 1, 1, 2]);
    expect(s.lead).toBe(3);
    expect(s.log[0]).toMatchObject({ winner: 3, cards: [12, 31, 32, 34] });

    const t = structuredClone(s);
    t.round = 3;
    t.roundScores = [t.roundScores[0], [0, 0, 0, 0], [0, 0, 0, 0]];
    t.hands = [[12], [31], [32], [34]];
    t.lead = 1;
    const u = ok(ok(ok(ok(t, 1, 31), 2, 32), 3, 34), 0, 12);
    expect(u.log[1].points).toEqual([0, 2, 2, 4]);
    expect(u.over).not.toBeNull();
  });

  it('동점이면 마지막 라운드 점수가 높은 사람, 그래도 같으면 공동 승리', () => {
    const s = init({ players: 3, first: 0 }, mulberry32(2));
    s.round = 3;
    s.scores = [10, 10, 4];
    s.roundScores = [[3, 5, 2], [3, 3, 2], [4, 2, 0]];
    s.hands = [[1], [2], [3]];
    s.lead = 0;
    // 01, 02, 03 → 0이 3개로 최다, 가장 큰 03이 4점(2배), 01·02가 2점씩
    const r = ok(ok(ok(s, 0, 1), 1, 2), 2, 3);
    expect(r.scores).toEqual([12, 12, 8]);
    expect(r.over).toMatchObject({ winner: 0, reason: 'points', places: [1, 2, 3] });

    const s2 = structuredClone(s);
    s2.roundScores[2] = [2, 2, 0];
    const r2 = ok(ok(ok(s2, 0, 1), 1, 2), 2, 3);
    expect(r2.over).toMatchObject({ winner: null, reason: 'shared', places: [1, 1, 3], detail: { winners: [0, 1] } });
  });
});

describe('기권·시간 초과', () => {
  it('넘긴 사람이 꼴찌, 나머지는 지금 점수로 순위', () => {
    const s = init({ players: 4, first: 0 }, mulberry32(2));
    s.scores = [9, 3, 9, 1];
    s.roundScores = [[9, 3, 9, 1]];
    expect(forfeitResult(s, 0, 'resign')).toMatchObject({ winner: 2, places: [4, 2, 1, 3] });
    s.roundScores = [[5, 3, 5, 1]];
    expect(forfeitResult(s, 3, 'timeout')).toMatchObject({ winner: null, places: [1, 3, 1, 4] });
  });
});

describe('숨겨진 정보', () => {
  it('view에는 내 손패만 있고 남은 카드는 없다', () => {
    const s = init({ players: 4, first: 0 }, mulberry32(4));
    const v = view(s, 2);
    expect(v.myHand).toEqual(s.hands[2]);
    expect(JSON.stringify(v)).not.toContain('rest');
    expect(JSON.stringify(v)).not.toContain('decks');
    expect(v.handCounts).toEqual([8, 8, 8, 8]);
    expect(view(s, null).myHand).toBeNull();
  });
});

describe('봇끼리 대국', () => {
  for (const players of [3, 4] as const)
    for (const level of ['easy', 'normal'] as BotLevel[])
      it(`${players}인 ${level}: 끝까지 규칙대로 두고 기보로 재현된다`, () => {
        const seed = 77 + players;
        const rng = mulberry32(seed ^ 0xabc);
        let s = G.init({ players }, mulberry32(seed));
        const moves: RecordedMove<TrickMove>[] = [];
        while (!G.result(s)) {
          const seat = G.toAct(s)[0];
          const m = G.bot!(s, seat, level, rng)!;
          const r = G.play(s, seat, m);
          expect(r.ok).toBe(true);
          if (!r.ok) return;
          moves.push({ seat, move: m });
          s = r.state;
        }
        expect(moves).toHaveLength(players * 8 * 3);
        expect(s.log).toHaveLength(24);
        const total = s.log.reduce((a, r) => a + r.points.reduce((x, y) => x + y, 0), 0);
        expect(s.scores.reduce((a, b) => a + b, 0)).toBe(total);
        expect(replay(G, { players }, seed, moves)).toEqual(s);
      });

  it('어려운 봇은 쉬운 봇들보다 평균 점수가 높다', () => {
    const rng = mulberry32(5);
    let mine = 0, theirs = 0;
    for (let g = 0; g < 12; g++) {
      let s = G.init({ players: 4 }, mulberry32(100 + g));
      while (!G.result(s)) {
        const seat = G.toAct(s)[0];
        const r = G.play(s, seat, G.bot!(s, seat, seat === 0 ? 'hard' : 'easy', rng)!);
        if (r.ok) s = r.state;
      }
      mine += s.scores[0];
      theirs += (s.scores[1] + s.scores[2] + s.scores[3]) / 3;
    }
    expect(mine).toBeGreaterThan(theirs);
  });
});
