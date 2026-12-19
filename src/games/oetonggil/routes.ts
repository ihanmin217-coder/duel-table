/**
 * 외통길 길 계산: 시작 카드마다 입구에서 출구까지 이어지는 "가능한 길"을 모두 나열해 두고,
 * 판의 타일·숫자와 맞는 길만 걸러서 완성·막힘을 판정합니다.
 * (사용자의 외통길 시뮬레이터 엔진을 TypeScript로 옮긴 것)
 *
 * - 칸 i = 행 × 6 + 열 (0~35). 변(방향): 0 위, 1 오른쪽, 2 아래, 3 왼쪽
 * - 조각 1~6은 두 변을 잇습니다: 1 위·오른쪽, 2 위·아래(직선), 3 위·왼쪽, 4 오른쪽·아래, 5 좌우(직선), 6 아래·왼쪽
 * - 숫자 칸 s: 0~5는 1~6행, 6~11은 A~F열
 */
import { CARDS } from './cards.js';

export const N = 6;
export const CELLS = 36;
export const SLOTS = 12;

/** 조각이 잇는 두 변 */
export const PIECE_SIDES: readonly (readonly [number, number])[] = [[0, 0], [0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]];
/** PID[a][b] = 변 a와 b를 잇는 조각 */
const PID = [[0, 1, 2, 3], [1, 0, 4, 5], [2, 4, 0, 6], [3, 5, 6, 0]];

export interface Route {
  /** 칸별 조각 (길이 지나지 않으면 0) */
  p: Uint8Array;
  /** 줄별 타일 수 (숫자 칸 순서) */
  cnt: Uint8Array;
  /** 길이 지나는 칸 (입구부터 순서대로) */
  cells: number[];
}

const cache = new Map<number, Route[]>();

/** 시작 카드 card에서 완성할 수 있는 길 전체 (카드의 타일·숫자 반영) */
export function routesOf(card: number): Route[] {
  const hit = cache.get(card);
  if (hit) return hit;
  const K = CARDS[card];
  const fix = new Uint8Array(CELLS);
  const lim = new Uint8Array(SLOTS);
  K.t.forEach(([i, q]) => (fix[i] = q));
  K.n.forEach(([s, v]) => (lim[s] = v));
  const need = K.t.length;
  const [goal, od] = K.out;
  const seen = new Uint8Array(CELLS);
  const mark = new Int32Array(CELLS);
  const stack = new Int32Array(CELLS);
  const cnt = new Uint8Array(SLOTS);
  const piece = new Uint8Array(CELLS);
  const path: number[] = [];
  const out: Route[] = [];
  let stamp = 0;

  // y에서 빈칸만 지나 출구 칸과 아직 안 지난 고정 타일에 모두 닿을 수 있는지
  const reach = (x: number): boolean => {
    stamp++;
    let sp = 0;
    stack[sp++] = x;
    mark[x] = stamp;
    while (sp) {
      const y = stack[--sp], r = (y / N) | 0, c = y % N;
      const nb = [c < 5 ? y + 1 : -1, r < 5 ? y + N : -1, c ? y - 1 : -1, r ? y - N : -1];
      for (const z of nb) if (z >= 0 && !seen[z] && mark[z] !== stamp) { mark[z] = stamp; stack[sp++] = z; }
    }
    if (mark[goal] !== stamp) return false;
    for (const [i] of K.t) if (!seen[i] && mark[i] !== stamp) return false;
    return true;
  };

  const go = (x: number, from: number, got: number) => {
    const r = (x / N) | 0, c = x % N;
    if ((lim[r] && cnt[r] === lim[r]) || (lim[N + c] && cnt[N + c] === lim[N + c])) return;
    const f = fix[x];
    seen[x] = 1; cnt[r]++; cnt[N + c]++; path.push(x);
    if (f) got++;
    if (x === goal) {
      const q = from === od ? 0 : PID[from][od];
      if (q && (!f || f === q) && got === need && lim.every((v, s) => !v || v === cnt[s])) {
        piece[x] = q;
        out.push({ p: piece.slice(), cnt: cnt.slice(), cells: path.slice() });
        piece[x] = 0;
      }
    } else {
      for (let d = 0; d < 4; d++) {
        if (d === from || (f && f !== PID[from][d])) continue;
        if (d === 0 ? r === 0 : d === 1 ? c === 5 : d === 2 ? r === 5 : c === 0) continue;
        const y = d === 0 ? x - N : d === 1 ? x + 1 : d === 2 ? x + N : x - 1;
        if (seen[y] || !reach(y)) continue;
        piece[x] = PID[from][d];
        go(y, (d + 2) % 4, got);
        piece[x] = 0;
      }
    }
    seen[x] = 0; cnt[r]--; cnt[N + c]--; path.pop();
  };
  go(K.in[0], K.in[1], 0);
  cache.set(card, out);
  return out;
}

/** 길이 지금 판의 타일·숫자와 맞는지 (판의 모든 타일이 그 길 위에 같은 조각으로 있어야 함) */
export function fits(r: Route, tiles: readonly number[], nums: readonly number[]): boolean {
  for (let i = 0; i < CELLS; i++) if (tiles[i] && r.p[i] !== tiles[i]) return false;
  for (let s = 0; s < SLOTS; s++) if (nums[s] && r.cnt[s] !== nums[s]) return false;
  return true;
}

/** 아직 완성할 수 있는 길들 */
export function possibleRoutes(card: number, tiles: readonly number[], nums: readonly number[], list: readonly Route[] = routesOf(card)): Route[] {
  return list.filter((r) => fits(r, tiles, nums));
}

/** 판이 완성 상태인지: 맞는 길 중 빈칸이 하나도 없는 길이 있으면 완성 */
export function completedRoute(card: number, tiles: readonly number[], nums: readonly number[]): Route | null {
  for (const r of routesOf(card)) if (fits(r, tiles, nums) && r.cells.every((i) => tiles[i])) return r;
  return null;
}

export const adjacent = (a: number, b: number): boolean => {
  const d = Math.abs(a - b);
  return d === N || (d === 1 && ((a / N) | 0) === ((b / N) | 0));
};

/** 한 턴의 칸들이 가로나 세로 한 줄로 나란히 이어졌는지 (ㄱ자 금지) */
export function straight(cells: readonly number[]): boolean {
  const s = [...cells].sort((a, b) => a - b);
  const d = s.length > 1 ? s[1] - s[0] : 0;
  return s.every((x, i) => !i || (x - s[i - 1] === d && adjacent(x, s[i - 1])));
}

export const cellName = (i: number): string => 'ABCDEF'[i % N] + (((i / N) | 0) + 1);
export const slotName = (s: number): string => (s < N ? `${s + 1}행` : `${'ABCDEF'[s - N]}열`);
