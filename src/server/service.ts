/**
 * 온라인 대국의 판정 규칙 (저장소와 무관한 순수 로직).
 * Supabase 서버 함수(supabase/functions/match)가 이 코드를 묶어서 씁니다.
 *
 * - 브라우저가 보낸 수는 엔진으로 검사한 뒤에만 저장합니다.
 * - 상태 전체는 브라우저로 보내지 않고, 요청한 사람 좌석의 view만 보냅니다.
 */
import { mulberry32, replay, type BotLevel, type GameResult, type RecordedMove, type Seat } from '../core/game.js';
import { GAME_SPECS, seatCount, type GameSpec } from '../games/index.js';

/**
 * 시간 규칙. 실시간은 짧은 시계가 붙은 턴제이고, 비동기는 긴 시계가 붙은 턴제입니다.
 * - move: 한 수마다 sec초
 * - total: 각자 sec초 (내 차례일 때만 줄어듦)
 * - async: 한 수마다 hours시간 (비동기 대국, 친선전만)
 */
export type TimeControl =
  | { kind: 'none' }
  | { kind: 'move'; sec: number }
  | { kind: 'total'; sec: number }
  | { kind: 'async'; hours: number };

/** 시계 상태: 좌석별로 지금 차례가 시작된 시각과 (각자 시간일 때) 남은 시간, 단위 ms */
export interface Clock {
  since: (number | null)[];
  bank: number[];
}

/** 방을 만들 때 고를 수 있는 시간 규칙 (기획서: 한 수 30초·60초, 각자 3분·10분, 비동기 12·24·72시간) */
export const TIME_PRESETS: Record<string, TimeControl> = {
  none: { kind: 'none' },
  m30: { kind: 'move', sec: 30 },
  m60: { kind: 'move', sec: 60 },
  m120: { kind: 'move', sec: 120 },
  m180: { kind: 'move', sec: 180 },
  t3: { kind: 'total', sec: 180 },
  t5: { kind: 'total', sec: 300 },
  t7: { kind: 'total', sec: 420 },
  t10: { kind: 'total', sec: 600 },
  a12: { kind: 'async', hours: 12 },
  a24: { kind: 'async', hours: 24 },
  a72: { kind: 'async', hours: 72 },
};
/**
 * 게임별로 고를 수 있는 실시간 시간 규칙 (사용자 결정 2026-12-16).
 * 2026-12-19 사용자 요청: 모든 게임에 한 수 시간 말고 각자 시간(체스 시계식)도 고를 수 있게 했습니다.
 */
export const LIVE_TIME_OPTIONS: Record<string, string[]> = {
  'sudoku-duel': ['none', 'm30', 'm60', 't3', 't5', 't10'],
  'one-two-three-poker': ['none', 'm60', 'm120', 't3', 't5', 't10'],
  'number-trick': ['none', 'm30', 'm60', 't3', 't5', 't10'],
  oetonggil: ['none', 'm60', 'm180', 't3', 't5', 't10'],
};
/** 비동기 한 수 시간 */
export const ASYNC_TIME_OPTIONS = ['a12', 'a24', 'a72'];
/**
 * 랜덤 매칭(랭크전)의 시간 규칙. 사용자 결정(2026-12-19): 랭크전은 각자 시간 하나로 고정(5~10분 범위).
 * 값은 내가 정한 각자 7분, 모든 게임 같음.
 */
export const RANKED_TIME = 't7';
/** 게임별 랭크전 시간 규칙 (없으면 RANKED_TIME). 지금은 모든 게임이 같은 값을 씁니다 */
export const RANKED_TIME_BY_GAME: Record<string, string> = {};
export const rankedTime = (game: string): string => RANKED_TIME_BY_GAME[game] ?? RANKED_TIME;
/** 랭크전에서 고를 수 있는 설정 (넘버 트릭: 3인·4인 대기열이 따로) */
export const RANKED_OPTIONS: Record<string, (o: Record<string, string>) => Record<string, string>> = {
  'number-trick': (o) => ({ players: o.players === '3' ? '3' : '4' }),
};
/** 랭크전에서 레이팅이 높은 사람이 첫 판 선을 잡는 게임 (사용자 결정 2026-12-19). 같으면 무작위 */
export const RATING_FIRST_GAMES = ['one-two-three-poker'];
/** 배치 경기 판 수 (시즌마다 다시). 배치 중에는 AI와 쉬움·보통·어려움 순서로 둡니다 (사용자 결정 2026-12-19) */
export const PLACEMENT_GAMES = 3;
export const PLACEMENT_BOTS: BotLevel[] = ['easy', 'normal', 'hard'];
/** AI의 고정 레이팅 (순위표에는 오르지 않습니다). DB의 apply_rating과 같은 값 */
export const BOT_RATING: Record<BotLevel, number> = { easy: 1300, normal: 1500, hard: 1700 };
export const BOT_LABEL: Record<BotLevel, string> = { easy: '쉬움', normal: '보통', hard: '어려움' };
/** 레이팅 구간별 AI: 1400 미만 쉬움, 1600 미만 보통, 그 위 어려움 */
export const botTier = (rating: number): BotLevel => (rating < 1400 ? 'easy' : rating < 1600 ? 'normal' : 'hard');
/** 배치가 끝난 뒤 사람을 이만큼 기다리면 화면이 구간 AI와 두기를 권합니다 (ms) */
export const BOT_OFFER_MS = 20_000;
/** 랭크전에서 이만큼 서버에 연락이 없으면 연결 끊김 패배 (사용자 요청: 30초~1분) */
export const DISCONNECT_MS = 45_000;

