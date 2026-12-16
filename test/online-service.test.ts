import { describe, expect, it } from 'vitest';
import type { RecordedMove, Seat } from '../src/core/game.js';
import { createMatch, joinMatch, getMatchView, playMove, resign, ServiceError, type MatchRow, type Store } from '../src/server/service.js';
import { mulberry32 } from '../src/core/game.js';

/** 메모리 저장소: 서버 함수의 Supabase 저장소와 같은 약속을 지킵니다 */
function memStore(): Store & { moves: Map<string, RecordedMove<unknown>[]> } {
  const matches = new Map<string, MatchRow>();
  const moves = new Map<string, RecordedMove<unknown>[]>();
  let n = 0;
  return {
    moves,
    async getMatch(id) { return structuredClone(matches.get(id) ?? null); },
    async getMatchByCode(code) { return structuredClone([...matches.values()].find((m) => m.invite_code === code) ?? null); },
    async insertMatch(row) {
      const m: MatchRow = { ...row, id: `m${++n}`, result: null, move_count: 0 };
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
  };
}

const err = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { return (e as ServiceError).code; }
  return null;
};

describe('온라인 대국 서비스', () => {
  it('초대 코드로 들어오면 대국이 시작되고, 코드는 사라집니다', async () => {
    const db = memStore();
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' }, mulberry32(1));
    expect(a.status).toBe('waiting');
    expect(a.inviteCode).toMatch(/^[A-Z2-9]{8}$/);
    expect(await err(playMove(db, 'A', a.id, { i: 0, d: 1 }))).toBe('status');
    const b = await joinMatch(db, 'B', a.inviteCode!.toLowerCase());
    expect(b.seat).toBe(1);
    expect(b.status).toBe('playing');
    expect(b.names).toEqual(['닉-A', '닉-B']);
    expect(await err(joinMatch(db, 'C', a.inviteCode!))).toBe('code');
    expect(await err(getMatchView(db, 'C', a.id))).toBe('seat');
  });

  it('차례와 규칙을 서버에서 검사합니다', async () => {
    const db = memStore();
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'me' });
    await joinMatch(db, 'B', a.inviteCode!);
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
  });

  it('기권하면 상대 승리로 끝납니다', async () => {
    const db = memStore();
    const a = await createMatch(db, 'A', { game: 'sudoku-duel', first: 'opp' });
    await joinMatch(db, 'B', a.inviteCode!);
    const v = await resign(db, 'B', a.id);
    expect(v.result).toEqual({ winner: 0, reason: 'resign' });
    expect(v.status).toBe('over');
  });
});
