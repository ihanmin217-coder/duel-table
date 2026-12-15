/**
 * 1·2·3 포커 규칙 엔진 (1·2·3 포커 룰북 기준)
 * https://claude.ai/artifact/6wNPH9dTrzifpsnZkP2cLy
 *
 * 한 대국(match) = 한 판 또는 3판 2선승. 한 판(game) = 10라운드 + 필요하면 연장전.
 * 한 라운드 = 기본 베팅 → 카드 제출(동시) → 정보 공개(자동) → 베팅 → 승부.
 *
 * 웹 버전의 차이 (기획서에서 정한 원칙: 반칙이 되는 수는 아예 둘 수 없음)
 * - 이미 낸 조합, 000, 없는 카드는 고를 수 없습니다.
 * - 정보 공개는 서버가 제출한 카드에서 자동으로 만들어서 거짓말이 불가능합니다.
 * - 그래서 판 종료 후 뒷면 카드 대조와 "잘못 냈거나 잘못 말했을 때" 규칙은 필요 없습니다.
 * - 1라운드 선(가위바위보)은 설정에서 고르거나 무작위로 정합니다.
 */
import type { GameDef, GameResult, MoveResult, Seat } from '../../core/game.js';
import { pokerBot } from './bot.js';

/** 백·십·일의 자리 카드. 각 자리마다 0,1,2,3이 3장씩 = 12장 */
export type Combo = [number, number, number];
/** hand[자리][숫자] = 남은 장수 */
export type Hand = number[][];

export const ROUNDS = 10;
/** 라운드별 기본 베팅(1인당). 인덱스 0 = 1라운드 */
export const BASE_BETS = [1, 1, 1, 1, 2, 2, 2, 3, 3, 5] as const;
export const START_CHIPS = 30;
/** 한 라운드에 한 사람이 걸 수 있는 칩 (기본 베팅 포함) */
export const BET_CAP = 12;
export const CARDS_PER_DIGIT = 3;

export interface PokerConfig {
  /** 1 = 한 판, 3 = 3판 2선승 */
  bestOf: 1 | 3;
  /** 첫 판 1라운드의 선. 생략하면 무작위 (가위바위보 대신) */
  first?: Seat;
}

export type PokerMove =
  | { type: 'submit'; combo: Combo }
  | { type: 'check' }
  | { type: 'call' }
  /** 내 총 베팅을 to로 만듭니다 (베팅·레이즈 모두) */
  | { type: 'raise'; to: number }
  | { type: 'fold' };

export type Phase = 'submit' | 'bet' | 'tiebreak';

/** 끝난 라운드 기록 (기록지) */
export interface RoundRecord {
  round: number;
  base: number;
  first: Seat;
  /** 각자 낸 조합. 공개되지 않은 경우에도 서버 기록에는 남습니다 */
  combos: (Combo | null)[];
  /** 각자 말한 1·2·3의 종류 */
  declared: (number[] | null)[];
  /** 승부로 끝나 카드가 공개됐는지 */
  shown: boolean;
  /** 'showdown' | 'fold' | 'nocombo' */
  how: 'showdown' | 'fold' | 'nocombo';
  folder?: Seat;
  bets: number[];
  winner: Seat | null;
  chipsAfter: number[];
}

export interface GameRecord {
  winner: Seat | null;
  reason: 'chips' | 'bankrupt' | 'tiebreak' | 'draw';
  rounds: RoundRecord[];
  tiebreak?: { combos: (Combo | null)[] };
  chips: number[];
}

export interface PokerState {
  config: PokerConfig;
  /** 판마다 이긴 횟수 */
  wins: number[];
  gameNo: number;
  /** 이번 판 1라운드의 선 */
  gameFirst: Seat;
  games: GameRecord[];

  // ----- 이번 판 -----
  round: number;
  chips: number[];
  hands: Hand[];
  /** 각자 이번 판에 이미 낸 조합 ("123" 형태) */
  usedCombos: string[][];
  rounds: RoundRecord[];