/** 비동기 대국을 열 수 있는 게임. 포커는 한 판에 행동이 많아 실시간만 엽니다 (기획서 제안) */
export const ASYNC_GAMES = ['sudoku-duel'];

export function limitMs(tc: TimeControl, clock: Clock, seat: Seat): number {
  if (tc.kind === 'move') return tc.sec * 1000;
  if (tc.kind === 'async') return tc.hours * 3_600_000;
  if (tc.kind === 'total') return clock.bank[seat];
  return Infinity;
}

/**
 * 한 수가 끝난 뒤(또는 대국 시작 때, mover=null) 시계를 넘깁니다.
 * 동시에 행동하는 게임(포커 카드 제출)에서는 아직 행동하지 않은 사람의 시계가 그대로 흐릅니다.
 */
export function advanceClock(tc: TimeControl, clock: Clock | null, toAct: Seat[], mover: Seat | null, now: number, seats = 2) {
  if (tc.kind === 'none') return { clock: null, ...noDeadlines(seats) };
  const all = Array.from({ length: seats }, (_, p) => p as Seat);
  const c: Clock = clock ? structuredClone(clock) : { since: all.map(() => null), bank: all.map(() => (tc.kind === 'total' ? tc.sec * 1000 : 0)) };
  if (mover !== null && tc.kind === 'total' && c.since[mover] !== null) c.bank[mover] = Math.max(0, c.bank[mover] - (now - c.since[mover]!));
  for (const p of all) {
    if (!toAct.includes(p)) c.since[p] = null;
    else if (c.since[p] === null || p === mover) c.since[p] = now;
  }
  const dl = (p: Seat) => (c.since[p] === null ? null : new Date(c.since[p]! + limitMs(tc, c, p)).toISOString());
  return { clock: c, ...(Object.fromEntries(all.map((p) => [DEADLINE_COLS[p], dl(p)])) as Deadlines) };
}

export const SEAT_COLS = ['seat0', 'seat1', 'seat2', 'seat3'] as const;
export const DEADLINE_COLS = ['deadline0', 'deadline1', 'deadline2', 'deadline3'] as const;
type Deadlines = { deadline0: string | null; deadline1: string | null; deadline2?: string | null; deadline3?: string | null };

/** 게임이 정한 강제 제한 시간(외통길 길 증명 3분)이 있으면 그 사람의 마감을 덮어씁니다 */
export function withForcedLimit<P extends object>(g: GameSpec, state: unknown, patch: P, now: number): P {
  const ms = g.forcedLimitMs?.(state);
  if (ms == null) return patch;
  const out = { ...patch } as Record<string, unknown>;
  for (const p of g.def.toAct(state)) out[DEADLINE_COLS[p]] = new Date(now + ms).toISOString();
  return out as unknown as P;
}

/** 마감을 모두 지웁니다 (대국이 끝났을 때) */
export function noDeadlines(seats = 2): Deadlines {
  return Object.fromEntries(DEADLINE_COLS.slice(0, Math.max(2, seats)).map((k) => [k, null])) as unknown as Deadlines;
}

/** 좌석별 사용자 id (빈 자리는 null) */
export function seatIds(m: MatchRow): (string | null)[] {
  return SEAT_COLS.slice(0, m.seats ?? 2).map((k) => m[k] ?? null);
}

export function deadlinesOf(m: Pick<MatchRow, 'deadline0' | 'deadline1' | 'deadline2' | 'deadline3' | 'seats'>): (string | null)[] {
  return DEADLINE_COLS.slice(0, m.seats ?? 2).map((k) => m[k] ?? null);
}

/** 3인 이상 대국에서 가장 먼저 마감을 넘긴 좌석 */
export function timeoutLoser(m: Pick<MatchRow, 'deadline0' | 'deadline1' | 'deadline2' | 'deadline3' | 'seats'>, now: number): Seat | null {
  const d = deadlinesOf(m).map((x) => (x ? Date.parse(x) : Infinity));
  const min = Math.min(...d);
  return min < now ? (d.indexOf(min) as Seat) : null;
}

