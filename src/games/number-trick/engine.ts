/**
 * 넘버 트릭 규칙 엔진 (넘버 트릭 룰북 기준)
 * https://claude.ai/artifact/JtE3nqbEwgZ9FSSW9tCvLW
 *
 * 3~4인 트릭테이킹. 3라운드, 라운드마다 8장씩 새로 받습니다.
 * 한 트릭: 선부터 시계 방향(좌석 번호가 커지는 쪽)으로 한 장씩 → 나온 숫자를 모두 세어 승자와 점수.
 *
 * 웹 버전의 차이 (기획서 원칙: 반칙이 되는 수는 아예 둘 수 없음)
 * - 따라 낼 수 있는 카드가 있으면 그 카드만 고를 수 있습니다.
 * - 1라운드 첫 선은 설정에서 고르거나 무작위로 정합니다.
 * - 남는 카드(4인 4장, 3인 1장)는 끝까지 아무에게도 보이지 않습니다.
 */
import type { GameDef, GameResult, MoveResult, Seat } from '../../core/game.js';
import { numberTrickBot } from './bot.js';

export const ROUNDS = 3;
export const HAND_SIZE = 8;
/** 동률일 때 가장 작은 카드가 혼자 얻는 점수 */
export const TIE_POINTS = 4;

export interface TrickConfig {
  players: 3 | 4;
  /** 1라운드 첫 트릭의 선. 생략하면 무작위 */
  first?: Seat;
}

export type TrickMove = { card: number };

/** 끝난 트릭 기록 (모두에게 공개) */
export interface TrickRecord {
  round: number;
  /** 라운드 안에서 몇 번째 트릭인지 (1부터) */
  trick: number;
  lead: Seat;
  /** 좌석 번호 순서의 카드 */
  cards: number[];
  winner: Seat;
  /** 좌석별 얻은 점수 (마지막 라운드 2배 반영) */
  points: number[];
  tie: boolean;
  /** 가장 많이 나온 숫자들과 그 개수 */
  top: number[];
  count: number;
}

export interface TrickState {
  config: TrickConfig;
  players: number;
  /** 1부터 */
  round: number;
  /** 이번 라운드 첫 트릭의 선 */
  roundLead: Seat;
  /** 지금 트릭의 선 */
  lead: Seat;
  hands: number[][];
  /** 분배하고 남은 카드 (비공개) */
  rest: number[];
  /** 지금 트릭에 나온 카드 (선부터 낸 순서) */
  table: number[];
  scores: number[];
  /** roundScores[라운드-1][좌석] */
  roundScores: number[][];
  log: TrickRecord[];
  /** 다음 라운드 분배에 쓸 카드 순서. 시작할 때 미리 섞어 둡니다(엔진이 rng 없이도 재현 가능하게) */
  decks: number[][];
  over: GameResult | null;
}

export const digits = (c: number): [number, number] => [Math.floor(c / 10), c % 10];
export const fmt = (c: number): string => digits(c).join('');
export const topDigit = (players: number) => (players === 4 ? 5 : 4);

export function deckFor(players: number): number[] {
  const m = topDigit(players);
  const d: number[] = [];
  for (let a = 0; a <= m; a++) for (let b = 0; b <= m; b++) d.push(a * 10 + b);
  return d;
}