  // ----- 이번 라운드 -----
  phase: Phase;
  roundFirst: Seat;
  submitted: (Combo | null)[];
  bets: number[];
  /** 베팅 단계에서 아직 행동해야 하는 좌석 (차례 순) */
  pending: Seat[];

  over: GameResult | null;
}

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
export const key = (c: Combo): string => c.join('');
export const valueOf = (c: Combo): number => c[0] * 100 + c[1] * 10 + c[2];
/** 정보 공개: 쓴 1·2·3의 종류 (몇 장, 어느 자리, 0을 썼는지는 말하지 않음) */
export const declare = (c: Combo): number[] => [1, 2, 3].filter((d) => c.includes(d));
const newHand = (): Hand => [0, 1, 2].map(() => [0, 1, 2, 3].map(() => CARDS_PER_DIGIT));
export const baseBet = (round: number): number => BASE_BETS[round - 1] ?? 0;

/** 이 손패로 낼 수 있는 조합 (000과 이미 낸 조합 제외) */
export function availableCombos(hand: Hand, used: readonly string[]): Combo[] {
  const out: Combo[] = [];
  for (let h = 0; h <= 3; h++) {
    if (!hand[0][h]) continue;
    for (let t = 0; t <= 3; t++) {
      if (!hand[1][t]) continue;
      for (let o = 0; o <= 3; o++) {
        if (!hand[2][o]) continue;
        const c: Combo = [h, t, o];
        if (h + t + o === 0 || used.includes(key(c))) continue;
        out.push(c);
      }
    }
  }
  return out;
}

// ----- 판과 라운드 시작 -----
function startGame(s: PokerState, first: Seat) {
  s.gameFirst = first;
  s.round = 0;
  s.chips = [START_CHIPS, START_CHIPS];
  s.hands = [newHand(), newHand()];
  s.usedCombos = [[], []];
  s.rounds = [];
  startRound(s, first);
}

function startRound(s: PokerState, first: Seat) {
  s.round += 1;
  s.roundFirst = first;
  s.submitted = [null, null];
  s.pending = [];
  s.phase = 'submit';
  // 1단계: 기본 베팅. 칩이 모자라면 남은 칩을 모두 냅니다(올인).
  const base = baseBet(s.round);
  s.bets = [0, 1].map((p) => Math.min(base, s.chips[p]));
  s.chips = s.chips.map((c, p) => c - s.bets[p]);
  // 낼 수 있는 조합이 없는 사람이 있으면 라운드가 바로 끝납니다.
  const can = [0, 1].map((p) => availableCombos(s.hands[p], s.usedCombos[p]).length > 0);
  if (!can[0] || !can[1]) {
    const winner = can[0] ? 0 : can[1] ? 1 : null;
    finishRound(s, 'nocombo', winner);
  }
}

/** 올인으로 총 베팅이 다를 때, 더 많이 낸 쪽에 차이를 돌려줍니다 */
function equalize(s: PokerState) {
  const m = Math.min(s.bets[0], s.bets[1]);
  for (const p of [0, 1]) {
    s.chips[p] += s.bets[p] - m;
    s.bets[p] = m;
  }
}

