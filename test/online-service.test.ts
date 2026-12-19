import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecordedMove, Seat } from '../src/core/game.js';
import { advanceClock, LIVE_TIME_OPTIONS, rankedTime, TIME_PRESETS, createMatch, replayMatch, joinMatch, getMatchView, leaveMatch, playMove, queueMatch, resign, startMatch, unqueueMatch, ServiceError, type MatchRow, type Store } from '../src/server/service.js';
import { mulberry32 } from '../src/core/game.js';

/** 메모리 저장소: 서버 함수의 Supabase 저장소와 같은 약속을 지킵니다 */
function memStore(): Store & { moves: Map<string, RecordedMove<unknown>[]>; ratings: Map<string, number>; seasonGames: Map<string, number>; raw: (id: string) => MatchRow } {
  const matches = new Map<string, MatchRow>();
  const seasonGames = new Map<string, number>();
  const presence = new Map<string, number[]>();
  const ratings = new Map<string, number>(); // 게임 구분 없이 사용자별 레이팅 (기본 1500)
  const moves = new Map<string, RecordedMove<unknown>[]>();
  const queue: { user: string; game: string; size: number }[] = [];
  let n = 0;
  return {
    moves,
    ratings,
    seasonGames,
    raw: (id) => matches.get(id)!,
    async getMatch(id) { return structuredClone(matches.get(id) ?? null); },
    async getMatchByCode(code) { return structuredClone([...matches.values()].find((m) => m.invite_code === code) ?? null); },
    async insertMatch(row) {
      const m: MatchRow = { ranked: false, rating_change: null, clock: null, deadline0: null, deadline1: null, ...row, id: `m${++n}`, result: null, move_count: 0 };
      matches.set(m.id, m);
      moves.set(m.id, []);
      return structuredClone(m);
    },
    async takeSeat(id, seat, user) {
      const m = matches.get(id)!;
      const k = (['seat0', 'seat1', 'seat2', 'seat3'] as const)[seat];
      if (m[k]) return false;
      m[k] = user;
      return true;
    },
    async updateMatch(id, patch) { Object.assign(matches.get(id)!, patch); },
    async listMoves(id) { return structuredClone(moves.get(id) ?? []); },
    async insertMove(id, k, seat, move) {
      const l = moves.get(id)!;
      if (l.length !== k) return false;
      l.push({ seat, move });
      return true;
    },
    async nicknames(ids) { return Object.fromEntries(ids.map((i) => [i, `닉-${i}`])); },
    // DB의 try_pair와 같은 약속: 방금 짝지어진 대국이 있으면 그것, 기다리는 사람이 있으면 새 랭크전, 없으면 대기
    async tryPair(game, user, config, seed, time, size, ratingFirst) {
      const mine = [...matches.values()].find((m) => m.ranked && m.status === 'playing' && m.game === game && [m.seat0, m.seat1, m.seat2, m.seat3].includes(user));
      if (mine) return mine.id;
      const others = queue.filter((q) => q.game === game && q.size === size && q.user !== user);
      if (others.length < size - 1) {
        if (!queue.some((q) => q.user === user)) queue.push({ user, game, size });
        return null;
      }
      const ppl = [...others.slice(0, size - 1).map((q) => q.user), user];
      if (ratingFirst) ppl.sort((x, y) => (ratings.get(y) ?? 1500) - (ratings.get(x) ?? 1500));
      queue.splice(0, queue.length, ...queue.filter((q) => !ppl.includes(q.user)));
      const id = `m${++n}`;
      const seats = size > 2 ? { seat2: ppl[2] ?? null, seat3: ppl[3] ?? null, seats: size } : {};
      matches.set(id, { id, game, config, seed, seat0: ppl[0], seat1: ppl[1], ...seats, invite_code: null, status: 'playing', is_public: false, ranked: true, rating_change: null, time_control: time, clock: null, deadline0: null, deadline1: null, result: null, move_count: 0, created_by: ppl[0] });
      moves.set(id, []);
      return id;
    },
    async unqueue(user) { queue.splice(0, queue.length, ...queue.filter((q) => q.user !== user)); },
    // 기본은 배치를 마친 사람(3판). 배치 시험은 seasonGames를 직접 정합니다
    async rankStatus(user) { return { rating: ratings.get(user) ?? 1500, seasonGames: seasonGames.get(user) ?? 3 }; },
    async activeRanked(user, game) {
      return [...matches.values()].find((m) => m.ranked && m.status === 'playing' && m.game === game && [m.seat0, m.seat1, m.seat2, m.seat3].includes(user))?.id ?? null;
    },
    async touch(id, seats) { const l = presence.get(id) ?? []; for (const p of seats) l[p] = Date.now(); presence.set(id, l); },
    async seen(id) { const l = presence.get(id) ?? []; return [0, 1, 2, 3].map((p) => l[p] ?? null); },
  };
}

