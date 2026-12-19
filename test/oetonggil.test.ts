import { describe, expect, it } from 'vitest';
import { mulberry32, replay, type BotLevel, type RecordedMove, type Seat } from '../src/core/game.js';
import { oetonggil as G, init, play, legalMoves, CARDS, type PathMove, type PathState } from '../src/games/oetonggil/engine.js';
import { routesOf, possibleRoutes, straight } from '../src/games/oetonggil/routes.js';
import { blockPuzzle, finishPuzzle } from '../src/web/tutorial/oetonggilPuzzles.js';

/** 사용자 시뮬레이터가 계산한 카드별 가능한 길 수 */
const SIM_ROUTES = [296,160,210,126,252,220,316,371,503,431,213,1150,399,138,180,327,369,192,281,124,150,164,188,219,225,289,424,642,136,152,246,473,486,180,312,368,397,417,154,208,305,688,840,338,700,758,142,292];

const ok = (s: PathState, seat: Seat, m: PathMove) => {
  const r = play(s, seat, m);
  if (!r.ok) throw new Error(`거절: ${r.reason} ${JSON.stringify(m)}`);
  return r.state;
};
const start = (card: number, first: Seat = 0): PathState => {
  const s = init({ first, deck: 'basic' }, mulberry32(1));
  // 원하는 카드로 바꿔 펼칩니다
  s.card = card;
  s.tiles = Array(36).fill(0);
  s.nums = Array(12).fill(0);
  CARDS[card].t.forEach(([i, p]) => (s.tiles[i] = p));
  CARDS[card].n.forEach(([q, v]) => (s.nums[q] = v));
  return s;
};
/** 카드에서 가장 짧은 길 */
const shortest = (card: number) => [...routesOf(card)].sort((a, b) => a.cells.length - b.cells.length)[0];

describe('시작 카드와 길 계산', () => {
  it('48장 모두 시뮬레이터와 같은 수의 길이 있고, 더 놓아야 할 최소 타일 수가 카드와 같다', () => {
    expect(CARDS).toHaveLength(48);
    CARDS.forEach((K, c) => {
      expect(routesOf(c).length, `${c + 1}번`).toBe(SIM_ROUTES[c]);
      expect(shortest(c).cells.length - K.t.length, `${c + 1}번`).toBe(K.min);
    });
  });
  it('입구·출구는 왼쪽이나 아래쪽에만 있다', () => {
    for (const K of CARDS) for (const [, d] of [K.in, K.out]) expect([2, 3]).toContain(d);
  });
  it('한 줄 판정: 나란히 이어진 칸만', () => {
    expect(straight([0, 1, 2])).toBe(true);
    expect(straight([0, 6, 12])).toBe(true);
    expect(straight([0, 1, 7])).toBe(false); // ㄱ자
    expect(straight([0, 2])).toBe(false); // 떨어짐
    expect(straight([5, 6])).toBe(false); // 줄바꿈
  });
});