function finishRound(s: PokerState, how: RoundRecord['how'], winner: Seat | null, folder?: Seat) {
  const pot = s.bets[0] + s.bets[1];
  if (winner === null) s.chips = s.chips.map((c, p) => c + s.bets[p]);
  else s.chips[winner] += pot;
  s.rounds.push({
    round: s.round,
    base: baseBet(s.round),
    first: s.roundFirst,
    combos: [...s.submitted],
    declared: s.submitted.map((c) => (c ? declare(c) : null)),
    shown: how === 'showdown',
    how,
    folder,
    bets: [...s.bets],
    winner,
    chipsAfter: [...s.chips],
  });
  s.bets = [0, 0];
  s.pending = [];
  // 파산은 라운드 정산이 끝난 뒤에 판정합니다.
  const broke = [0, 1].filter((p) => s.chips[p] === 0);
  if (broke.length === 1) return finishGame(s, other(broke[0]), 'bankrupt');
  if (s.round >= ROUNDS) {
    if (s.chips[0] !== s.chips[1]) return finishGame(s, s.chips[0] > s.chips[1] ? 0 : 1, 'chips');
    return startTiebreak(s);
  }
  // 직전 라운드의 승자가 다음 라운드의 선. 무승부면 그대로.
  startRound(s, winner ?? s.roundFirst);
}

function startTiebreak(s: PokerState) {
  s.phase = 'tiebreak';
  s.submitted = [null, null];
  s.pending = [];
  const can = [0, 1].map((p) => availableCombos(s.hands[p], s.usedCombos[p]).length > 0);
  if (!can[0] || !can[1]) {
    const winner = can[0] ? 0 : can[1] ? 1 : null;
    finishGame(s, winner, winner === null ? 'draw' : 'tiebreak', true);
  }
}

function finishGame(s: PokerState, winner: Seat | null, reason: GameRecord['reason'], tiebreak = false) {
  s.games.push({
    winner,
    reason: winner === null ? 'draw' : reason,
    rounds: s.rounds,
    tiebreak: tiebreak ? { combos: [...s.submitted] } : undefined,
    chips: [...s.chips],
  });
  if (winner !== null) s.wins[winner] += 1;
  const need = s.config.bestOf === 3 ? 2 : 1;
  if (winner !== null && s.wins[winner] >= need) {
    s.over = { winner, reason: 'match', detail: { wins: [...s.wins] } };
    return;
  }
  if (s.config.bestOf === 1) {
    // 한 판짜리 대국이 무승부로 끝난 경우
    s.over = { winner: null, reason: 'draw', detail: { wins: [...s.wins] } };
    return;
  }
  // 3판 2선승: 무승부인 판은 승수에 넣지 않고 한 판을 더 합니다. 1라운드의 선은 판마다 교대합니다.
  s.gameNo += 1;
  startGame(s, other(s.gameFirst));
}

// ----- 엔진 함수 -----
export function init(config: PokerConfig, rng: () => number = Math.random): PokerState {
  const first: Seat = config.first ?? (rng() < 0.5 ? 0 : 1);
  const s = {
    config: { bestOf: config.bestOf, first },
    wins: [0, 0],
    gameNo: 1,
    games: [],
    over: null,
  } as unknown as PokerState;
  startGame(s, first);
  return s;
}

export function toAct(s: PokerState): Seat[] {
  if (s.over) return [];
  if (s.phase === 'bet') return s.pending.slice(0, 1);
  return [0, 1].filter((p) => s.submitted[p] === null);
}

/** 지금 베팅 단계에서 seat가 올릴 수 있는 최대 총 베팅 */
function raiseCap(s: PokerState, seat: Seat): number {
  return Math.min(BET_CAP, s.bets[seat] + s.chips[seat]);
}

export function legalMoves(s: PokerState, seat: Seat): PokerMove[] {
  if (!toAct(s).includes(seat)) return [];
  if (s.phase !== 'bet') {
    return availableCombos(s.hands[seat], s.usedCombos[seat]).map((combo) => ({ type: 'submit', combo }));
  }
  const me = s.bets[seat], opp = s.bets[other(seat)];
  const out: PokerMove[] = [];
  if (opp > me) out.push({ type: 'call' }, { type: 'fold' });
  else out.push({ type: 'check' });
  // 상대가 올인(남은 칩 0)이면 더 올릴 의미가 없습니다.
  if (s.chips[other(seat)] > 0) for (let to = Math.max(me, opp) + 1; to <= raiseCap(s, seat); to++) out.push({ type: 'raise', to });
  return out;
}