/** 시간을 넘긴 사람이 있으면 결과. 둘 다 넘겼으면 먼저 넘긴 사람이 집니다 */
export function timeoutResult(m: Pick<MatchRow, 'deadline0' | 'deadline1'>, now: number): GameResult | null {
  const d = [m.deadline0, m.deadline1].map((x) => (x ? Date.parse(x) : Infinity));
  if (Math.min(d[0], d[1]) >= now) return null;
  const winner: Seat | null = d[0] < d[1] ? 1 : d[1] < d[0] ? 0 : null;
  return { winner, reason: 'timeout' };
}

export interface MatchRow {
  id: string;
  game: string;
  config: unknown;
  seed: number;
  seat0: string | null;
  seat1: string | null;
  /** 3인 이상 게임의 좌석 */
  seat2?: string | null;
  seat3?: string | null;
  /** 좌석 수 (기본 2) */
  seats?: number;
  invite_code: string | null;
  status: 'waiting' | 'playing' | 'over' | 'cancelled';
  is_public: boolean;
  /** 랜덤 매칭으로 만든 랭크전 */
  ranked: boolean;
  /** 랭크전이 끝난 뒤 좌석별 점수 변화 (DB 트리거가 채움) */
  rating_change: number[] | null;
  time_control: TimeControl;
  clock: Clock | null;
  /** 좌석별 이번 차례 마감 시각 (DB의 시간 초과 작업도 이 값을 봅니다) */
  deadline0: string | null;
  deadline1: string | null;
  deadline2?: string | null;
  deadline3?: string | null;
  /**
   * 3인 이상 대국: 좌석별로 "지금 그 사람이 시간을 넘기면 나올 결과".
   * 아무도 접속해 있지 않을 때 DB의 1분 확인 작업이 서버 판정과 같은 결과를 쓰도록 수마다 미리 계산해 둡니다.
   */
  timeout_results?: GameResult[] | null;
  /** 좌석별 AI 수준 (사람 자리는 null). AI 자리는 seatN이 비어 있습니다 */
  bots?: (BotLevel | null)[] | null;
  result: GameResult | null;
  move_count: number;
  created_by: string;
}

/** 저장소. 서버 함수에서는 Supabase, 테스트에서는 메모리로 구현합니다 */
export interface Store {
  getMatch(id: string): Promise<MatchRow | null>;
  getMatchByCode(code: string): Promise<MatchRow | null>;
  insertMatch(row: Omit<MatchRow, 'id' | 'result' | 'move_count' | 'ranked' | 'rating_change' | 'clock' | 'deadline0' | 'deadline1' | 'deadline2' | 'deadline3' | 'timeout_results'> & { ranked?: boolean }): Promise<MatchRow>;
  /** 빈 자리에 앉힙니다. 이미 차 있으면 false */
  takeSeat(id: string, seat: Seat, user: string): Promise<boolean>;
  updateMatch(id: string, patch: Partial<MatchRow>): Promise<void>;
  listMoves(id: string): Promise<RecordedMove<unknown>[]>;
  /** n번째 수를 저장합니다. 같은 n이 이미 있으면(동시에 둔 경우) false */
  insertMove(id: string, n: number, seat: Seat, move: unknown): Promise<boolean>;
  nicknames(ids: string[]): Promise<Record<string, string>>;
  /**
   * 같은 게임·인원을 기다리는 사람이 size-1명 있으면 바로 랭크전을 만들어 id를 돌려주고, 없으면 대기열에 넣고 null.
   * ratingFirst이면 레이팅이 높은 사람부터 0번 좌석에 앉힙니다 (같으면 무작위)
   */
  tryPair(game: string, user: string, config: unknown, seed: number, time: TimeControl, size: number, ratingFirst: boolean): Promise<string | null>;
  unqueue(user: string): Promise<void>;
  /** 이번 시즌 이 게임의 내 레이팅과 판 수 (시즌이 바뀌었으면 먼저 넘깁니다). 기록이 없으면 1500, 0 */
  rankStatus(user: string, game: string): Promise<{ rating: number; seasonGames: number }>;
  /** 내가 앉은 진행 중인 랭크전 (이 게임) */
  activeRanked(user: string, game: string): Promise<string | null>;
  /** 랭크전 연결 확인: 좌석들의 마지막 연락 시각을 지금으로 */
  touch(id: string, seats: Seat[]): Promise<void>;
  /** 좌석별 마지막 연락 시각(ms). 기록이 없으면 null */
  seen(id: string): Promise<(number | null)[]>;
  /** 운영 준비: user와 others 중 누군가가 서로 차단한 사이인지 (없으면 검사하지 않음) */
  blockedAmong?(user: string, others: string[]): Promise<boolean>;
  /** 운영자가 이용을 제한한 계정인지 (없으면 검사하지 않음) */
  restricted?(user: string): Promise<boolean>;
}

