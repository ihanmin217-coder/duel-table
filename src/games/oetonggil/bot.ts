/**
 * 외통길 봇 (사용자의 외통길 시뮬레이터 AI를 옮긴 것)
 *
 * - 쉬움: 자주 실수하고 상대의 실수(막힌 판)도 놓칩니다.
 * - 보통: 상대가 바로 완성할 수를 피하며 가끔 실수합니다.
 * - 어려움: 실수가 없고, 남은 길이 60개 이하가 되면 끝까지 읽으려 합니다.
 * 세 봇 모두 일부러 판을 망치는 속임수는 쓰지 않습니다. 길 증명은 길이 있으면 바로 해냅니다.
 */
import type { BotLevel, Seat } from '../../core/game.js';
import type { PathMove, PathState, Placement } from './engine.js';
import { CELLS, SLOTS, adjacent, possibleRoutes, straight, type Route } from './routes.js';

const LV: Record<BotLevel, { slip: number; spot: number; see: number; K: number; lim?: number; budget?: number }> = {
  easy: { slip: 0.12, spot: 0.6, see: 0.75, K: 1 },
  normal: { slip: 0.03, spot: 0.9, see: 0.97, K: 16 },
  hard: { slip: 0, spot: 1, see: 1, K: 24, lim: 60, budget: 1500 },
};

/** 탐색용 가벼운 판 */
interface B {
  card: number;
  tiles: number[];
  nums: number[];
  tokens: number[];
  turn: Seat;
  list: Route[];
}

type TileMove = Extract<PathMove, { t: 'tile' }>;

const remaining = (r: Route, tiles: number[]) => r.cells.filter((i) => !tiles[i]);

/** 한 턴에 완성할 수 있으면 그 배치 */
function finish(S: B): Placement[] | null {
  for (const r of S.list) {
    const c = remaining(r, S.tiles);
    if (c.length && c.length <= 3 && straight(c)) return c.map((i) => [i, r.p[i]]);
  }
  return null;
}

function apply(S: B, m: TileMove): B {
  const tiles = S.tiles.slice();
  m.cells.forEach(([i, p]) => (tiles[i] = p));
  const nums = S.nums.slice();
  const tokens = S.tokens.slice();
  if (m.num) { nums[m.num.s] = m.num.v; tokens[S.turn]--; }
  return { card: S.card, tiles, nums, tokens, turn: (1 - S.turn) as Seat, list: possibleRoutes(S.card, tiles, nums, S.list) };
}

/** 길 위에서 서로 나란한 1~3칸 묶음 */
function subsets(cells: number[]): number[][] {
  const out: number[][] = [];
  const n = cells.length;
  for (let a = 0; a < n; a++) {
    out.push([cells[a]]);
    for (let b = a + 1; b < n; b++) {
      if (adjacent(cells[a], cells[b])) out.push([cells[a], cells[b]]);
      for (let c = b + 1; c < n; c++) if (straight([cells[a], cells[b], cells[c]])) out.push([cells[a], cells[b], cells[c]]);
    }
  }
  return out;
}

/** 완성 가능성을 남기는 모든 수 */
function safeMoves(S: B): TileMove[] {
  const seen = new Set<string>();
  const out: TileMove[] = [];
  for (const r of S.list) {
    for (const c of subsets(remaining(r, S.tiles))) {
      const cells: Placement[] = c.map((i) => [i, r.p[i]]);
      const k = cells.join(';');
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ t: 'tile', cells });
      if (S.tokens[S.turn] < 1) continue;
      const t = S.tiles.slice();
      cells.forEach(([i, p]) => (t[i] = p));
      const L = possibleRoutes(S.card, t, S.nums, S.list);
      if (L.length < 2) continue;
      for (let s = 0; s < SLOTS; s++) {
        if (S.nums[s]) continue;
        const vs = new Set(L.map((x) => x.cnt[s]));
        if (vs.size > 1) for (const v of vs) if (v >= 1 && v <= 6) out.push({ t: 'tile', cells, num: { s, v } });
      }
    }
  }
  return out;
}