export type PokerReason = 'over' | 'turn' | 'combo' | 'used' | 'zero' | 'card' | 'phase' | 'check' | 'call' | 'fold' | 'raise';

export const REASON_TEXT: Record<PokerReason, string> = {
  over: '이미 끝난 대국입니다.',
  turn: '지금은 행동할 차례가 아닙니다.',
  combo: '백·십·일의 자리 숫자를 하나씩(0~3) 골라야 합니다.',
  used: '이번 판에 이미 낸 조합입니다.',
  zero: '000은 낼 수 없습니다. 1, 2, 3 중 하나는 들어가야 합니다.',
  card: '그 자리에 남은 카드가 없습니다.',
  phase: '지금 할 수 없는 행동입니다.',
  check: '상대가 더 걸었을 때는 체크할 수 없습니다.',
  call: '맞출 베팅이 없습니다.',
  fold: '상대가 더 걸었을 때만 폴드할 수 있습니다.',
  raise: '걸 수 있는 칩의 범위를 벗어났습니다.',
};

export function play(s0: PokerState, seat: Seat, m: PokerMove): MoveResult<PokerState> {
  if (s0.over) return { ok: false, reason: 'over' };
  if (!toAct(s0).includes(seat)) return { ok: false, reason: 'turn' };
  const s: PokerState = structuredClone(s0);
  const opp = other(seat);

  if (s.phase === 'submit' || s.phase === 'tiebreak') {
    if (m.type !== 'submit') return { ok: false, reason: 'phase' };
    const c = m.combo;
    if (!Array.isArray(c) || c.length !== 3 || !c.every((d) => Number.isInteger(d) && d >= 0 && d <= 3)) return { ok: false, reason: 'combo' };
    if (c[0] + c[1] + c[2] === 0) return { ok: false, reason: 'zero' };
    if (s.usedCombos[seat].includes(key(c))) return { ok: false, reason: 'used' };
    if (c.some((d, pos) => s.hands[seat][pos][d] <= 0)) return { ok: false, reason: 'card' };
    // 한 번 낸 카드는 이번 판이 끝날 때까지 다시 쓸 수 없습니다.
    c.forEach((d, pos) => (s.hands[seat][pos][d] -= 1));
    s.usedCombos[seat].push(key(c));
    s.submitted[seat] = [c[0], c[1], c[2]];
    if (s.submitted[opp] === null) return { ok: true, state: s };

    // 두 사람 모두 제출 → 정보 공개는 declare()로 자동
    if (s.phase === 'tiebreak') {
      const v = s.submitted.map((x) => valueOf(x!));
      const w = v[0] === v[1] ? null : v[0] > v[1] ? 0 : 1;
      finishGame(s, w, w === null ? 'draw' : 'tiebreak', true);
      return { ok: true, state: s };
    }
    s.phase = 'bet';
    // 올인한 사람이 있으면 추가 베팅 없이 바로 승부합니다.
    if (s.chips[0] === 0 || s.chips[1] === 0) {
      equalize(s);
      showdown(s);
    } else s.pending = [s.roundFirst, other(s.roundFirst)];
    return { ok: true, state: s };
  }

  // ----- 베팅 단계 -----
  const me = s.bets[seat], them = s.bets[opp];
  switch (m.type) {
    case 'check':
      if (them > me) return { ok: false, reason: 'check' };
      s.pending = s.pending.filter((p) => p !== seat);
      if (!s.pending.length) showdown(s);
      return { ok: true, state: s };
    case 'call': {
      if (them <= me) return { ok: false, reason: 'call' };
      const pay = Math.min(them - me, s.chips[seat]);
      s.chips[seat] -= pay;
      s.bets[seat] += pay;
      equalize(s); // 칩이 모자라 올인했다면 상대에게 차이를 돌려줌
      showdown(s);
      return { ok: true, state: s };
    }
    case 'fold':
      if (them <= me) return { ok: false, reason: 'fold' };
      finishRound(s, 'fold', opp, seat);
      return { ok: true, state: s };
    case 'raise': {
      const to = m.to;
      if (!Number.isInteger(to) || to <= Math.max(me, them) || to > raiseCap(s, seat) || s.chips[opp] === 0) return { ok: false, reason: 'raise' };
      s.chips[seat] -= to - me;
      s.bets[seat] = to;
      s.pending = [opp];
      return { ok: true, state: s };
    }
    default:
      return { ok: false, reason: 'phase' };
  }
}