function shuffle<T>(a: T[], rng: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 선의 카드와 숫자가 하나라도 같은 카드 → 없으면 아무 카드 */
export function followable(hand: number[], lead: number | undefined): number[] {
  if (lead === undefined) return [...hand];
  const ld = digits(lead);
  const same = hand.filter((c) => digits(c).some((d) => ld.includes(d)));
  return same.length ? same : [...hand];
}

/** 카드를 낸 순서(선부터)로 점수를 매깁니다. 결과의 인덱스도 낸 순서입니다 */
export function judge(cards: number[], tiePoints = TIE_POINTS) {
  const k = [0, 0, 0, 0, 0, 0];
  for (const c of cards) for (const d of digits(c)) k[d]++;
  const count = Math.max(...k);
  const top = k.map((x, i) => (x === count ? i : -1)).filter((i) => i >= 0);
  const pts = cards.map(() => 0);
  let w = -1;
  if (top.length > 1) {
    cards.forEach((c, i) => { if (w < 0 || c < cards[w]) w = i; });
    pts[w] = tiePoints;
  } else {
    const d = top[0];
    cards.forEach((c, i) => {
      if (digits(c).includes(d)) {
        pts[i] = 1;
        if (w < 0 || c > cards[w]) w = i;
      }
    });
    pts[w] = 2;
  }
  return { winner: w, points: pts, tie: top.length > 1, top, count, counts: k };
}

/**
 * 새 라운드의 선: 총점이 가장 낮은 사람의 왼쪽 사람.
 * 가장 낮은 사람이 여럿이면 직전 라운드 첫 선의 왼쪽부터 시계 방향으로 세어 먼저 나오는 사람이 기준입니다.
 */
export function nextRoundLead(scores: number[], prevLead: Seat): { lowest: Seat; lead: Seat } {
  const P = scores.length;
  const m = Math.min(...scores);
  for (let i = 1; i <= P; i++) {
    const p = (prevLead + i) % P;
    if (scores[p] === m) return { lowest: p, lead: (p + 1) % P };
  }
  throw new Error('unreachable');
}

function deal(s: TrickState) {
  const d = s.decks[s.round - 1];
  s.hands = Array.from({ length: s.players }, (_, p) => d.slice(p * HAND_SIZE, (p + 1) * HAND_SIZE).sort((a, b) => a - b));
  s.rest = d.slice(s.players * HAND_SIZE);
  s.table = [];
  s.roundScores.push(Array(s.players).fill(0));
}

export function init(config: TrickConfig, rng: () => number = Math.random): TrickState {
  const P = config.players === 3 ? 3 : 4;
  const first = config.first !== undefined && config.first >= 0 && config.first < P ? config.first : Math.floor(rng() * P);
  const s: TrickState = {
    config: { players: P, first },
    players: P,
    round: 1,
    roundLead: first,
    lead: first,
    hands: [],
    rest: [],
    table: [],
    scores: Array(P).fill(0),
    roundScores: [],
    log: [],
    decks: Array.from({ length: ROUNDS }, () => shuffle(deckFor(P), rng)),
    over: null,
  };
  deal(s);
  return s;
}

export function toAct(s: TrickState): Seat[] {
  if (s.over) return [];
  return [(s.lead + s.table.length) % s.players];
}

export function legalMoves(s: TrickState, seat: Seat): TrickMove[] {
  if (!toAct(s).includes(seat)) return [];
  return followable(s.hands[seat], s.table[0]).map((card) => ({ card }));
}

export type TrickReason = 'over' | 'turn' | 'card' | 'follow';
export const REASON_TEXT: Record<TrickReason, string> = {
  over: '게임이 끝났습니다.',
  turn: '내 차례가 아닙니다.',
  card: '손에 없는 카드입니다.',
  follow: '선의 카드와 같은 숫자가 든 카드를 내야 합니다.',
};

/** 좌석별 순위 (1부터). 총점, 같으면 마지막 라운드 점수로 가르고, 그래도 같으면 공동 순위 */
export function placesOf(scores: number[], last: number[]): number[] {
  const better = (a: number, b: number) => scores[a] > scores[b] || (scores[a] === scores[b] && last[a] > last[b]);
  return scores.map((_, p) => 1 + scores.filter((_, q) => better(q, p)).length);
}

function finalResult(s: TrickState): GameResult {
  const places = placesOf(s.scores, s.roundScores[ROUNDS - 1]);
  const top = places.map((x, p) => (x === 1 ? p : -1)).filter((p) => p >= 0);
  return {
    winner: top.length === 1 ? top[0] : null,
    reason: top.length === 1 ? 'points' : 'shared',
    places,
    detail: { winners: top, scores: [...s.scores] },
  };
}

/** 온라인에서 한 사람이 기권하거나 시간을 넘기면: 그 사람이 꼴찌, 나머지는 지금까지의 점수로 순위 */
export function forfeitResult(s: TrickState, loser: Seat, reason: string): GameResult {
  const others = s.scores.map((x, p) => (p === loser ? -Infinity : x));
  const cur = s.roundScores[s.round - 1] ?? s.scores.map(() => 0);
  const places = placesOf(others, cur.map((x, p) => (p === loser ? -Infinity : x)));
  const top = places.map((x, p) => (x === 1 ? p : -1)).filter((p) => p >= 0);
  return { winner: top.length === 1 ? top[0] : null, reason, places, detail: { loser, winners: top, scores: [...s.scores] } };
}

export function play(s0: TrickState, seat: Seat, m: TrickMove): MoveResult<TrickState> {
  if (s0.over) return { ok: false, reason: 'over' };
  if (!toAct(s0).includes(seat)) return { ok: false, reason: 'turn' };
  const card = m?.card;
  if (typeof card !== 'number' || !s0.hands[seat].includes(card)) return { ok: false, reason: 'card' };
  if (!followable(s0.hands[seat], s0.table[0]).includes(card)) return { ok: false, reason: 'follow' };

  const s: TrickState = structuredClone(s0);
  s.hands[seat] = s.hands[seat].filter((c) => c !== card);
  s.table.push(card);
  if (s.table.length < s.players) return { ok: true, state: s };

  // 트릭 끝: 점수
  const P = s.players;
  const j = judge(s.table);
  const mult = s.round === ROUNDS ? 2 : 1;
  const bySeat = Array(P).fill(0);
  const cards = Array(P).fill(0);
  s.table.forEach((c, i) => {
    const p = (s.lead + i) % P;
    cards[p] = c;
    bySeat[p] = j.points[i] * mult;
  });
  const winner = (s.lead + j.winner) % P;
  bySeat.forEach((x, p) => {
    s.scores[p] += x;
    s.roundScores[s.round - 1][p] += x;
  });
  s.log.push({ round: s.round, trick: HAND_SIZE - s.hands[0].length, lead: s.lead, cards, winner, points: bySeat, tie: j.tie, top: j.top, count: j.count });
  s.table = [];
  s.lead = winner;

  if (s.hands[0].length === 0) {
    if (s.round === ROUNDS) s.over = finalResult(s);
    else {
      const n = nextRoundLead(s.scores, s.roundLead);
      s.round++;
      s.roundLead = n.lead;
      s.lead = n.lead;
      deal(s);
    }
  }
  return { ok: true, state: s };
}

export interface TrickView {
  seat: Seat | null;
  players: number;
  round: number;
  roundLead: Seat;
  lead: Seat;
  toAct: Seat[];
  /** 내 손패 (관전자는 null) */
  myHand: number[] | null;
  handCounts: number[];
  table: number[];
  scores: number[];
  roundScores: number[][];
  log: TrickRecord[];
  over: GameResult | null;
  /** 이번 라운드에 지금까지 나온 카드 (봇의 추론용, 모두 공개 정보) */
  seen: number[];
}

export function view(s: TrickState, seat: Seat | null): TrickView {
  const seen = [...s.log.filter((r) => r.round === s.round).flatMap((r) => r.cards), ...s.table];
  return {
    seat,
    players: s.players,
    round: s.round,
    roundLead: s.roundLead,
    lead: s.lead,
    toAct: toAct(s),
    myHand: seat === null ? null : [...s.hands[seat]],
    handCounts: s.hands.map((h) => h.length),
    table: [...s.table],
    scores: [...s.scores],
    roundScores: s.roundScores.map((r) => [...r]),
    log: structuredClone(s.log),
    over: s.over,
    seen,
  };
}

export const numberTrick: GameDef<TrickState, TrickMove, TrickConfig, TrickView> = {
  id: 'number-trick',
  name: '넘버 트릭',
  players: { min: 3, max: 4 },
  init,
  toAct,
  legalMoves,
  play,
  result: (s) => s.over,
  view,
  bot: (s, seat, level, rng) => (toAct(s).includes(seat) ? numberTrickBot(view(s, seat), level, rng) : null),
};
