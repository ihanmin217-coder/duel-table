/**
 * 스도쿠 듀얼 규칙 엔진 (규칙서 v2 기준)
 * https://claude.ai/artifact/GnU4hmVjpfe3NqoNocy99P
 *
 * - 9×9 판, 구역은 왼쪽 위 1번 ~ 오른쪽 아래 9번
 * - 직전 숫자 = 이번 차례에 둘 구역(행선지). 선공의 첫 수는 아무 칸
 * - 가로줄·세로줄·구역 중복 금지, 자기가 최근에 쓴 숫자 3개 금지
 * - 줄·구역의 9번째 칸을 채우면 즉시 승리(완성 승리)
 * - 상대가 둘 수 있는 수가 없으면 승리(질식 승리)
 * - 웹 버전은 반칙 수를 받지 않습니다(이유만 돌려줌). 무승부는 없습니다.
 */
import type { GameDef, GameResult, MoveResult, Seat } from '../../core/game.js';
import { sudokuBot } from './bot.js';

export interface Cell {
  d: number;
  seat: Seat;
  /** 수순 번호 (1부터) */
  n: number;
}

export interface SudokuMove {
  /** 칸 번호 0~80 (행 × 9 + 열) */
  i: number;
  /** 적을 숫자 1~9 */
  d: number;
}

export interface SudokuConfig {
  /** 선공 좌석 (0 또는 1) */
  first: Seat;
}

export interface SudokuState {
  cells: (Cell | null)[];
  first: Seat;
  turn: Seat;
  /** 직전에 적힌 숫자 = 이번 행선지 구역. 첫 수 전에는 0 */
  last: number;
  log: { seat: Seat; i: number; d: number }[];
  over: GameResult | null;
}

export type SudokuReason = 'over' | 'turn' | 'cell' | 'digit' | 'filled' | 'dest' | 'recent' | 'row' | 'col' | 'region';

export const REASON_TEXT: Record<SudokuReason, string> = {
  over: '이미 끝난 대국입니다.',
  turn: '지금은 상대 차례입니다.',
  cell: '없는 칸입니다.',
  digit: '1부터 9까지의 숫자만 적을 수 있습니다.',
  filled: '이미 숫자가 적힌 칸입니다.',
  dest: '행선지 구역이 아닙니다.',
  recent: '최근에 쓴 숫자 3개 중 하나라서 쓸 수 없습니다.',
  row: '같은 가로줄에 이미 있는 숫자입니다.',
  col: '같은 세로줄에 이미 있는 숫자입니다.',
  region: '같은 구역에 이미 있는 숫자입니다.',
};

// ----- 판 기하 -----
const range9 = [0, 1, 2, 3, 4, 5, 6, 7, 8];
/** 칸 i가 속한 구역 번호 (1~9) */
export const regionOf = (i: number): number => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor((i % 9) / 3) + 1;
export const ALL_CELLS: readonly number[] = Array.from({ length: 81 }, (_, i) => i);
/** REGION[k] = 구역 k(1~9)의 칸 9개. REGION[0]은 비어 있음 */
export const REGION: readonly (readonly number[])[] = [[], ...range9.map((k) => ALL_CELLS.filter((i) => regionOf(i) === k + 1))];
export const rowOf = (i: number): number[] => range9.map((c) => Math.floor(i / 9) * 9 + c);
export const colOf = (i: number): number[] => range9.map((r) => r * 9 + (i % 9));

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);

// ----- 규칙 도우미 -----
/** 이번 차례의 행선지 구역. 0이면 아무 곳 */
export const destination = (s: SudokuState): number => s.last;

/** seat가 지금 쓸 수 없는 숫자 (최근 3개) */
export function bannedDigits(s: SudokuState, seat: Seat): number[] {
  return s.log.filter((e) => e.seat === seat).slice(-3).map((e) => e.d);
}

