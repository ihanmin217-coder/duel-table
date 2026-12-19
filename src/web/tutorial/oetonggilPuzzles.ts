/** 외통길 튜토리얼 연습 문제: 1번 카드의 가장 짧은 길을 거의 다 채운 판 */
import { mulberry32 } from '../../core/game.js';
import { CARDS, init, type PathState } from '../../games/oetonggil/engine.js';
import { possibleRoutes, routesOf, straight } from '../../games/oetonggil/routes.js';

function nearlyDone(): { s: PathState; last: number[] } {
  const s = init({ first: 0, deck: 'basic' }, mulberry32(1));
  const K = CARDS[0];
  s.card = 0;
  s.tiles = Array(36).fill(0);
  s.nums = Array(12).fill(0);
  K.t.forEach(([i, p]) => (s.tiles[i] = p));
  K.n.forEach(([q, v]) => (s.nums[q] = v));
  const r = [...routesOf(0)].sort((a, b) => a.cells.length - b.cells.length)[0];
  const rest = r.cells.filter((i) => !s.tiles[i]);
  // 출구 쪽 끝에서 한 줄로 나란한 칸 3개를 남깁니다
  let k = Math.max(0, rest.length - 3);
  while (!straight(rest.slice(k))) k++;
  const last = rest.slice(k);
  for (const i of rest.slice(0, k)) s.tiles[i] = r.p[i];
  return { s, last };
}

/** 남은 빈칸이 한 줄로 나란해 한 번에 메워 이길 수 있는 판 */
export function finishPuzzle(): PathState {
  return nearlyDone().s;
}

/** 상대가 숫자를 놓아 길이 막힌 판: "막혔다!"를 선언하면 이깁니다 */
export function blockPuzzle(): PathState {
  const { s, last } = nearlyDone();
  // 남은 빈칸이 지나는 줄에, 길과 맞지 않는 숫자를 놓습니다
  const lines = [...new Set(last.flatMap((i) => [Math.floor(i / 6), 6 + (i % 6)]))];
  for (const q of [...lines, ...Array.from({ length: 12 }, (_, x) => x)]) {
    if (s.nums[q]) continue;
    for (let v = 1; v <= 6; v++) {
      const nums = s.nums.slice();
      nums[q] = v;
      if (!possibleRoutes(s.card, s.tiles, nums).length) {
        s.nums = nums;
        s.tokens[1]--;
        return s;
      }
    }
  }
  return s;
}
