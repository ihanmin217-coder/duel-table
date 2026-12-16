/**
 * 온라인 대국의 판정 규칙 (저장소와 무관한 순수 로직).
 * Supabase 서버 함수(supabase/functions/match)가 이 코드를 묶어서 씁니다.
 *
 * - 브라우저가 보낸 수는 엔진으로 검사한 뒤에만 저장합니다.
 * - 상태 전체는 브라우저로 보내지 않고, 요청한 사람 좌석의 view만 보냅니다.
 */
import { replay, type GameResult, type RecordedMove, type Seat } from '../core/game.js';
import { GAME_SPECS } from '../games/index.js';

export interface MatchRow {
  id: string;
  game: string;
  config: unknown;
  seed: number;
  seat0: string | null;
  seat1: string | null;
  invite_code: string | null;
  status: 'waiting' | 'playing' | 'over' | 'cancelled';
  is_public: boolean;
  /** 랜덤 매칭으로 만든 랭크전 */
  ranked: boolean;
  /** 랭크전이 끝난 뒤 좌석별 점수 변화 (DB 트리거가 채움) */
  rating_change: number[] | null;
  result: GameResult | null;
  move_count: number;
  created_by: string;
}

/** 저장소. 서버 함수에서는 Supabase, 테스트에서는 메모리로 구현합니다 */
export interface Store {
  getMatch(id: string): Promise<MatchRow | null>;
  getMatchByCode(code: string): Promise<MatchRow | null>;
  insertMatch(row: Omit<MatchRow, 'id' | 'result' | 'move_count' | 'ranked' | 'rating_change'>): Promise<MatchRow>;
  /** 빈 자리에 앉힙니다. 이미 차 있으면 false */
  takeSeat(id: string, seat: Seat, user: string): Promise<boolean>;
  updateMatch(id: string, patch: Partial<MatchRow>): Promise<void>;
  listMoves(id: string): Promise<RecordedMove<unknown>[]>;
  /** n번째 수를 저장합니다. 같은 n이 이미 있으면(동시에 둔 경우) false */
  insertMove(id: string, n: number, seat: Seat, move: unknown): Promise<boolean>;
  nicknames(ids: string[]): Promise<Record<string, string>>;
  /** 같은 게임을 기다리는 사람이 있으면 바로 랭크전을 만들어 id를 돌려주고, 없으면 대기열에 넣고 null */
  tryPair(game: string, user: string, config: unknown, seed: number): Promise<string | null>;
  unqueue(user: string): Promise<void>;
}

export class ServiceError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

export interface MatchView {
  id: string;
  game: string;
  status: MatchRow['status'];
  /** 요청한 사람의 좌석 */
  seat: Seat;
  /** 좌석별 닉네임 (빈 자리는 null) */
  names: (string | null)[];
  view: unknown;
  /** 지금 내가 둘 수 있는 수 (내 차례가 아니면 빈 배열) */
  legal: unknown[];
  toAct: Seat[];
  result: GameResult | null;
  moveCount: number;
  /** 대기실(시작 전)에서만 보이는 방 코드 */
  inviteCode: string | null;
  /** 내가 방장인지 */
  host: boolean;
  /** 로비 방 목록에 보이는 공개 방인지 */
  isPublic: boolean;
  ranked: boolean;
  /** 랭크전이 끝난 뒤 [0번 좌석, 1번 좌석] 점수 변화 */
  ratingChange: number[] | null;
}

const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** 방 코드: 헷갈리는 글자(0·O, 1·I)를 뺀 6자리 */
export function newInviteCode(rand: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ABC[Math.floor(rand() * CODE_ABC.length)];
  return s;
}

function spec(game: string) {
  const g = GAME_SPECS[game];
  if (!g) throw new ServiceError('game', '없는 게임입니다.');
  return g;
}

function seatOf(m: MatchRow, user: string): Seat | null {
  if (m.seat0 === user) return 0;
  if (m.seat1 === user) return 1;
  return null;
}