const err = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return (e as ServiceError).code; }
  return null;
};

describe('온라인 대국 서비스', () => {
  it('방 코드로 대기실에 들어가고, 방장이 시작하면 코드가 사라집니다', async () => {
    const db = memStore();
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' }, mulberry32(1));
    expect(a.status).toBe('waiting');
    expect(a.host).toBe(true);
    expect(a.inviteCode).toMatch(/^[A-Z2-9]{6}$/);
    expect(await err(startMatch(db, 'A', a.id))).toBe('alone');
    const b = await joinMatch(db, 'B', ` ${a.inviteCode!.toLowerCase()} `);
    expect(b.seat).toBe(1);
    expect(b.host).toBe(false);
    expect(b.status).toBe('waiting');
    expect(b.inviteCode).toBe(a.inviteCode);
    expect(b.names).toEqual(['닉-A', '닉-B']);
    expect(await err(joinMatch(db, 'C', a.inviteCode!))).toBe('full');
    expect(await err(playMove(db, 'A', a.id, { i: 0, d: 1 }))).toBe('status');
    expect(await err(startMatch(db, 'B', a.id))).toBe('host');
    const s = await startMatch(db, 'A', a.id);
    expect(s.status).toBe('playing');
    expect(s.inviteCode).toBeNull();
    expect(await err(joinMatch(db, 'C', a.inviteCode!))).toBe('code');
    expect(await err(getMatchView(db, 'C', a.id))).toBe('seat');
  });

  it('손님이 나가면 자리가 비고, 방장이 나가면 방이 닫힙니다', async () => {
    const db = memStore();
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
    await joinMatch(db, 'B', a.inviteCode!);
    await leaveMatch(db, 'B', a.id);
    expect((await getMatchView(db, 'A', a.id)).names).toEqual(['닉-A', null]);
    await joinMatch(db, 'C', a.inviteCode!);
    await leaveMatch(db, 'A', a.id);
    expect((await getMatchView(db, 'C', a.id)).status).toBe('cancelled');
    expect(await err(joinMatch(db, 'D', a.inviteCode!))).toBe('code');
  });

  it('차례와 규칙을 서버에서 검사합니다', async () => {
    const db = memStore();
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
    await joinMatch(db, 'B', a.inviteCode!);
    await startMatch(db, 'A', a.id);
    expect(await err(playMove(db, 'B', a.id, { i: 0, d: 1 }))).toBe('turn');
    const v = await playMove(db, 'A', a.id, { i: 0, d: 5 });
    expect(v.moveCount).toBe(1);
    // 5를 썼으니 상대는 5번 구역(가운데)에만 쓸 수 있습니다
    expect(await err(playMove(db, 'B', a.id, { i: 1, d: 2 }))).toBe('illegal:dest');
  });

  it('포커: 상대가 낸 조합은 view에 보이지 않고, 끝까지 두면 결과가 저장됩니다', async () => {
    const db = memStore();
    const a = await createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', options: { bestOf: '1' } });
    await joinMatch(db, 'B', a.inviteCode!);
    await startMatch(db, 'A', a.id);
    const users = ['A', 'B'];
    let safety = 0;
    for (;;) {
      const views = await Promise.all(users.map((u) => getMatchView(db, u, a.id)));
      if (views[0].status !== 'playing') break;
      expect(++safety).toBeLessThan(500);
      for (const [s, v] of views.entries()) {
        if (!v.legal.length) continue;
        const mv = v.legal[0] as { type: string };
        await playMove(db, users[s], a.id, mv);
        const opp = (await getMatchView(db, users[1 - s], a.id)).view as { myCombo: unknown; rounds: { combos: unknown[]; shown: boolean }[] };
        for (const r of opp.rounds) if (!r.shown) expect(r.combos[s as Seat]).toBeNull();
        break;
      }
    }
    const end = await getMatchView(db, 'A', a.id);
    expect(end.status).toBe('over');
    expect(end.result).not.toBeNull();
    // 다시보기: 수마다 한 장면, 상대가 접은(폴드) 카드는 끝까지 보이지 않음
    const rp = await replayMatch(db, 'A', a.id);
    expect(rp.frames.length).toBe(end.moveCount + 1);
    for (const f of rp.frames as { rounds: { combos: unknown[]; shown: boolean }[] }[]) for (const r of f.rounds) if (!r.shown) expect(r.combos[1]).toBeNull();
    expect(rp.frames[rp.frames.length - 1]).toEqual(end.view);
  });

  it('기권하면 상대 승리로 끝납니다', async () => {
    const db = memStore();
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'opp' });
    await joinMatch(db, 'B', a.inviteCode!);
    await startMatch(db, 'A', a.id);
    const v = await resign(db, 'B', a.id);
    expect(v.result).toEqual({ winner: 0, reason: 'resign' });
    expect(v.status).toBe('over');
  });

  it('랜덤 매칭: 같은 게임을 기다리는 두 사람이 바로 랭크전을 시작합니다', async () => {
    const db = memStore();
    expect(await queueMatch(db, 'A', 'sudoku-duel')).toMatchObject({ matched: null });
    expect(await queueMatch(db, 'C', 'one-two-three-poker')).toMatchObject({ matched: null }); // 다른 게임끼리는 안 묶임
    expect(await queueMatch(db, 'A', 'sudoku-duel')).toMatchObject({ matched: null }); // 다시 불러도 혼자
    const { matched } = await queueMatch(db, 'B', 'sudoku-duel');
    expect(matched).not.toBeNull();
    // 먼저 기다린 사람은 다음 확인 때 같은 대국을 받습니다
    expect(await queueMatch(db, 'A', 'sudoku-duel')).toMatchObject({ matched });
    const v = await getMatchView(db, 'A', matched!);
    expect(v.status).toBe('playing');
    expect(v.ranked).toBe(true);
    expect(v.seat).toBe(0);
    expect(v.inviteCode).toBeNull();
    await unqueueMatch(db, 'C');
    expect(await queueMatch(db, 'D', 'one-two-three-poker')).toMatchObject({ matched: null });
    expect(await err(queueMatch(db, 'A', 'nope'))).toBe('game');
  });

  it('포커 랭크전은 레이팅이 높은 사람이 선입니다 (친구 방·다른 게임은 무작위 그대로)', async () => {
    const db = memStore();
    db.ratings.set('B', 1620);
    db.ratings.set('A', 1480);
    // 무작위가 늘 1번 좌석을 고르게 해도 포커 랭크전은 0번(레이팅 높은 B)이 선
    const hi = () => 0.99;
    await queueMatch(db, 'A', 'one-two-three-poker', hi);
    const { matched } = await queueMatch(db, 'B', 'one-two-three-poker', hi);
    const m = db.raw(matched!);
    expect(m.seat0).toBe('B');
    expect((m.config as { first: number }).first).toBe(0);
    // 스도쿠 랭크전은 선 무작위
    await queueMatch(db, 'A', 'sudoku-duel', hi);
    const s = await queueMatch(db, 'B', 'sudoku-duel', hi);
    expect((db.raw(s.matched!).config as { first: number }).first).toBe(1);
  });

  describe('넘버 트릭 (3~4인)', () => {
    it('네 자리가 모두 차야 시작하고, 끝까지 두면 순위가 저장됩니다', async () => {
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'number-trick', first: 'random', options: { players: '4' } }, mulberry32(3));
      expect(a.names).toEqual(['닉-A', null, null, null]);
      const b = await joinMatch(db, 'B', a.inviteCode!);
      expect(b.seat).toBe(1);
      expect(await err(startMatch(db, 'A', a.id))).toBe('alone');
      expect((await joinMatch(db, 'C', a.inviteCode!)).seat).toBe(2);
      // 손님이 나가면 그 자리만 빕니다
      await leaveMatch(db, 'B', a.id);
      expect((await joinMatch(db, 'D', a.inviteCode!)).seat).toBe(1);
      expect((await joinMatch(db, 'E', a.inviteCode!)).seat).toBe(3);
      expect(await err(joinMatch(db, 'F', a.inviteCode!))).toBe('full');
      let v = await startMatch(db, 'A', a.id);
      expect(v.status).toBe('playing');
      const users = ['A', 'D', 'C', 'E'];
      // 남의 손패는 보이지 않습니다
      const tv = v.view as { myHand: number[]; handCounts: number[] };
      expect(tv.myHand).toHaveLength(8);
      expect(JSON.stringify(v.view)).not.toContain('decks');
      let guard = 0;
      while (v.status === 'playing' && guard++ < 200) {
        const who = users[v.toAct[0]];
        const me = await getMatchView(db, who, a.id);
        expect(await err(playMove(db, users[(v.toAct[0] + 1) % 4], a.id, me.legal[0]))).toBe('turn');
        v = await playMove(db, who, a.id, me.legal[0]);
      }
      expect(v.status).toBe('over');
      expect(v.moveCount).toBe(96);
      expect(v.result?.places).toHaveLength(4);
    });

    it('한 사람이 기권하면 그 사람이 꼴찌로 끝납니다', async () => {
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'number-trick', first: 'me', options: { players: '3' } });
      await joinMatch(db, 'B', a.inviteCode!);
      await joinMatch(db, 'C', a.inviteCode!);
      await startMatch(db, 'A', a.id);
      const v = await resign(db, 'B', a.id);
      expect(v.status).toBe('over');
      expect(v.result?.places?.[1]).toBe(3);
      expect(v.result?.reason).toBe('resign');
    });

    it('시간을 넘긴 사람이 꼴찌가 됩니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const T = Date.parse('2026-12-18T00:00:00Z');
      vi.setSystemTime(T);
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'number-trick', first: 'me', options: { players: '3' }, time: 'm30' });
      await joinMatch(db, 'B', a.inviteCode!);
      await joinMatch(db, 'C', a.inviteCode!);
      const s = await startMatch(db, 'A', a.id);
      expect(s.clock?.deadline).toEqual([T + 30_000, null, null]);
      vi.setSystemTime(T + 31_000);
      const v = await getMatchView(db, 'C', a.id);
      expect(v.result).toMatchObject({ reason: 'timeout', places: [3, 1, 1] });
      vi.useRealTimers();
    });

    it('DB의 1분 확인 작업이 쓸 시간 초과 결과(점수 순)를 수마다 미리 적어 둡니다', async () => {
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'number-trick', first: 'me', options: { players: '3' }, time: 'm30' });
      await joinMatch(db, 'B', a.inviteCode!);
      await joinMatch(db, 'C', a.inviteCode!);
      let v = await startMatch(db, 'A', a.id);
      expect(db.raw(a.id).timeout_results).toHaveLength(3);
      // 점수가 갈릴 때까지 몇 트릭 둡니다
      const users = ['A', 'B', 'C'];
      for (let i = 0; i < 15 && v.status === 'playing'; i++) {
        const who = users[v.toAct[0]];
        const me = await getMatchView(db, who, a.id);
        v = await playMove(db, who, a.id, me.legal[0]);
      }
      const m = db.raw(a.id);
      const loser = v.toAct[0];
      const pre = m.timeout_results![loser];
      expect(pre.places![loser]).toBe(3);
      expect(pre.reason).toBe('timeout');
      // 접속한 사람이 알아차렸을 때의 서버 판정과 똑같은 결과
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.now() + 31_000);
      const after = await getMatchView(db, users[(loser + 1) % 3], a.id);
      expect(after.result).toEqual(pre);
      vi.useRealTimers();
    });

    it('랭크전: 3인·4인 대기열이 따로이고, 다 모이면 시작합니다', async () => {
      const db = memStore();
      expect(await queueMatch(db, 'A', 'number-trick', Math.random, { players: '3' })).toMatchObject({ matched: null });
      expect(await queueMatch(db, 'B', 'number-trick', Math.random, { players: '4' })).toMatchObject({ matched: null });
      expect(await queueMatch(db, 'C', 'number-trick', Math.random, { players: '3' })).toMatchObject({ matched: null });
      const { matched } = await queueMatch(db, 'D', 'number-trick', Math.random, { players: '3' });
      expect(matched).not.toBeNull();
      expect(await queueMatch(db, 'A', 'number-trick', Math.random, { players: '3' })).toMatchObject({ matched });
      const v = await getMatchView(db, 'C', matched!);
      expect(v.names).toHaveLength(3);
      expect(v.ranked).toBe(true);
      expect(await queueMatch(db, 'B', 'number-trick', Math.random, { players: '4' })).toMatchObject({ matched: null });
    });
  });

  describe('시간 제한', () => {
    afterEach(() => vi.useRealTimers());
    const T0 = Date.parse('2026-12-16T00:00:00Z');

    it('한 수 30초: 시간이 지나면 차례인 사람이 시간 초과로 집니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me', time: 'm30' });
      await joinMatch(db, 'B', a.inviteCode!);
      const v0 = await startMatch(db, 'A', a.id);
      expect(v0.clock?.deadline).toEqual([T0 + 30_000, null]);
      vi.setSystemTime(T0 + 20_000);
      const v1 = await playMove(db, 'A', a.id, { i: 0, d: 5 });
      expect(v1.clock?.deadline).toEqual([null, T0 + 50_000]); // 상대의 30초가 새로 시작
      vi.setSystemTime(T0 + 50_001);
      expect(await err(playMove(db, 'B', a.id, (await getMatchView(db, 'B', a.id)).legal[0]))).toBe('status');
      const end = await getMatchView(db, 'A', a.id);
      expect(end.status).toBe('over');
      expect(end.result).toEqual({ winner: 0, reason: 'timeout' });
    });

    it('각자 3분: 내 차례에 쓴 시간만큼 줄어듭니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me', time: 't3' });
      await joinMatch(db, 'B', a.inviteCode!);
      await startMatch(db, 'A', a.id);
      vi.setSystemTime(T0 + 40_000);
      const v = await playMove(db, 'A', a.id, { i: 0, d: 5 });
      expect(v.clock?.bank).toEqual([140_000, null]);
      expect(v.clock?.deadline).toEqual([null, T0 + 40_000 + 180_000]);
    });

    it('동시에 행동할 때(포커 카드 제출) 아직 내지 않은 사람의 시계는 그대로 흐릅니다', () => {
      const tc = { kind: 'move', sec: 60 } as const;
      const start = advanceClock(tc, null, [0, 1], null, T0);
      expect([start.deadline0, start.deadline1]).toEqual([new Date(T0 + 60_000).toISOString(), new Date(T0 + 60_000).toISOString()]);
      const after = advanceClock(tc, start.clock, [1], 0, T0 + 10_000);
      expect([after.deadline0, after.deadline1]).toEqual([null, new Date(T0 + 60_000).toISOString()]);
    });

    it('비동기: 상대가 들어오면 바로 시작하고, 포커는 비동기로 열 수 없습니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'opp', time: 'a24' });
      const b = await joinMatch(db, 'B', a.inviteCode!);
      expect(b.status).toBe('playing');
      expect(b.timeControl).toEqual({ kind: 'async', hours: 24 });
      expect(b.clock?.deadline).toEqual([null, T0 + 24 * 3_600_000]);
      expect(await err(createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', time: 'a24' }))).toBe('time');
      expect(await err(createMatch(db, 'A', { game: 'sudoku-duel', first: 'me', time: 'x9' }))).toBe('time');
      // 게임별 선택지: 스도쿠는 각자 5분, 포커는 없음·턴당 60초·120초·각자 3·5·10분
      expect((await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me', time: 't5' })).timeControl).toEqual({ kind: 'total', sec: 300 });
      expect((await createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', time: 'm120' })).timeControl).toEqual({ kind: 'move', sec: 120 });
      expect(await err(createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', time: 'm30' }))).toBe('time');
      expect(await err(createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', time: 't7' }))).toBe('time');
      expect(await err(createMatch(db, 'A', { game: 'sudoku-duel', first: 'me', time: 'm120' }))).toBe('time');
    });

    it('랭크전은 각자 7분이고, 처음 열 때 시계가 걸립니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      await queueMatch(db, 'A', 'sudoku-duel');
      const { matched } = await queueMatch(db, 'B', 'sudoku-duel');
      const v = await getMatchView(db, 'B', matched!);
      expect(v.timeControl).toEqual({ kind: 'total', sec: 420 });
      expect(v.clock?.deadline.filter(Boolean)).toEqual([T0 + 420_000]);
    });

    it('랭크전은 모든 게임이 같은 각자 7분 하나로 고정입니다', () => {
      for (const game of Object.keys(LIVE_TIME_OPTIONS)) expect(TIME_PRESETS[rankedTime(game)]).toEqual({ kind: 'total', sec: 420 });
    });

    it('모든 게임에서 한 수 시간과 각자 시간을 고를 수 있습니다', async () => {
      const db = memStore();
      for (const game of Object.keys(LIVE_TIME_OPTIONS)) {
        const opts = LIVE_TIME_OPTIONS[game];
        expect(opts.some((k) => TIME_PRESETS[k].kind === 'move')).toBe(true);
        expect(opts.some((k) => TIME_PRESETS[k].kind === 'total')).toBe(true);
        const v = await createMatch(db, 'A', { game, first: 'me', time: 't5' });
        expect(v.timeControl).toEqual({ kind: 'total', sec: 300 });
      }
    });

    it('포커 각자 5분: 내 차례에 쓴 시간만 내 시계에서 줄어듭니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', time: 't5' }, mulberry32(3));
      await joinMatch(db, 'B', a.inviteCode!);
      const v0 = await startMatch(db, 'A', a.id);
      const first = v0.toAct[0];
      const who = first === 0 ? 'A' : 'B';
      vi.setSystemTime(T0 + 20_000);
      const legal = (await getMatchView(db, who, a.id)).legal;
      await playMove(db, who, a.id, legal[0]);
      const clock = db.raw(a.id).clock!;
      expect(clock.bank[first]).toBe(300_000 - 20_000);
      expect(clock.bank[1 - first]).toBe(300_000);
    });
  });

  describe('외통길', () => {
    afterEach(() => vi.useRealTimers());
    const T0 = Date.parse('2026-12-19T00:00:00Z');

    it('"막혔다!" 뒤 증명 3분은 시간 제한이 없어도 걸리고, 넘기면 선언한 사람이 이깁니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'oetonggil', first: 'me' });
      await joinMatch(db, 'B', a.inviteCode!);
      const v0 = await startMatch(db, 'A', a.id);
      expect(v0.clock).toBeNull();
      vi.setSystemTime(T0 + 5_000);
      const v1 = await playMove(db, 'A', a.id, { t: 'call' });
      expect(v1.clock?.deadline).toEqual([null, T0 + 5_000 + 180_000]);
      // 틀린 증명은 거절되고 대국은 그대로입니다
      expect(await err(playMove(db, 'B', a.id, { t: 'prove', cells: [[0, 5]] }))).toBe('illegal:proof');
      vi.setSystemTime(T0 + 5_000 + 180_001);
      const end = await getMatchView(db, 'B', a.id);
      expect(end.status).toBe('over');
      expect(end.result).toEqual({ winner: 0, reason: 'timeout' });
    });

    it('시간 제한은 없음·한 수 60초·3분·각자 시간, 랭크전은 각자 7분입니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      expect((await createMatch(db, 'A', { game: 'oetonggil', first: 'me', time: 'm180', options: { deck: 'draft' } })).timeControl).toEqual({ kind: 'move', sec: 180 });
      expect(await err(createMatch(db, 'A', { game: 'oetonggil', first: 'me', time: 'a24' }))).toBe('time');
      await queueMatch(db, 'A', 'oetonggil');
      const { matched } = await queueMatch(db, 'B', 'oetonggil');
      const v = await getMatchView(db, 'B', matched!);
      expect(v.timeControl).toEqual({ kind: 'total', sec: 420 });
      expect((v.view as { deck: string }).deck).toBe('basic');
    });
  });

  describe('랭크전 AI·배치·연결 끊김', () => {
    afterEach(() => vi.useRealTimers());
    const T0 = Date.parse('2026-12-19T00:00:00Z');

    it('배치 경기(시즌 첫 3판)는 쉬움·보통·어려움 AI와 차례로 바로 시작합니다', async () => {
      const db = memStore();
      for (const [n, level] of [[0, 'easy'], [1, 'normal'], [2, 'hard']] as const) {
        db.seasonGames.set('A', n);
        const r = await queueMatch(db, 'A', 'sudoku-duel', mulberry32(n + 1));
        expect(r.placement).toBe(n);
        const v = await getMatchView(db, 'A', r.matched!);
        expect(v.ranked).toBe(true);
        expect(v.bots?.[1 - v.seat]).toBe(level);
        expect(v.names[1 - v.seat]).toMatch(/^AI · /);
        // 이미 진행 중이면 새로 만들지 않고 그 대국을 돌려줍니다
        expect((await queueMatch(db, 'A', 'sudoku-duel')).matched).toBe(r.matched);
        await resign(db, 'A', r.matched!);
      }
    });

    it('배치 뒤에는 사람을 기다리다 원하면 레이팅 구간 AI와 둡니다', async () => {
      const db = memStore();
      db.ratings.set('A', 1650);
      expect((await queueMatch(db, 'A', 'oetonggil')).matched).toBeNull();
      const r = await queueMatch(db, 'A', 'oetonggil', Math.random, {}, true);
      expect(r.tier).toBe('hard');
      const v = await getMatchView(db, 'A', r.matched!);
      expect(v.bots?.[1 - v.seat]).toBe('hard');
      // 대기열에서 빠져 다른 사람과 짝지어지지 않습니다
      expect((await queueMatch(db, 'B', 'oetonggil')).matched).toBeNull();
    });

    it('AI 차례에는 서버에서 AI가 바로 두고, 끝까지 둘 수 있습니다 (3~4인 포함)', async () => {
      for (const [game, options] of [['sudoku-duel', {}], ['one-two-three-poker', {}], ['oetonggil', {}], ['number-trick', { players: '3' }]] as const) {
        const db = memStore();
        db.seasonGames.set('A', 0);
        const rng = mulberry32(7);
        const { matched } = await queueMatch(db, 'A', game, rng, options);
        let v = await getMatchView(db, 'A', matched!);
        for (let i = 0; i < 400 && v.status === 'playing'; i++) {
          expect(v.toAct).toContain(v.seat); // AI는 이미 두었고 내 차례만 남습니다
          v = await playMove(db, 'A', matched!, v.legal[Math.floor(rng() * v.legal.length)]);
        }
        expect(v.status).toBe('over');
        expect(v.result).not.toBeNull();
      }
    });

    it('랭크전에서 45초 넘게 연락이 없으면 연결 끊김으로 집니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      await queueMatch(db, 'A', 'sudoku-duel');
      const { matched } = await queueMatch(db, 'B', 'sudoku-duel');
      await getMatchView(db, 'B', matched!); // 시계·연결 확인 시작
      vi.setSystemTime(T0 + 30_000);
      const v1 = await getMatchView(db, 'B', matched!);
      expect(v1.status).toBe('playing');
      expect(v1.away?.[0]).toBe(30_000); // A가 30초째 연락 없음
      vi.setSystemTime(T0 + 46_000);
      const v2 = await getMatchView(db, 'B', matched!);
      expect(v2.status).toBe('over');
      expect(v2.result).toEqual({ winner: 1, reason: 'disconnect' });
    });

    it('친선 방은 연결 끊김 판정을 하지 않습니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
      await joinMatch(db, 'B', a.inviteCode!);
      await startMatch(db, 'A', a.id);
      vi.setSystemTime(T0 + 600_000);
      expect((await getMatchView(db, 'B', a.id)).status).toBe('playing');
    });
  });
});
