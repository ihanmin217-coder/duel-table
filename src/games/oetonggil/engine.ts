/**
 * 외통길 규칙 엔진 (외통길 규칙서 6판 기준)
 * https://claude.ai/artifact/5aXvF4aP1Esti6AQG8j7Nu
 *
 * 2인 추상 전략. 6×6 판에 번갈아 길 타일을 놓아 입구에서 출구까지 하나의 길을 만듭니다.
 * - 한 턴: 길 타일 1~3개(가로나 세로 한 줄로 나란히) + 숫자 1개(선택, 숫자권 1개 사용) 또는 "막혔다!" 선언
 * - 타일을 놓아 완성 조건(하나의 길, 남는 타일 없음, 숫자 일치)을 채우면 즉시 승리. 숫자를 놓기 전에 확인
 * - "막혔다!": 상대가 3분 안에 빈칸에 타일을 더해 완성을 증명하면 상대 승리, 못 하면(포기·시간 초과) 선언한 사람 승리
 * - 빈칸이 없는데 완성되지 않았으면 차례인 사람은 반드시 선언
 *
 * 웹 버전의 차이 (기획서 원칙: 반칙이 되는 수는 아예 둘 수 없음)
 * - 완성 여부는 엔진이 타일을 놓을 때마다 바로 확인합니다.
 * - 길 증명은 증명하는 사람이 판 위에서 직접 타일을 놓아 "증명 완료"를 누릅니다. 틀리면 그대로 다시 시도할 수 있습니다.
 *   3분 제한은 서버(온라인)와 화면(한 기기)이 지킵니다. 시간이 지나면 선언한 사람이 이깁니다.
 * - 시작 카드: 기본은 기본 12장 중 1장을 무작위로, 숙련자용은 48장 중 3장을 펼쳐 선공이 1장 빼고 후공이 1장 고릅니다.
 */
import type { GameDef, GameResult, MoveResult, Seat } from '../../core/game.js';
import { BASIC_CARDS, CARDS } from './cards.js';
import { CELLS, SLOTS, completedRoute, possibleRoutes, straight } from './routes.js';
import { oetonggilBot } from './bot.js';

export { CARDS, BASIC_CARDS };
/** 1인당 숫자권 */
export const TOKENS = 3;
/** 길 증명 제한 시간 (ms) */
export const PROOF_MS = 180_000;

export type DeckMode = 'basic' | 'draft';

export interface PathConfig {
  /** 선공 좌석 */
  first: Seat;
  /** 시작 카드 방식. 기본 'basic' */
  deck?: DeckMode;
}

export type Placement = [cell: number, piece: number];

export type PathMove =
  | { t: 'cut'; card: number }
  | { t: 'pick'; card: number }
  | { t: 'tile'; cells: Placement[]; num?: { s: number; v: number } }
  | { t: 'call' }
  | { t: 'prove'; cells: Placement[] }
  | { t: 'concede' };

export interface PathLog {
  seat: Seat;
  move: PathMove;
}

export interface PathState {
  first: Seat;
  deck: DeckMode;
  phase: 'draft' | 'play' | 'proof' | 'over';
  turn: Seat;
  /** 숙련자용: 펼친 카드 3장과 선공이 뺀 카드 */
  offer: number[];
  cut: number | null;
  /** 이번 판의 시작 카드 번호 (0부터). 추리기 중에는 -1 */
  card: number;
  /** 칸별 조각 (0 빈칸) */
  tiles: number[];
  /** 줄별 숫자 (0 빈칸) */
  nums: number[];
  /** 좌석별 남은 숫자권 */
  tokens: number[];
  /** "막혔다!"를 선언한 사람 */
  caller: Seat | null;
  log: PathLog[];
  over: GameResult | null;
}

export type PathReason =
  | 'over' | 'turn' | 'phase' | 'card' | 'count' | 'cell' | 'piece' | 'filled' | 'line' | 'full'
  | 'slot' | 'value' | 'numTaken' | 'tokens' | 'proof' | 'move';