export async function createMatch(
  db: Store,
  user: string,
  input: { game: string; first: 'me' | 'opp' | 'random'; options?: Record<string, string>; public?: boolean },
  rand: () => number = Math.random,
): Promise<MatchView> {
  const g = spec(input.game);
  // 만든 사람은 0번 좌석. 선은 선택에 따라 정합니다.
  const first: Seat = input.first === 'me' ? 0 : input.first === 'opp' ? 1 : rand() < 0.5 ? 0 : 1;
  const config = g.makeConfig(first, input.options ?? {});
  const row = await db.insertMatch({
    game: input.game,
    config,
    seed: Math.floor(rand() * 2 ** 31),
    seat0: user,
    seat1: null,
    invite_code: newInviteCode(rand),
    status: 'waiting',
    is_public: input.public === true,
    created_by: user,
  });
  return getMatchView(db, user, row.id);
}

/** 방 코드로 대기실에 들어갑니다. 대국은 방장이 시작합니다 */
export async function joinMatch(db: Store, user: string, code: string): Promise<MatchView> {
  const m = await db.getMatchByCode(code.replace(/\s/g, '').toUpperCase());
  if (!m || m.status !== 'waiting') throw new ServiceError('code', '방 코드를 찾을 수 없습니다.', 404);
  if (seatOf(m, user) !== null) return getMatchView(db, user, m.id);
  if (m.seat1 !== null) throw new ServiceError('full', '이미 두 사람이 모두 들어온 방입니다.', 409);
  if (!(await db.takeSeat(m.id, 1, user))) throw new ServiceError('full', '이미 두 사람이 모두 들어온 방입니다.', 409);
  await db.updateMatch(m.id, {}); // 방장 화면이 알아차리도록 갱신 시각만 바꿉니다
  return getMatchView(db, user, m.id);
}

/** 방장이 대국을 시작합니다 */
export async function startMatch(db: Store, user: string, id: string): Promise<MatchView> {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError('match', '방을 찾을 수 없습니다.', 404);
  if (m.created_by !== user) throw new ServiceError('host', '방장만 시작할 수 있습니다.', 403);
  if (m.status !== 'waiting') throw new ServiceError('status', '이미 시작했거나 닫힌 방입니다.');
  if (!m.seat1) throw new ServiceError('alone', '상대가 들어와야 시작할 수 있습니다.');
  await db.updateMatch(id, { status: 'playing', invite_code: null });
  return getMatchView(db, user, id);
}

/** 대기실에서 나가기: 손님은 자리를 비우고, 방장이 나가면 방이 닫힙니다 */
export async function leaveMatch(db: Store, user: string, id: string): Promise<MatchView | null> {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError('match', '방을 찾을 수 없습니다.', 404);
  const seat = seatOf(m, user);
  if (seat === null) throw new ServiceError('seat', '이 방의 참가자가 아닙니다.', 403);
  if (m.status !== 'waiting') throw new ServiceError('status', '대국 중에는 기권으로 나갈 수 있습니다.');
  if (m.created_by === user) {
    await db.updateMatch(id, { status: 'cancelled', invite_code: null });
  } else {
    await db.updateMatch(id, { seat1: null });
  }
  return null;
}

async function load(db: Store, user: string, id: string) {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError('match', '대국을 찾을 수 없습니다.', 404);
  const seat = seatOf(m, user);
  if (seat === null) throw new ServiceError('seat', '이 대국의 참가자가 아닙니다.', 403);
  const g = spec(m.game);
  const moves = await db.listMoves(id);
  const state = replay(g.def, m.config, m.seed, moves);
  return { m, seat, g, moves, state };
}