/** 종반 완전 탐색: 차례인 쪽이 이기면 true, 지면 false, 예산을 넘기면 null */
function solver(budget0: number) {
  let budget = budget0;
  const memo = new Map<string, boolean>();
  const solve = (S: B): boolean | null => {
    const key = `${S.tiles.join('')}|${S.nums.join('')}|${S.tokens[S.turn]}${S.tokens[1 - S.turn]}`;
    const m = memo.get(key);
    if (m !== undefined) return m;
    if (finish(S)) { memo.set(key, true); return true; }
    if (--budget < 0) return null;
    const mv = safeMoves(S).map((x) => [x, apply(S, x)] as const);
    budget -= mv.length >> 3;
    mv.sort((a, b) => a[1].list.length - b[1].list.length);
    let unk = false;
    for (const [, T] of mv) {
      const r = solve(T);
      if (r === false) { memo.set(key, true); return true; }
      if (r === null) { unk = true; if (budget < 0) return null; }
    }
    if (unk) return null;
    memo.set(key, false);
    return false;
  };
  return { solve, left: () => budget };
}

/** 검산하지 않고 놓는 수 (실수) */
function wild(S: B, rng: () => number): PathMove {
  const e: number[] = [];
  for (let i = 0; i < CELLS; i++) if (!S.tiles[i]) e.push(i);
  if (!e.length) return { t: 'call' };
  const c = [e[Math.floor(rng() * e.length)]];
  const want = 1 + Math.floor(rng() * 3);
  for (const x of e) if (c.length < want && !c.includes(x) && c.some((y) => adjacent(x, y)) && straight([...c, x]) && rng() < 0.5) c.push(x);
  return { t: 'tile', cells: c.map((i) => [i, 1 + Math.floor(rng() * 6)]) };
}

/** 가능한 길 하나를 골라 그 위에 놓는 수 */
function sample(S: B, rng: () => number): TileMove {
  const r = S.list[Math.floor(rng() * S.list.length)];
  const rem = remaining(r, S.tiles);
  const want = 1 + Math.floor(rng() * 3);
  const c = [rem[Math.floor(rng() * rem.length)]];
  while (c.length < want) {
    const q = rem.filter((x) => !c.includes(x) && c.some((y) => adjacent(x, y)) && straight([...c, x]));
    if (!q.length) break;
    c.push(q[Math.floor(rng() * q.length)]);
  }
  const mv: TileMove = { t: 'tile', cells: c.map((i) => [i, r.p[i]]) };
  if (rng() < 0.28 && S.tokens[S.turn] > 0) {
    const s = Math.floor(rng() * SLOTS);
    const v = r.cnt[s];
    if (!S.nums[s] && v >= 1 && v <= 6) mv.num = { s, v };
  }
  return mv;
}

export function oetonggilBot(s: PathState, level: BotLevel, rng: () => number): PathMove | null {
  const L = LV[level];
  if (s.phase === 'draft') {
    const pool = s.cut === null ? s.offer : s.offer.filter((c) => c !== s.cut);
    const card = pool[Math.floor(rng() * pool.length)];
    return s.cut === null ? { t: 'cut', card } : { t: 'pick', card };
  }
  const S: B = { card: s.card, tiles: s.tiles.slice(), nums: s.nums.slice(), tokens: s.tokens.slice(), turn: s.turn, list: possibleRoutes(s.card, s.tiles, s.nums) };
  if (s.phase === 'proof') {
    const r = S.list[0];
    return r ? { t: 'prove', cells: remaining(r, S.tiles).map((i) => [i, r.p[i]]) } : { t: 'concede' };
  }
  if (!S.list.length) return rng() < L.spot || S.tiles.every((x) => x) ? { t: 'call' } : wild(S, rng);
  const f = finish(S);
  if (f && rng() < L.see) return { t: 'tile', cells: f };
  if (rng() < L.slip) return wild(S, rng);
  if (L.lim && S.list.length <= L.lim) {
    const { solve, left } = solver(L.budget!);
    const mv = safeMoves(S).map((x) => [x, apply(S, x)] as const).sort((a, b) => a[1].list.length - b[1].list.length);
    const open: TileMove[] = [];
    for (const [x, T] of mv) {
      const r = solve(T);
      if (r === false) return x;
      if (r === null) open.push(x);
      if (left() < 0) break;
    }
    if (open.length) return open[Math.floor(rng() * open.length)];
  }
  let first: TileMove | null = null;
  for (let k = 0; k < L.K; k++) {
    const x = sample(S, rng);
    first ??= x;
    if (L.K === 1 || !finish(apply(S, x))) return x;
  }
  return first;
}
