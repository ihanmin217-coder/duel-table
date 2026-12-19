import { describe, expect, it } from 'vitest';
import { closeMatchesFor, createMatch, getMatchView, joinMatch, matchOpponent, queueMatch, startMatch, ServiceError, type MatchRow, type Store } from '../src/server/service.js';

/** 신고·차단·이용 제한·탈퇴 정리에 필요한 만큼만 흉내 내는 저장소 */
function store(blocks: [string, string][] = [], restricted: string[] = []): Store {
  const matches = new Map<string, MatchRow>();
  let n = 0;
  return {
    async getMatch(id) { return structuredClone(matches.get(id) ?? null); },
    async getMatchByCode(code) { return structuredClone([...matches.values()].find((m) => m.invite_code === code) ?? null); },
    async insertMatch(row) {
      const m: MatchRow = { ranked: false, rating_change: null, clock: null, deadline0: null, deadline1: null, ...row, id: `m${++n}`, result: null, move_count: 0 };
      matches.set(m.id, m);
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
    async listMoves() { return []; },
    async insertMove() { return true; },
    async nicknames(ids) { return Object.fromEntries(ids.map((i) => [i, `닉-${i}`])); },
    async tryPair() { return null; },
    async unqueue() {},
    async rankStatus() { return { rating: 1500, seasonGames: 3 }; },
    async activeRanked() { return null; },
    async touch() {},
    async seen() { return [null, null, null, null]; },
    async blockedAmong(user, others) { return blocks.some(([a, b]) => (a === user && others.includes(b)) || (b === user && others.includes(a))); },
    async restricted(user) { return restricted.includes(user); },
  };
}

const err = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return (e as ServiceError).code; }
  return null;
};

describe('운영 준비: 차단·이용 제한·탈퇴', () => {
  it('차단한 사이는 어느 쪽이 차단했든 서로의 방에 들어갈 수 없습니다', async () => {
    const db = store([['A', 'B']]);
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
    expect(await err(joinMatch(db, 'B', a.inviteCode!))).toBe('blocked');
    const b = await createMatch(db, 'B', { game: 'sudoku-duel', first: 'me' });
    expect(await err(joinMatch(db, 'A', b.inviteCode!))).toBe('blocked');
    expect((await joinMatch(db, 'C', a.inviteCode!)).seat).toBe(1);
  });

  it('이용 제한된 계정은 방 만들기·참가·랭크 매칭을 할 수 없습니다', async () => {
    const db = store([], ['X']);
    expect(await err(createMatch(db, 'X', { game: 'sudoku-duel', first: 'me' }))).toBe('restricted');
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
    expect(await err(joinMatch(db, 'X', a.inviteCode!))).toBe('restricted');
    expect(await err(queueMatch(db, 'X', 'sudoku-duel'))).toBe('restricted');
  });

  it('신고·차단 상대는 같은 대국의 좌석으로만 찾습니다', async () => {
    const db = store();
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
    await joinMatch(db, 'B', a.inviteCode!);
    expect((await matchOpponent(db, 'A', a.id, 1)).target).toBe('B');
    expect(await err(matchOpponent(db, 'A', a.id, 0))).toBe('self');
    expect(await err(matchOpponent(db, 'C', a.id, 1))).toBe('seat');
  });

  it('탈퇴 전 정리: 진행 중인 대국은 기권, 만든 대기실은 닫힙니다', async () => {
    const db = store();
    const live = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
    await joinMatch(db, 'B', live.inviteCode!);
    await startMatch(db, 'A', live.id);
    const room = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
    await closeMatchesFor(db, 'A', [live.id, room.id]);
    const v = await getMatchView(db, 'B', live.id);
    expect(v.status).toBe('over');
    expect(v.result?.winner).toBe(1);
    expect((await db.getMatch(room.id))!.status).toBe('cancelled');
  });
});