async function toView(db: Store, m: MatchRow, seat: Seat, def: (typeof GAME_SPECS)[string]['def'], state: unknown, moveCount: number): Promise<MatchView> {
  const ids = [m.seat0, m.seat1].filter((x): x is string => !!x);
  const nick = await db.nicknames(ids);
  const playing = m.status === 'playing';
  const toAct: Seat[] = playing ? def.toAct(state) : [];
  return {
    id: m.id,
    game: m.game,
    status: m.status,
    seat,
    names: [m.seat0, m.seat1].map((u) => (u ? nick[u] ?? '이름 없음' : null)),
    view: def.view(state, seat),
    legal: toAct.includes(seat) ? def.legalMoves(state, seat) : [],
    toAct,
    result: m.result ?? def.result(state),
    moveCount,
    inviteCode: m.status === 'waiting' ? m.invite_code : null,
    host: m.created_by === (seat === 0 ? m.seat0 : m.seat1),
    isPublic: m.is_public,
    ranked: m.ranked,
    ratingChange: m.rating_change ?? null,
  };
}

export async function getMatchView(db: Store, user: string, id: string): Promise<MatchView> {
  const { m, seat, g, moves, state } = await load(db, user, id);
  return toView(db, m, seat, g.def, state, moves.length);
}

export async function playMove(db: Store, user: string, id: string, move: unknown): Promise<MatchView> {
  // 동시 행동(포커 카드 제출) 때 두 사람이 같은 순번에 저장하려 하면 한쪽이 다시 시도합니다.
  for (let attempt = 0; attempt < 4; attempt++) {
    const { m, seat, g, moves, state } = await load(db, user, id);
    if (m.status !== 'playing') throw new ServiceError('status', m.status === 'waiting' ? '상대가 아직 들어오지 않았습니다.' : '끝난 대국입니다.');
    if (!g.def.toAct(state).includes(seat)) throw new ServiceError('turn', '지금은 내 차례가 아닙니다.');
    const r = g.def.play(state, seat, move);
    if (!r.ok) throw new ServiceError(`illegal:${r.reason}`, '규칙에 맞지 않는 수입니다.');
    if (!(await db.insertMove(id, moves.length, seat, move))) continue;
    const result = g.def.result(r.state);
    const patch: Partial<MatchRow> = { move_count: moves.length + 1 };
    if (result) Object.assign(patch, { status: 'over', result });
    await db.updateMatch(id, patch);
    // 랭크전이 끝났으면 DB가 계산한 점수 변화를 다시 읽어 옵니다
    const after = result && m.ranked ? (await db.getMatch(id)) ?? { ...m, ...patch } : { ...m, ...patch };
    return toView(db, after, seat, g.def, r.state, moves.length + 1);
  }
  throw new ServiceError('busy', '잠시 후 다시 시도해 주세요.', 409);
}

/** 기권: 상대 승리로 끝냅니다 */
export async function resign(db: Store, user: string, id: string): Promise<MatchView> {
  const { m, seat, g, state, moves } = await load(db, user, id);
  if (m.status !== 'playing') throw new ServiceError('status', '끝난 대국입니다.');
  const result: GameResult = { winner: seat === 0 ? 1 : 0, reason: 'resign' };
  await db.updateMatch(id, { status: 'over', result });
  const after = m.ranked ? (await db.getMatch(id)) ?? { ...m, status: 'over' as const, result } : { ...m, status: 'over' as const, result };
  return toView(db, after, seat, g.def, state, moves.length);
}

/**
 * 랜덤 매칭: 같은 게임을 기다리는 사람과 바로 랭크전을 시작합니다.
 * 상대가 없으면 대기열에 남고, 화면이 몇 초마다 다시 불러 기다리는 중임을 알립니다.
 * 랭크전은 기본 설정(선 무작위)으로만 합니다.
 */
export async function queueMatch(db: Store, user: string, game: string, rand: () => number = Math.random): Promise<{ matched: string | null }> {
  const g = spec(game);
  const first: Seat = rand() < 0.5 ? 0 : 1;
  const matched = await db.tryPair(game, user, g.makeConfig(first, {}), Math.floor(rand() * 2 ** 31));
  return { matched };
}

export async function unqueueMatch(db: Store, user: string): Promise<void> {
  await db.unqueue(user);
}