function showdown(s: PokerState) {
  const v = s.submitted.map((c) => valueOf(c!));
  finishRound(s, 'showdown', v[0] === v[1] ? null : v[0] > v[1] ? 0 : 1);
}

// ----- 화면용 정보 (숨겨진 정보 걸러내기) -----
export interface PokerView {
  seat: Seat | null;
  bestOf: 1 | 3;
  wins: number[];
  gameNo: number;
  round: number;
  base: number;
  phase: Phase;
  roundFirst: Seat;
  toAct: Seat[];
  chips: number[];
  bets: number[];
  pot: number;
  /** 각자 제출했는지 */
  submitted: boolean[];
  /** 두 사람 모두 제출한 뒤에만 공개되는 1·2·3의 종류 */
  declared: (number[] | null)[];
  /** 내 손패와 내가 낸 조합 (관전자는 null) */
  myHand: Hand | null;
  myCombo: Combo | null;
  myUsedCombos: string[] | null;
  /** 이번 판의 라운드 기록. 승부로 공개된 카드와 내 카드만 보입니다 */
  rounds: RoundRecord[];
  /** 끝난 판의 기록 */
  games: GameRecord[];
  over: GameResult | null;
}

function hideRound(r: RoundRecord, seat: Seat | null): RoundRecord {
  return { ...r, combos: r.combos.map((c, p) => (r.shown || p === seat ? c : null)) };
}

export function view(s: PokerState, seat: Seat | null): PokerView {
  const both = s.submitted[0] !== null && s.submitted[1] !== null;
  return {
    seat,
    bestOf: s.config.bestOf,
    wins: [...s.wins],
    gameNo: s.gameNo,
    round: s.round,
    base: baseBet(s.round),
    phase: s.phase,
    roundFirst: s.roundFirst,
    toAct: toAct(s),
    chips: [...s.chips],
    bets: [...s.bets],
    pot: s.bets[0] + s.bets[1],
    submitted: s.submitted.map((c) => c !== null),
    declared: s.submitted.map((c) => (both && c ? declare(c) : null)),
    myHand: seat === null ? null : structuredClone(s.hands[seat]),
    myCombo: seat === null ? null : s.submitted[seat],
    myUsedCombos: seat === null ? null : [...s.usedCombos[seat]],
    rounds: s.rounds.map((r) => hideRound(r, seat)),
    // 끝난 판의 폴드 카드도 공개하지 않습니다 (기획서의 확인 필요 항목, 기본값은 비공개)
    games: s.games.map((g) => ({
      ...g,
      rounds: g.rounds.map((r) => hideRound(r, seat)),
      tiebreak: g.tiebreak,
    })),
    over: s.over,
  };
}

export const oneTwoThreePoker: GameDef<PokerState, PokerMove, PokerConfig, PokerView> = {
  id: 'one-two-three-poker',
  name: '1·2·3 포커',
  players: { min: 2, max: 2 },
  init,
  toAct,
  legalMoves,
  play,
  result: (s) => s.over,
  view,
  // 봇은 자기에게 보이는 정보(view)만 보고 판단합니다.
  bot: (s, seat, level, rng) => (toAct(s).includes(seat) ? pokerBot(view(s, seat), legalMoves(s, seat), level, rng) : null),
};