describe('턴 진행', () => {
  it('기본 준비: 기본 12장 중 1장, 숫자권 3개씩, 선공부터', () => {
    for (let k = 0; k < 20; k++) {
      const s = init({ first: 1 }, mulberry32(k));
      expect(s.card).toBeGreaterThanOrEqual(0);
      expect(s.card).toBeLessThan(12);
      expect(s.tokens).toEqual([3, 3]);
      expect(s.turn).toBe(1);
      expect(s.tiles.filter(Boolean)).toHaveLength(3);
      expect(s.nums.filter(Boolean)).toHaveLength(2);
    }
  });
  it('타일은 1~3개, 빈칸에, 한 줄로', () => {
    const s = start(0);
    expect(play(s, 0, { t: 'tile', cells: [] })).toMatchObject({ ok: false, reason: 'count' });
    expect(play(s, 0, { t: 'tile', cells: [[0, 5], [1, 5], [2, 5], [3, 5]] })).toMatchObject({ ok: false, reason: 'count' });
    expect(play(s, 0, { t: 'tile', cells: [[0, 5], [1, 5], [7, 2]] })).toMatchObject({ ok: false, reason: 'line' });
    expect(play(s, 0, { t: 'tile', cells: [[17, 5]] })).toMatchObject({ ok: false, reason: 'filled' });
    expect(play(s, 1, { t: 'tile', cells: [[0, 5]] })).toMatchObject({ ok: false, reason: 'turn' });
    // 길을 막는 배치도 둘 수 있습니다
    const t = ok(s, 0, { t: 'tile', cells: [[0, 1], [1, 1], [2, 1]] });
    expect(t.turn).toBe(1);
  });
  it('숫자는 타일과 함께만, 숫자권을 쓰고, 빈 숫자 칸에', () => {
    let s = start(0);
    s = ok(s, 0, { t: 'tile', cells: [[0, 5]], num: { s: 0, v: 2 } });
    expect(s.tokens).toEqual([2, 3]);
    expect(s.nums[0]).toBe(2);
    expect(play(s, 1, { t: 'tile', cells: [[1, 5]], num: { s: 0, v: 3 } })).toMatchObject({ ok: false, reason: 'numTaken' });
    expect(play(s, 1, { t: 'tile', cells: [[1, 5]], num: { s: 1, v: 7 } })).toMatchObject({ ok: false, reason: 'value' });
    s.tokens[1] = 0;
    expect(play(s, 1, { t: 'tile', cells: [[1, 5]], num: { s: 1, v: 3 } })).toMatchObject({ ok: false, reason: 'tokens' });
  });
  it('마지막 타일로 길을 완성하면 즉시 승리 (숫자보다 먼저 확인)', () => {
    const r = shortest(0);
    let s = start(0);
    const rest = r.cells.filter((i) => !s.tiles[i]);
    // 끝의 3칸이 한 줄이 아닐 수 있으니 한 줄인 마지막 묶음을 찾습니다
    let k = rest.length - 3;
    while (!straight(rest.slice(k))) k++;
    const last = rest.slice(k);
    for (const i of rest.slice(0, k)) s.tiles[i] = r.p[i];
    const row = Math.floor(last[0] / 6);
    const free = s.nums.findIndex((v, q) => !v && q !== row);
    s = ok(s, 0, { t: 'tile', cells: last.map((i) => [i, r.p[i]]), num: { s: free, v: 6 } });
    expect(s.over).toMatchObject({ winner: 0, reason: 'build' });
    expect(s.nums[free]).toBe(0); // 완성이 먼저라 숫자는 놓이지 않음
    expect(s.tokens[0]).toBe(3);
  });
  it('남는 타일이 있으면 완성이 아니다', () => {
    const r = shortest(0);
    const s = start(0);
    const extra = Array.from({ length: 36 }, (_, i) => i).find((i) => !r.p[i])!;
    s.tiles[extra] = 5;
    const rest = r.cells.filter((i) => !s.tiles[i]);
    for (const i of rest.slice(1)) s.tiles[i] = r.p[i];
    const t = ok(s, 0, { t: 'tile', cells: [[rest[0], r.p[rest[0]]]] });
    expect(t.over).toBeNull();
  });
});

describe('"막혔다!"와 길 증명', () => {
  it('틀린 선언: 증명하면 증명한 사람이 이긴다. 틀린 증명은 거절되고 다시 할 수 있다', () => {
    let s = start(0);
    s = ok(s, 0, { t: 'call' });
    expect(s.phase).toBe('proof');
    expect(G.toAct(s)).toEqual([1]);
    expect(legalMoves(s, 1)).toEqual([{ t: 'concede' }]);
    expect(play(s, 1, { t: 'prove', cells: [[0, 5]] })).toMatchObject({ ok: false, reason: 'proof' });
    const r = possibleRoutes(s.card, s.tiles, s.nums)[0];
    s = ok(s, 1, { t: 'prove', cells: r.cells.filter((i) => !s.tiles[i]).map((i) => [i, r.p[i]]) });
    expect(s.over).toMatchObject({ winner: 1, reason: 'proved' });
  });
  it('증명하지 못하면(인정) 선언한 사람이 이기고, 실제 길이 있었는지 남긴다', () => {
    let s = start(0);
    s = ok(s, 0, { t: 'call' });
    s = ok(s, 1, { t: 'concede' });
    expect(s.over).toMatchObject({ winner: 0, reason: 'blocked' });
    expect((s.over!.detail as { possible: number[] | null }).possible).not.toBeNull();
  });
  it('올바른 선언: 숫자로 길이 막혔으면 길이 없다고 남는다', () => {
    let s = start(0);
    // 1행(숫자 칸 0)에 0개는 둘 수 없으니, 길이 반드시 지나는 줄에 불가능한 숫자를 놓습니다
    const rows = routesOf(0).map((r) => r.cnt);
    const q = [0, 1, 2, 3, 5, 6, 7, 8, 9, 11].find((x) => !s.nums[x] && rows.every((c) => c[x] !== 1))!;
    s = ok(s, 0, { t: 'tile', cells: [[0, 5]], num: { s: q, v: 1 } });
    if (possibleRoutes(s.card, s.tiles, s.nums).length) return; // 이 카드에서 막지 못했으면 건너뜀
    s = ok(s, 1, { t: 'call' });
    s = ok(s, 0, { t: 'concede' });
    expect(s.over).toMatchObject({ winner: 1, reason: 'blocked', detail: { possible: null } });
  });
  it('빈칸이 없으면 선언만 할 수 있다', () => {
    const s = start(0);
    s.tiles = s.tiles.map((p) => p || 5);
    expect(play(s, 0, { t: 'tile', cells: [[0, 5]] })).toMatchObject({ ok: false, reason: 'full' });
    expect(legalMoves(s, 0)).toEqual([{ t: 'call' }]);
  });
});