/** 칸 i에 d를 적으면 겹치는 곳 */
export function clashes(cells: SudokuState['cells'], i: number, d: number): ('row' | 'col' | 'region')[] {
  const has = (a: readonly number[]) => a.some((j) => j !== i && cells[j]?.d === d);
  const out: ('row' | 'col' | 'region')[] = [];
  if (has(rowOf(i))) out.push('row');
  if (has(colOf(i))) out.push('col');
  if (has(REGION[regionOf(i)])) out.push('region');
  return out;
}

/** 칸 i를 채운 뒤 완성된 줄 */
export function completed(cells: SudokuState['cells'], i: number): { kind: 'row' | 'col' | 'region'; cells: number[] }[] {
  const full = (a: readonly number[]) => a.every((j) => cells[j]);
  const out: { kind: 'row' | 'col' | 'region'; cells: number[] }[] = [];
  if (full(rowOf(i))) out.push({ kind: 'row', cells: rowOf(i) });
  if (full(colOf(i))) out.push({ kind: 'col', cells: colOf(i) });
  if (full(REGION[regionOf(i)])) out.push({ kind: 'region', cells: [...REGION[regionOf(i)]] });
  return out;
}

export function legalMoves(s: SudokuState, seat: Seat = s.turn): SudokuMove[] {
  if (s.over || seat !== s.turn) return [];
  const k = destination(s);
  const ban = bannedDigits(s, seat);
  const out: SudokuMove[] = [];
  for (const i of k ? REGION[k] : ALL_CELLS) {
    if (s.cells[i]) continue;
    for (let d = 1; d <= 9; d++) if (!ban.includes(d) && clashes(s.cells, i, d).length === 0) out.push({ i, d });
  }
  return out;
}

/** 수 하나를 검사합니다. 문제가 없으면 null */
export function check(s: SudokuState, seat: Seat, m: SudokuMove): SudokuReason | null {
  if (s.over) return 'over';
  if (seat !== s.turn) return 'turn';
  if (!Number.isInteger(m.i) || m.i < 0 || m.i > 80) return 'cell';
  if (!Number.isInteger(m.d) || m.d < 1 || m.d > 9) return 'digit';
  if (s.cells[m.i]) return 'filled';
  const k = destination(s);
  if (k && regionOf(m.i) !== k) return 'dest';
  if (bannedDigits(s, seat).includes(m.d)) return 'recent';
  const c = clashes(s.cells, m.i, m.d);
  return c.length ? c[0] : null;
}

export function init(config: SudokuConfig): SudokuState {
  return { cells: Array(81).fill(null), first: config.first, turn: config.first, last: 0, log: [], over: null };
}

export function play(s0: SudokuState, seat: Seat, m: SudokuMove): MoveResult<SudokuState> {
  const bad = check(s0, seat, m);
  if (bad) return { ok: false, reason: bad };
  const s: SudokuState = structuredClone(s0);
  s.cells[m.i] = { d: m.d, seat, n: s.log.length + 1 };
  s.log.push({ seat, i: m.i, d: m.d });
  const done = completed(s.cells, m.i);
  if (done.length) {
    s.over = { winner: seat, reason: 'line', detail: { cell: m.i, lines: done } };
    return { ok: true, state: s };
  }
  s.last = m.d;
  s.turn = other(seat);
  if (legalMoves(s).length === 0) s.over = { winner: seat, reason: 'choke', detail: { region: m.d } };
  return { ok: true, state: s };
}

export const sudokuDuel: GameDef<SudokuState, SudokuMove, SudokuConfig> = {
  id: 'sudoku-duel',
  name: '스도쿠 듀얼',
  players: { min: 2, max: 2 },
  init: (config) => init(config),
  toAct: (s) => (s.over ? [] : [s.turn]),
  legalMoves,
  play,
  result: (s) => s.over,
  // 모든 정보가 공개된 게임이라 그대로 보여 줍니다.
  view: (s) => s,
  bot: (s, seat, level, rng) => (seat === s.turn ? sudokuBot(s, level, rng) : null),
};