export const REASON_TEXT: Record<PathReason, string> = {
  over: '이미 끝난 대국입니다.',
  turn: '지금은 상대 차례입니다.',
  phase: '지금은 할 수 없는 행동입니다.',
  card: '고를 수 없는 카드입니다.',
  count: '길 타일은 한 턴에 1~3개 놓습니다.',
  cell: '없는 칸입니다.',
  piece: '없는 길 모양입니다.',
  filled: '이미 길이 놓인 칸입니다.',
  line: '한 턴에 놓는 타일은 가로나 세로 한 줄로 나란히 이어져야 합니다.',
  full: '빈칸이 없어서 "막혔다!"를 선언해야 합니다.',
  slot: '없는 숫자 칸입니다.',
  value: '숫자는 1~6 중에서 고릅니다.',
  numTaken: '이미 숫자가 놓인 칸입니다.',
  tokens: '남은 숫자권이 없습니다.',
  proof: '아직 완성이 아닙니다. 끊긴 곳, 남는 길, 숫자를 확인하세요.',
  move: '알 수 없는 수입니다.',
};

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const isInt = (x: unknown, lo: number, hi: number): x is number => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi;

/** 시작 카드를 판에 펼칩니다 */
function setUp(s: PathState, card: number) {
  const K = CARDS[card];
  s.card = card;
  s.tiles = Array(CELLS).fill(0);
  s.nums = Array(SLOTS).fill(0);
  K.t.forEach(([i, p]) => (s.tiles[i] = p));
  K.n.forEach(([q, v]) => (s.nums[q] = v));
  s.phase = 'play';
  s.turn = s.first;
}

export function init(config: PathConfig, rng: () => number): PathState {
  const deck: DeckMode = config.deck === 'draft' ? 'draft' : 'basic';
  const s: PathState = {
    first: config.first, deck, phase: 'draft', turn: config.first, offer: [], cut: null, card: -1,
    tiles: Array(CELLS).fill(0), nums: Array(SLOTS).fill(0), tokens: [TOKENS, TOKENS], caller: null, log: [], over: null,
  };
  if (deck === 'basic') setUp(s, Math.floor(rng() * BASIC_CARDS));
  else {
    while (s.offer.length < 3) {
      const c = Math.floor(rng() * CARDS.length);
      if (!s.offer.includes(c)) s.offer.push(c);
    }
  }
  return s;
}

export const emptyCells = (s: PathState): number[] => s.tiles.flatMap((p, i) => (p ? [] : [i]));

function placementsOk(s: PathState, cells: unknown): PathReason | null {
  if (!Array.isArray(cells)) return 'move';
  const seen = new Set<number>();
  for (const c of cells) {
    if (!Array.isArray(c) || !isInt(c[0], 0, CELLS - 1)) return 'cell';
    if (!isInt(c[1], 1, 6)) return 'piece';
    if (s.tiles[c[0]] || seen.has(c[0])) return 'filled';
    seen.add(c[0]);
  }
  return null;
}

/** 수 하나를 검사합니다. 문제가 없으면 null (증명이 완성인지는 play에서 따로 봅니다) */
export function check(s: PathState, seat: Seat, m: PathMove): PathReason | null {
  if (s.over) return 'over';
  if (seat !== s.turn) return 'turn';
  if (!m || typeof m !== 'object') return 'move';
  switch (m.t) {
    case 'cut':
      if (s.phase !== 'draft' || s.cut !== null) return 'phase';
      return s.offer.includes(m.card) ? null : 'card';
    case 'pick':
      if (s.phase !== 'draft' || s.cut === null) return 'phase';
      return s.offer.includes(m.card) && m.card !== s.cut ? null : 'card';
    case 'tile': {
      if (s.phase !== 'play') return 'phase';
      if (!emptyCells(s).length) return 'full';
      if (!Array.isArray(m.cells) || m.cells.length < 1 || m.cells.length > 3) return 'count';
      const bad = placementsOk(s, m.cells);
      if (bad) return bad;
      if (!straight(m.cells.map((c) => c[0]))) return 'line';
      if (m.num !== undefined) {
        if (!m.num || !isInt(m.num.s, 0, SLOTS - 1)) return 'slot';
        if (!isInt(m.num.v, 1, 6)) return 'value';
        if (s.nums[m.num.s]) return 'numTaken';
        if (s.tokens[seat] < 1) return 'tokens';
      }
      return null;
    }
    case 'call':
      return s.phase === 'play' ? null : 'phase';
    case 'prove':
      if (s.phase !== 'proof') return 'phase';
      return placementsOk(s, m.cells);
    case 'concede':
      return s.phase === 'proof' ? null : 'phase';
    default:
      return 'move';
  }
}