describe('숙련자용 3장 추리기', () => {
  it('선공이 1장 빼고 후공이 남은 2장 중 1장을 고르면 선공부터 시작', () => {
    let s = init({ first: 1, deck: 'draft' }, mulberry32(5));
    expect(s.phase).toBe('draft');
    expect(new Set(s.offer).size).toBe(3);
    expect(s.turn).toBe(1);
    const [a, b, c] = s.offer;
    expect(play(s, 1, { t: 'pick', card: a })).toMatchObject({ ok: false, reason: 'phase' });
    s = ok(s, 1, { t: 'cut', card: a });
    expect(s.turn).toBe(0);
    expect(play(s, 0, { t: 'pick', card: a })).toMatchObject({ ok: false, reason: 'card' });
    s = ok(s, 0, { t: 'pick', card: c });
    expect(s.card).toBe(c);
    expect(s.phase).toBe('play');
    expect(s.turn).toBe(1);
    void b;
  });
});

describe('봇', () => {
  const run = (lv: [BotLevel, BotLevel], seed: number, deck: 'basic' | 'draft' = 'basic') => {
    const rng = mulberry32(seed);
    const config = { first: (seed % 2) as Seat, deck };
    let s = G.init(config, mulberry32(seed));
    const moves: RecordedMove<PathMove>[] = [];
    for (let n = 0; n < 200 && !s.over; n++) {
      const seat = G.toAct(s)[0];
      const m = G.bot!(s, seat, lv[seat], rng)!;
      const r = G.play(s, seat, m);
      if (!r.ok) throw new Error(`봇 반칙 ${r.reason} ${JSON.stringify(m)}`);
      s = r.state;
      moves.push({ seat, move: m });
    }
    expect(s.over).not.toBeNull();
    expect(replay(G, config, seed, moves)).toEqual(s);
    return s;
  };
  it('모든 난이도가 끝까지 반칙 없이 둔다', () => {
    const levels: BotLevel[] = ['easy', 'normal', 'hard'];
    for (let k = 0; k < 9; k++) run([levels[k % 3], levels[(k + 1) % 3]], k, k % 2 ? 'draft' : 'basic');
  }, 60_000);
  it('어려움은 쉬움을 대부분 이긴다', () => {
    let w = 0;
    for (let k = 0; k < 10; k++) {
      const s = run(k % 2 ? ['hard', 'easy'] : ['easy', 'hard'], 100 + k);
      if (s.over!.winner === (k % 2 ? 0 : 1)) w++;
    }
    expect(w).toBeGreaterThanOrEqual(7);
  }, 60_000);
});

describe('튜토리얼 연습 문제', () => {
  it('완성 문제는 남은 칸을 한 번에 메워 이길 수 있다', () => {
    const s = finishPuzzle();
    const r = possibleRoutes(s.card, s.tiles, s.nums).find((x) => x.cells.filter((i) => !s.tiles[i]).length <= 3)!;
    const rest = r.cells.filter((i) => !s.tiles[i]);
    expect(straight(rest)).toBe(true);
    expect(ok(s, 0, { t: 'tile', cells: rest.map((i) => [i, r.p[i]]) }).over).toMatchObject({ winner: 0, reason: 'build' });
  });
  it('막힘 문제는 정말 길이 없고, 선언하면 봇이 인정해 내가 이긴다', () => {
    let s = blockPuzzle();
    expect(possibleRoutes(s.card, s.tiles, s.nums)).toHaveLength(0);
    s = ok(s, 0, { t: 'call' });
    s = ok(s, 1, G.bot!(s, 1, 'easy', mulberry32(1))!);
    expect(s.over).toMatchObject({ winner: 0, reason: 'blocked' });
  });
});