/** 운영자가 이용을 제한한 계정은 방 만들기·참가·랭크 매칭을 할 수 없습니다 */
export async function ensureAllowed(db: Store, user: string): Promise<void> {
  if (db.restricted && (await db.restricted(user))) throw new ServiceError('restricted', '운영 정책에 따라 이용이 제한된 계정입니다. 문의는 이용약관의 연락처로 해 주세요.', 403);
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
  /** 랭크전이 끝난 뒤 좌석별 점수 변화 */
  ratingChange: number[] | null;
  timeControl: TimeControl;
  /** 좌석별 마감 시각(ms)과, 각자 시간일 때 차례가 아닌 사람의 남은 시간(ms) */
  clock: { deadline: (number | null)[]; bank: (number | null)[]; now: number } | null;
  /** 랭크전: 좌석별로 연락이 끊긴 지 얼마나 됐는지(ms, 10초 넘을 때만). 연결 끊김 경고용 */
  away: (number | null)[] | null;
  /** 좌석별 AI 수준 (사람 자리는 null) */
  bots: (BotLevel | null)[] | null;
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

/** 좌석별 이름: 사람은 닉네임, AI는 'AI · 보통' */
async function seatNames(db: Store, m: MatchRow): Promise<(string | null)[]> {
  const all = seatIds(m);
  const nick = await db.nicknames(all.filter((x): x is string => !!x));
  return all.map((u, p) => {
    const b = m.bots?.[p];
    if (b) return `AI · ${BOT_LABEL[b]}`;
    return u ? nick[u] ?? '이름 없음' : null;
  });
}

const humanSeats = (m: MatchRow): Seat[] => seatIds(m).flatMap((u, p) => (u && !m.bots?.[p] ? [p as Seat] : []));

/**
 * AI 차례면 AI가 바로 둡니다 (서버에서). 사람 차례가 오거나 대국이 끝날 때까지.
 * 난수는 대국 씨앗과 수 번호로 정해, 같은 대국은 늘 같게 재현됩니다.
 */
async function runBots(db: Store, m: MatchRow, g: GameSpec, state: unknown, n: number): Promise<{ state: unknown; n: number }> {
  if (!m.bots?.some(Boolean) || !g.def.bot) return { state, n };
  for (let guard = 0; guard < 500 && !g.def.result(state); guard++) {
    const seat = g.def.toAct(state).find((p: Seat) => m.bots?.[p]);
    if (seat === undefined) break;
    const mv = g.def.bot(state, seat, m.bots[seat]!, mulberry32((m.seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0));
    if (mv == null) break;
    const r = g.def.play(state, seat, mv);
    if (!r.ok) break;
    if (!(await db.insertMove(m.id, n, seat, mv))) break;
    state = r.state;
    n++;
  }
  return { state, n };
}

function seatOf(m: MatchRow, user: string): Seat | null {
  const i = seatIds(m).indexOf(user);
  return i < 0 ? null : (i as Seat);
}

/** 한 사람이 기권·시간 초과로 빠질 때의 결과. 2인 게임은 상대 승리 */
function forfeit(g: GameSpec, state: unknown, loser: Seat, seats: number, reason: string): GameResult {
  if (seats === 2) return { winner: loser === 0 ? 1 : 0, reason };
  if (g.forfeit) return g.forfeit(state, loser, reason);
  return { winner: null, reason, places: Array.from({ length: seats }, (_, p) => (p === loser ? seats : 1)) };
}

/** 시계를 넘기고, 3인 이상이면 좌석별 시간 초과 결과도 함께 적어 둡니다 */
function clockPatch(g: GameSpec, m: MatchRow, state: unknown, clock: Clock | null, mover: Seat | null, now: number): Partial<MatchRow> {
  const n = m.seats ?? 2;
  const patch: Partial<MatchRow> = withForcedLimit(g, state, advanceClock(m.time_control, clock, g.def.toAct(state), mover, now, n), now);
  if (n > 2) patch.timeout_results = m.time_control.kind === 'none' ? null : Array.from({ length: n }, (_, p) => forfeit(g, state, p as Seat, n, 'timeout'));
  return patch;
}

export async function createMatch(
  db: Store,
  user: string,
  input: { game: string; first: 'me' | 'opp' | 'random'; options?: Record<string, string>; public?: boolean; time?: string },
  rand: () => number = Math.random,
): Promise<MatchView> {
  await ensureAllowed(db, user);
  const g = spec(input.game);
  const seats = seatCount(g, g.makeConfig(0, input.options ?? {}));
  // 만든 사람은 0번 좌석. 선은 선택에 따라 정합니다.
  const first: Seat = input.first === 'me' ? 0 : input.first === 'opp' ? 1 : Math.floor(rand() * seats);
  const config = g.makeConfig(first, input.options ?? {});
  const time = TIME_PRESETS[input.time ?? 'none'];
  if (time?.kind === 'async' && !ASYNC_GAMES.includes(input.game)) throw new ServiceError('time', '이 게임은 비동기 대국을 열지 않습니다.');
  const allowed = [...(LIVE_TIME_OPTIONS[input.game] ?? ['none']), ...(ASYNC_GAMES.includes(input.game) ? ASYNC_TIME_OPTIONS : [])];
  if (!time || !allowed.includes(input.time ?? 'none')) throw new ServiceError('time', '이 게임에서 고를 수 없는 시간 규칙입니다.');
  const row = await db.insertMatch({
    game: input.game,
    config,
    seed: Math.floor(rand() * 2 ** 31),
    seat0: user,
    seat1: null,
    ...(seats > 2 ? { seat2: null, seat3: null, seats } : {}),
    invite_code: newInviteCode(rand),
    status: 'waiting',
    is_public: input.public === true,
    time_control: time,
    created_by: user,
  });
  return getMatchView(db, user, row.id);
}

/** 방 코드로 대기실에 들어갑니다. 대국은 방장이 시작합니다 */
export async function joinMatch(db: Store, user: string, code: string): Promise<MatchView> {
  const m = await db.getMatchByCode(code.replace(/\s/g, '').toUpperCase());
  if (!m || m.status !== 'waiting') throw new ServiceError('code', '방 코드를 찾을 수 없습니다.', 404);
  if (seatOf(m, user) !== null) return getMatchView(db, user, m.id);
  await ensureAllowed(db, user);
  const ids = seatIds(m);
  const others = ids.filter((x): x is string => !!x);
  // 차단한 사이: 누가 누구를 차단했는지 드러나지 않도록 '들어갈 수 없는 방'이라고만 알립니다
  if (db.blockedAmong && (await db.blockedAmong(user, others))) throw new ServiceError('blocked', '이 방에는 들어갈 수 없습니다.', 403);
  const full = () => new ServiceError('full', ids.length > 2 ? '이미 모든 자리가 찬 방입니다.' : '이미 두 사람이 모두 들어온 방입니다.', 409);
  // 빈 자리 중 앞자리부터 앉습니다. 동시에 들어오면 다음 빈 자리를 시도합니다
  let seat = -1;
  for (let i = 1; i < ids.length; i++) {
    if (ids[i] !== null) continue;
    if (await db.takeSeat(m.id, i as Seat, user)) { seat = i; break; }
  }
  if (seat < 0) throw full();
  // 비동기 대국은 모두가 동시에 접속해 있지 않아도 되도록 다 차면 바로 시작합니다
  if (m.time_control.kind === 'async') {
    const now = await db.getMatch(m.id);
    if (now && seatIds(now).every((x) => x !== null)) return begin(db, user, now);
  }
  await db.updateMatch(m.id, {}); // 방장 화면이 알아차리도록 갱신 시각만 바꿉니다
  return getMatchView(db, user, m.id);
}

/** 방장이 대국을 시작합니다 */
export async function startMatch(db: Store, user: string, id: string): Promise<MatchView> {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError('match', '방을 찾을 수 없습니다.', 404);
  if (m.created_by !== user) throw new ServiceError('host', '방장만 시작할 수 있습니다.', 403);
  if (m.status !== 'waiting') throw new ServiceError('status', '이미 시작했거나 닫힌 방입니다.');
  if (seatIds(m).some((x) => x === null)) throw new ServiceError('alone', (m.seats ?? 2) > 2 ? '모든 자리가 차야 시작할 수 있습니다.' : '상대가 들어와야 시작할 수 있습니다.');
  return begin(db, user, m);
}

/** 대국을 시작하고 첫 차례의 시계를 겁니다 */
async function begin(db: Store, user: string, m: MatchRow): Promise<MatchView> {
  const g = spec(m.game);
  const state = replay(g.def, m.config, m.seed, []);
  await db.updateMatch(m.id, { status: 'playing', invite_code: null, ...clockPatch(g, m, state, null, null, Date.now()) });
  return getMatchView(db, user, m.id);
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
    await db.updateMatch(id, { [SEAT_COLS[seat]]: null });
  }
  return null;
}

async function load(db: Store, user: string, id: string, now = Date.now()) {
  let m = await db.getMatch(id);
  if (!m) throw new ServiceError('match', '대국을 찾을 수 없습니다.', 404);
  const seat = seatOf(m, user);
  if (seat === null) throw new ServiceError('seat', '이 대국의 참가자가 아닙니다.', 403);
  const g = spec(m.game);
  const moves = await db.listMoves(id);
  const state = replay(g.def, m.config, m.seed, moves);
  let seen: (number | null)[] = [];
  if (m.status === 'playing') {
    // 랜덤 매칭으로 바로 만들어진 대국은 처음 열 때 시계를 겁니다
    if (!m.clock && m.time_control.kind !== 'none') {
      const patch = clockPatch(g, m, state, null, null, now);
      await db.updateMatch(id, patch);
      m = { ...m, ...patch };
      // 랭크전 연결 확인도 이때 모두 지금부터 셉니다
      if (m.ranked) await db.touch(id, humanSeats(m));
    }
    const n = m.seats ?? 2;
    const loser = n > 2 ? timeoutLoser(m, now) : null;
    let end = n > 2 ? (loser === null ? null : forfeit(g, state, loser, n, 'timeout')) : timeoutResult(m, now);
    // 랭크전: 45초 넘게 연락이 없는 사람(가장 먼저 끊긴 사람)은 연결 끊김 패배
    if (!end && m.ranked) {
      seen = await db.seen(id);
      const gone = disconnected(m, seen, now);
      if (gone !== null) end = forfeit(g, state, gone, n, 'disconnect');
    }
    if (end) {
      const patch: Partial<MatchRow> = { status: 'over', result: end, ...noDeadlines(n) };
      await db.updateMatch(id, patch);
      m = (m.ranked ? await db.getMatch(id) : null) ?? { ...m, ...patch };
    } else if (m.ranked) {
      await db.touch(id, [seat]);
      seen = seen.map((t, p) => (p === seat ? now : t));
    }
  }
  return { m, seat, g, moves, state, seen };
}

/** 연결이 끊긴 지 DISCONNECT_MS가 넘은 사람 중 가장 먼저 끊긴 좌석 (AI 자리는 빼고) */
export function disconnected(m: MatchRow, seen: (number | null)[], now: number): Seat | null {
  let lo: Seat | null = null;
  for (const p of humanSeats(m)) {
    const t = seen[p];
    if (t == null || now - t <= DISCONNECT_MS) continue;
    if (lo === null || t < seen[lo]!) lo = p;
  }
  return lo;
}

async function toView(db: Store, m: MatchRow, seat: Seat, def: (typeof GAME_SPECS)[string]['def'], state: unknown, moveCount: number, seen: (number | null)[] = []): Promise<MatchView> {
  const all = seatIds(m);
  const names = await seatNames(db, m);
  const playing = m.status === 'playing';
  const now = Date.now();
  const toAct: Seat[] = playing ? def.toAct(state) : [];
  return {
    id: m.id,
    game: m.game,
    status: m.status,
    seat,
    names,
    view: def.view(state, seat),
    legal: toAct.includes(seat) ? def.legalMoves(state, seat) : [],
    toAct,
    result: m.result ?? def.result(state),
    moveCount,
    inviteCode: m.status === 'waiting' ? m.invite_code : null,
    host: m.created_by === all[seat],
    isPublic: m.is_public,
    ranked: m.ranked,
    ratingChange: m.rating_change ?? null,
    timeControl: m.time_control ?? { kind: 'none' },
    clock:
      m.status === 'playing' && (m.clock || deadlinesOf(m).some(Boolean))
        ? {
            deadline: deadlinesOf(m).map((d) => (d ? Date.parse(d) : null)),
            bank: all.map((_, p) => (m.clock && m.time_control.kind === 'total' && m.clock.since[p] === null ? m.clock.bank[p] : null)),
            now: Date.now(),
          }
        : null,
    away: playing && m.ranked ? all.map((_, p) => (seen[p] != null && now - seen[p]! > 10_000 ? now - seen[p]! : null)) : null,
    bots: m.bots ?? null,
  };
}

export async function getMatchView(db: Store, user: string, id: string): Promise<MatchView> {
  const { m, seat, g, moves, state, seen } = await load(db, user, id);
  return toView(db, m, seat, g.def, state, moves.length, seen);
}

export async function playMove(db: Store, user: string, id: string, move: unknown): Promise<MatchView> {
  // 동시 행동(포커 카드 제출) 때 두 사람이 같은 순번에 저장하려 하면 한쪽이 다시 시도합니다.
  for (let attempt = 0; attempt < 4; attempt++) {
    const { m, seat, g, moves, state, seen } = await load(db, user, id);
    if (m.status !== 'playing') throw new ServiceError('status', m.status === 'waiting' ? '상대가 아직 들어오지 않았습니다.' : '끝난 대국입니다.');
    if (!g.def.toAct(state).includes(seat)) throw new ServiceError('turn', '지금은 내 차례가 아닙니다.');
    const r = g.def.play(state, seat, move);
    if (!r.ok) throw new ServiceError(`illegal:${r.reason}`, '규칙에 맞지 않는 수입니다.');
    if (!(await db.insertMove(id, moves.length, seat, move))) continue;
    // AI 차례가 이어지면 AI가 바로 둡니다
    const after_ = await runBots(db, m, g, r.state, moves.length + 1);
    const result = g.def.result(after_.state);
    const patch: Partial<MatchRow> = { move_count: after_.n };
    if (result) Object.assign(patch, { status: 'over', result, ...noDeadlines(m.seats ?? 2) });
    else Object.assign(patch, clockPatch(g, m, after_.state, m.clock, seat, Date.now()));
    await db.updateMatch(id, patch);
    // 랭크전이 끝났으면 DB가 계산한 점수 변화를 다시 읽어 옵니다
    const after = result && m.ranked ? (await db.getMatch(id)) ?? { ...m, ...patch } : { ...m, ...patch };
    return toView(db, after, seat, g.def, after_.state, after_.n, seen);
  }
  throw new ServiceError('busy', '잠시 후 다시 시도해 주세요.', 409);
}

/** 기권: 2인 게임은 상대 승리, 3인 이상은 기권한 사람이 꼴찌로 끝냅니다 */
export async function resign(db: Store, user: string, id: string): Promise<MatchView> {
  const { m, seat, g, state, moves, seen } = await load(db, user, id);
  if (m.status !== 'playing') throw new ServiceError('status', '끝난 대국입니다.');
  const result = forfeit(g, state, seat, m.seats ?? 2, 'resign');
  await db.updateMatch(id, { status: 'over', result, ...noDeadlines(m.seats ?? 2) });
  const after = m.ranked ? (await db.getMatch(id)) ?? { ...m, status: 'over' as const, result } : { ...m, status: 'over' as const, result };
  return toView(db, after, seat, g.def, state, moves.length, seen);
}

/**
 * 랜덤 매칭: 같은 게임을 기다리는 사람과 바로 랭크전을 시작합니다.
 * 상대가 없으면 대기열에 남고, 화면이 몇 초마다 다시 불러 기다리는 중임을 알립니다.
 * 랭크전은 기본 설정으로만 합니다. 선은 무작위이고, RATING_FIRST_GAMES(포커)는 레이팅이 높은 사람이 선입니다.
 */
export async function queueMatch(
  db: Store, user: string, game: string, rand: () => number = Math.random, options: Record<string, string> = {}, wantBot = false,
): Promise<{ matched: string | null; placement: number; tier: BotLevel }> {
  await ensureAllowed(db, user);
  const g = spec(game);
  // 랭크전은 인원(players) 말고는 기본 설정입니다
  const opts = RANKED_OPTIONS[game]?.(options) ?? {};
  const size = seatCount(g, g.makeConfig(0, opts));
  const ratingFirst = RATING_FIRST_GAMES.includes(game);
  const st = await db.rankStatus(user, game);
  const info = { placement: Math.min(st.seasonGames, PLACEMENT_GAMES), tier: botTier(st.rating) };
  // 이미 진행 중인 랭크전이 있으면 그 대국으로 (AI 대국을 겹쳐 만들지 않도록)
  const going = await db.activeRanked(user, game);
  if (going) {
    await db.unqueue(user);
    return { matched: going, ...info };
  }
  // 배치 경기(시즌 첫 3판)는 AI와 쉬움·보통·어려움 순서로, 배치 뒤에는 원하면 레이팅 구간 AI와
  if (st.seasonGames < PLACEMENT_GAMES || wantBot) {
    if (!g.def.bot) throw new ServiceError('bot', '이 게임은 AI가 없습니다.');
    const level = st.seasonGames < PLACEMENT_GAMES ? PLACEMENT_BOTS[st.seasonGames] : botTier(st.rating);
    await db.unqueue(user);
    return { matched: await createBotMatch(db, user, game, opts, size, level, st.rating, rand), ...info };
  }
  // 레이팅 순으로 앉히는 게임은 0번 좌석(레이팅이 높은 사람)이 선입니다
  const first = ratingFirst ? 0 : (Math.floor(rand() * size) as Seat);
  const matched = await db.tryPair(game, user, g.makeConfig(first, opts), Math.floor(rand() * 2 ** 31), TIME_PRESETS[rankedTime(game)], size, ratingFirst);
  return { matched, ...info };
}

/** AI와 두는 랭크전을 만들고, AI가 먼저면 첫 수까지 둡니다 */
async function createBotMatch(db: Store, user: string, game: string, opts: Record<string, string>, size: number, level: BotLevel, rating: number, rand: () => number): Promise<string> {
  const g = spec(game);
  const me = Math.floor(rand() * size) as Seat;
  // 포커는 레이팅이 높은 쪽이 선 (같으면 무작위)
  const first: Seat = RATING_FIRST_GAMES.includes(game)
    ? rating > BOT_RATING[level] ? me : rating < BOT_RATING[level] ? (((me + 1) % size) as Seat) : (Math.floor(rand() * size) as Seat)
    : (Math.floor(rand() * size) as Seat);
  const seats = Array.from({ length: size }, (_, p) => (p === me ? user : null));
  const row = await db.insertMatch({
    game,
    config: g.makeConfig(first, opts),
    seed: Math.floor(rand() * 2 ** 31),
    seat0: seats[0],
    seat1: seats[1],
    ...(size > 2 ? { seat2: seats[2], seat3: seats[3] ?? null, seats: size } : {}),
    invite_code: null,
    status: 'playing',
    is_public: false,
    ranked: true,
    bots: seats.map((u) => (u ? null : level)),
    time_control: TIME_PRESETS[rankedTime(game)],
    created_by: user,
  });
  const done = await runBots(db, row, g, replay(g.def, row.config, row.seed, []), 0);
  if (done.n) await db.updateMatch(row.id, { move_count: done.n });
  return row.id;
}

/**
 * 회원 탈퇴 전 정리: 대기실은 나가고(방장이면 방을 닫고), 진행 중인 대국은 기권합니다.
 * 끝난 대국 기록은 상대의 전적을 위해 남기고, 탈퇴한 사람의 자리는 DB가 비웁니다.
 */
export async function closeMatchesFor(db: Store, user: string, ids: string[]): Promise<void> {
  await db.unqueue(user);
  for (const id of ids) {
    const m = await db.getMatch(id);
    if (!m || seatOf(m, user) === null) continue;
    try {
      if (m.status === 'waiting') await leaveMatch(db, user, id);
      else if (m.status === 'playing') await resign(db, user, id);
    } catch (e) {
      if (!(e instanceof ServiceError)) throw e;
    }
  }
}

/**
 * 신고·차단할 상대 찾기: 화면에는 상대의 계정 id가 오지 않으므로, 같은 대국의 좌석 번호로 찾습니다.
 * 요청한 사람이 그 대국의 참가자여야 합니다.
 */
export async function matchOpponent(db: Store, user: string, id: string, seat: number): Promise<{ match: MatchRow; target: string; nickname: string | null }> {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError('match', '방을 찾을 수 없습니다.', 404);
  if (seatOf(m, user) === null) throw new ServiceError('seat', '이 방의 참가자가 아닙니다.', 403);
  const target = seatIds(m)[seat];
  if (!Number.isInteger(seat) || !target) throw new ServiceError('seat', '그 자리에는 아무도 없습니다.');
  if (target === user) throw new ServiceError('self', '나 자신은 신고하거나 차단할 수 없습니다.');
  const nick = await db.nicknames([target]);
  return { match: m, target, nickname: nick[target] ?? null };
}

export const REPORT_REASONS = ['nickname', 'manners', 'cheating', 'other'] as const;

export async function unqueueMatch(db: Store, user: string): Promise<void> {
  await db.unqueue(user);
}

/**
 * 다시보기: 끝난 대국을 처음부터 한 수씩, 요청한 사람의 시점(view)으로 돌려줍니다.
 * 포커처럼 숨겨진 정보가 있는 게임도 내 화면에 보였던 것만 담깁니다.
 */
export async function replayMatch(db: Store, user: string, id: string): Promise<{ game: string; seat: Seat; names: (string | null)[]; frames: unknown[]; result: GameResult | null }> {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError('match', '대국을 찾을 수 없습니다.', 404);
  const seat = seatOf(m, user);
  if (seat === null) throw new ServiceError('seat', '이 대국의 참가자가 아닙니다.', 403);
  if (m.status !== 'over') throw new ServiceError('status', '끝난 대국만 다시 볼 수 있습니다.');
  const g = spec(m.game);
  const moves = await db.listMoves(id);
  let state = replay(g.def, m.config, m.seed, []);
  const frames: unknown[] = [g.def.view(state, seat)];
  for (const mv of moves) {
    const r = g.def.play(state, mv.seat, mv.move);
    if (!r.ok) break;
    state = r.state;
    frames.push(g.def.view(state, seat));
  }
  return { game: m.game, seat, names: await seatNames(db, m), frames, result: m.result };
}