export function play(s0: PathState, seat: Seat, m: PathMove): MoveResult<PathState> {
  const bad = check(s0, seat, m);
  if (bad) return { ok: false, reason: bad };
  const s: PathState = structuredClone(s0);
  s.log.push({ seat, move: structuredClone(m) });
  switch (m.t) {
    case 'cut':
      s.cut = m.card;
      s.turn = other(seat);
      break;
    case 'pick':
      setUp(s, m.card);
      break;
    case 'tile': {
      m.cells.forEach(([i, p]) => (s.tiles[i] = p));
      // 숫자를 놓기 전에 완성을 확인합니다
      const done = completedRoute(s.card, s.tiles, s.nums);
      if (done) {
        s.phase = 'over';
        s.over = { winner: seat, reason: 'build', detail: { cells: done.cells } };
        break;
      }
      if (m.num) {
        s.nums[m.num.s] = m.num.v;
        s.tokens[seat]--;
      }
      s.turn = other(seat);
      break;
    }
    case 'call':
      s.phase = 'proof';
      s.caller = seat;
      s.turn = other(seat);
      break;
    case 'prove': {
      const t = s.tiles.slice();
      m.cells.forEach(([i, p]) => (t[i] = p));
      const done = completedRoute(s.card, t, s.nums);
      if (!done) return { ok: false, reason: 'proof' };
      s.tiles = t;
      s.phase = 'over';
      s.over = { winner: seat, reason: 'proved', detail: { cells: done.cells } };
      break;
    }
    case 'concede':
      s.phase = 'over';
      s.over = blockedResult(s);
      break;
  }
  return { ok: true, state: s };
}

/** 증명하지 못했을 때(포기·시간 초과)의 결과. 실제로 길이 있었는지도 담습니다 */
export function blockedResult(s: PathState, reason = 'blocked'): GameResult {
  const r = possibleRoutes(s.card, s.tiles, s.nums)[0];
  return { winner: s.caller ?? other(s.turn), reason, detail: { possible: r ? Array.from(r.p) : null } };
}

/**
 * 둘 수 있는 수. 타일 배치는 가짓수가 너무 많아(한 턴에 수십만 가지) 타일 1개짜리만 돌려줍니다.
 * 화면은 check()로 직접 검사하고, 서버는 play()로 검사하므로 이 목록에 기대지 않습니다.
 */
export function legalMoves(s: PathState, seat: Seat = s.turn): PathMove[] {
  if (s.over || seat !== s.turn) return [];
  if (s.phase === 'draft') return s.cut === null ? s.offer.map((card) => ({ t: 'cut', card })) : s.offer.filter((c) => c !== s.cut).map((card) => ({ t: 'pick', card }));
  if (s.phase === 'proof') return [{ t: 'concede' }];
  const out: PathMove[] = [{ t: 'call' }];
  for (const i of emptyCells(s)) for (let p = 1; p <= 6; p++) out.push({ t: 'tile', cells: [[i, p]] });
  return out;
}

export const oetonggil: GameDef<PathState, PathMove, PathConfig> = {
  id: 'oetonggil',
  name: '외통길',
  players: { min: 2, max: 2 },
  init,
  toAct: (s) => (s.over ? [] : [s.turn]),
  legalMoves,
  play,
  result: (s) => s.over,
  // 모든 정보가 공개된 게임이라 그대로 보여 줍니다.
  view: (s) => s,
  bot: (s, seat, level, rng) => (seat === s.turn && !s.over ? oetonggilBot(s, level, rng) : null),
};
