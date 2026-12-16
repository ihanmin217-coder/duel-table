import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RecordedMove, Seat } from '../src/core/game.js';
import { advanceClock, createMatch, replayMatch, joinMatch, getMatchView, leaveMatch, playMove, queueMatch, resign, startMatch, unqueueMatch, ServiceError, type MatchRow, type Store } from '../src/server/service.js';
import { mulberry32 } from '../src/core/game.js';

/** 메모리 저장소: 서버 함수의 Supabase 저장소와 같은 약속을 지킵니다 */
function memStore(): Store & { moves: Map<string, RecordedMove<unknown>[]> } {
  const matches = new Map<string, MatchRow>();
  const moves = new Map<string, RecordedMove<unknown>[]>();
  const queue: { user: string; game: string }[] = [];
  let n = 0;
  return {
    moves,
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
      const k = seat === 0 ? 'seat0' : 'seat1';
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
    async tryPair(game, user, config, seed, time) {
      const mine = [...matches.values()].find((m) => m.ranked && m.status === 'playing' && m.game === game && (m.seat0 === user || m.seat1 === user));
      if (mine) return mine.id;
      const i = queue.findIndex((q) => q.game === game && q.user !== user);
      if (i < 0) {
        if (!queue.some((q) => q.user === user)) queue.push({ user, game });
        return null;
      }
      const opp = queue[i].user;
      queue.splice(0, queue.length, ...queue.filter((q) => q.user !== opp && q.user !== user));
      const id = `m${++n}`;
      matches.set(id, { id, game, config, seed, seat0: opp, seat1: user, invite_code: null, status: 'playing', is_public: false, ranked: true, rating_change: null, time_control: time, clock: null, deadline0: null, deadline1: null, result: null, move_count: 0, created_by: opp });
      moves.set(id, []);
      return id;
    },
    async unqueue(user) { queue.splice(0, queue.length, ...queue.filter((q) => q.user !== user)); },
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
    expect(await queueMatch(db, 'A', 'sudoku-duel')).toEqual({ matched: null });
    expect(await queueMatch(db, 'C', 'one-two-three-poker')).toEqual({ matched: null }); // 다른 게임끼리는 안 묶임
    expect(await queueMatch(db, 'A', 'sudoku-duel')).toEqual({ matched: null }); // 다시 불러도 혼자
    const { matched } = await queueMatch(db, 'B', 'sudoku-duel');
    expect(matched).not.toBeNull();
    // 먼저 기다린 사람은 다음 확인 때 같은 대국을 받습니다
    expect(await queueMatch(db, 'A', 'sudoku-duel')).toEqual({ matched });
    const v = await getMatchView(db, 'A', matched!);
    expect(v.status).toBe('playing');
    expect(v.ranked).toBe(true);
    expect(v.seat).toBe(0);
    expect(v.inviteCode).toBeNull();
    await unqueueMatch(db, 'C');
    expect(await queueMatch(db, 'D', 'one-two-three-poker')).toEqual({ matched: null });
    expect(await err(queueMatch(db, 'A', 'nope'))).toBe('game');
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
      // 게임별 선택지: 스도쿠는 각자 5분, 포커는 없음·턴당 60초·120초
      expect((await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me', time: 't5' })).timeControl).toEqual({ kind: 'total', sec: 300 });
      expect((await createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', time: 'm120' })).timeControl).toEqual({ kind: 'move', sec: 120 });
      expect(await err(createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', time: 'm30' }))).toBe('time');
      expect(await err(createMatch(db, 'A', { game: 'one-two-three-poker', first: 'me', time: 't3' }))).toBe('time');
      expect(await err(createMatch(db, 'A', { game: 'sudoku-duel', first: 'me', time: 'm120' }))).toBe('time');
    });

    it('랭크전은 한 수 60초이고, 처음 열 때 시계가 걸립니다', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(T0);
      const db = memStore();
      await queueMatch(db, 'A', 'sudoku-duel');
      const { matched } = await queueMatch(db, 'B', 'sudoku-duel');
      const v = await getMatchView(db, 'B', matched!);
      expect(v.timeControl).toEqual({ kind: 'move', sec: 60 });
      expect(v.clock?.deadline.filter(Boolean)).toEqual([T0 + 60_000]);
    });
  });
});
