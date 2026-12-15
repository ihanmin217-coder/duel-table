/**
 * 스도쿠 듀얼 봇 (프로토타입의 봇을 그대로 옮김)
 * - 쉬움: 이기는 수가 있으면 60% 확률로 두고, 아니면 무작위
 * - 보통: 한 수 앞을 보고 상대의 선택지를 줄이는 수
 * - 어려움: 비트마스크로 몇 수 앞까지 읽는 탐색 (시간 예산 안에서 깊이 3→4→5)
 */
import type { BotLevel, Seat } from '../../core/game.js';
import { completed, destination, legalMoves, REGION, regionOf, type SudokuMove, type SudokuState } from './engine.js';

const other = (s: Seat): Seat => (s === 0 ? 1 : 0);
const pick = <T>(a: T[], rng: () => number): T => a[Math.floor(rng() * a.length)];
const put = (cells: SudokuState['cells'], m: SudokuMove): SudokuState['cells'] => {
  const c = cells.slice();
  c[m.i] = { d: m.d, seat: 0, n: 0 };
  return c;
};
const wins = (cells: SudokuState['cells'], m: SudokuMove) => completed(put(cells, m), m.i).length > 0;

function easy(s: SudokuState, ms: SudokuMove[], rng: () => number): SudokuMove {
  const w = ms.filter((m) => wins(s.cells, m));
  return w.length && rng() < 0.6 ? w[0] : pick(ms, rng);
}

function normal(s: SudokuState, ms: SudokuMove[], rng: () => number): SudokuMove {
  let best = ms[0];
  let bestScore = -Infinity;
  for (const m of ms) {
    const cells = put(s.cells, m);
    let score: number;
    if (completed(cells, m.i).length) score = 1e4;
    else {
      const next: SudokuState = { ...s, cells, last: m.d, turn: other(s.turn), over: null };
      const om = legalMoves(next);
      if (!om.length) score = 9e3;
      else if (om.some((o) => wins(cells, o))) score = -9e3;
      else score = -om.length;
    }
    score += rng() * 4;
    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }
  return best;
}

export interface HardOptions {
  /** 탐색을 강제로 멈추는 시간 (ms) */
  hardLimitMs?: number;
  /** 이 시간이 지나면 더 깊이 읽지 않음 (ms) */
  softLimitMs?: number;
}

function hard(s: SudokuState, ms: SudokuMove[], rng: () => number, opt: HardOptions = {}): SudokuMove {
  if (!destination(s)) return normal(s, ms, rng);
  const hardLimit = opt.hardLimitMs ?? 1500;
  const softLimit = opt.softLimitMs ?? 500;
  const R = (i: number) => (i / 9) | 0;
  const C = (i: number) => i % 9;
  const B = (i: number) => regionOf(i) - 1;
  const d = new Int8Array(81);
  const rM = new Int32Array(9), cM = new Int32Array(9), bM = new Int32Array(9);
  const rC = new Int8Array(9), cC = new Int8Array(9), bC = new Int8Array(9);
  s.cells.forEach((c, i) => {
    if (!c) return;
    d[i] = c.d;
    const bit = 1 << c.d;
    rM[R(i)] |= bit; cM[C(i)] |= bit; bM[B(i)] |= bit;
    rC[R(i)]++; cC[C(i)]++; bC[B(i)]++;
  });
  const hist: number[][] = [0, 1].map((p) => s.log.filter((e) => e.seat === p).map((e) => e.d));
  // 수 인코딩: 칸 × 10 + 숫자
  const gen = (p: Seat, k: number): number[] => {
    const h = hist[p], n = h.length;
    const ban = (n > 0 ? 1 << h[n - 1] : 0) | (n > 1 ? 1 << h[n - 2] : 0) | (n > 2 ? 1 << h[n - 3] : 0);
    const out: number[] = [];
    for (const i of REGION[k]) {
      if (d[i]) continue;
      const used = rM[R(i)] | cM[C(i)] | bM[B(i)] | ban;
      for (let x = 1; x <= 9; x++) if (!((used >> x) & 1)) out.push(i * 10 + x);
    }
    return out;
  };
  const undo = (p: Seat, mv: number) => {
    const i = (mv / 10) | 0, x = mv % 10, bit = ~(1 << x);
    d[i] = 0; rM[R(i)] &= bit; cM[C(i)] &= bit; bM[B(i)] &= bit; hist[p].pop();
    rC[R(i)]--; cC[C(i)]--; bC[B(i)]--;
  };
  // 세 카운터를 모두 올린 뒤 완성 여부를 봅니다 (단락 평가로 덜 세지 않도록).
  const applyAll = (p: Seat, mv: number): boolean => {
    const i = (mv / 10) | 0, x = mv % 10, bit = 1 << x;
    d[i] = x; rM[R(i)] |= bit; cM[C(i)] |= bit; bM[B(i)] |= bit; hist[p].push(x);
    const a = ++rC[R(i)] === 9, b = ++cC[C(i)] === 9, c = ++bC[B(i)] === 9;
    return a || b || c;
  };
  const WIN = 1e6, t0 = Date.now();
  let stop = false, nodes = 0;
  const negamax = (p: Seat, k: number, depth: number, a: number, b: number): number => {
    if ((++nodes & 1023) === 0 && Date.now() - t0 > hardLimit) stop = true;
    if (stop) return 0;
    const list = gen(p, k);
    if (!list.length) return -WIN - depth;
    if (depth === 0) return list.length;
    let best = -Infinity;
    for (const mv of list) {
      const v = applyAll(p, mv) ? WIN + depth : -negamax(other(p), mv % 10, depth - 1, -b, -a);
      undo(p, mv);
      if (v > best) best = v;
      if (best > a) a = best;
      if (a >= b) break;
    }
    return best;
  };
  const p = s.turn;
  const root = gen(p, destination(s));
  for (let j = root.length - 1; j > 0; j--) {
    const r = Math.floor(rng() * (j + 1));
    [root[j], root[r]] = [root[r], root[j]];
  }
  let choice = root[0];
  for (const depth of [3, 4, 5]) {
    let bm = root[0], bv = -Infinity;
    for (const mv of root) {
      const v = applyAll(p, mv) ? WIN + depth : -negamax(other(p), mv % 10, depth - 1, -Infinity, -bv);
      undo(p, mv);
      if (stop) break;
      if (v > bv) { bv = v; bm = mv; }
    }
    if (stop) break;
    choice = bm;
    if (bv >= WIN || Date.now() - t0 > softLimit) break;
  }
  return { i: (choice / 10) | 0, d: choice % 10 };
}

export function sudokuBot(s: SudokuState, level: BotLevel, rng: () => number = Math.random, opt?: HardOptions): SudokuMove | null {
  const ms = legalMoves(s);
  if (!ms.length) return null;
  if (level === 'easy') return easy(s, ms, rng);
  if (level === 'hard') return hard(s, ms, rng, opt);
  return normal(s, ms, rng);
}
