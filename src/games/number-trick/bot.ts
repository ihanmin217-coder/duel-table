/**
 * 넘버 트릭 봇. 자기에게 보이는 정보(TrickView)만 사용합니다:
 * 내 손패, 이번 라운드에 나온 카드, 각자 남은 손패 장수.
 *
 * - 쉬움: 낼 수 있는 카드 중 아무거나
 * - 보통: 남은 카드를 몇 번 무작위로 나눠 이번 라운드 끝까지 흉내 내 보고 가장 나은 카드
 * - 어려움: 같은 방법을 훨씬 많이 돌립니다
 */
import type { BotLevel, Seat } from '../../core/game.js';
import { deckFor, followable, judge, ROUNDS, type TrickMove, type TrickView } from './engine.js';

const SAMPLES: Record<BotLevel, number> = { easy: 0, normal: 6, hard: 40 };

function shuffle<T>(a: T[], rng: () => number): T[] {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 남은 트릭을 무작위로 끝까지 진행해 좌석별 점수를 더합니다 */
function playout(P: number, hands: number[][], lead: Seat, table: number[], pts: number[], mult: number, rng: () => number) {
  for (;;) {
    while (table.length < P) {
      const h = hands[(lead + table.length) % P];
      const o = followable(h, table[0]);
      const c = o[Math.floor(rng() * o.length)];
      h.splice(h.indexOf(c), 1);
      table.push(c);
    }
    const j = judge(table);
    j.points.forEach((x, i) => (pts[(lead + i) % P] += x * mult));
    lead = (lead + j.winner) % P;
    table = [];
    if (!hands[lead].length) return;
  }
}

/** 각 카드의 기대 가치 (내 점수 - 상대 평균 점수). 큰 순서 */
export function rateCards(v: TrickView, n: number, rng: () => number): { card: number; value: number }[] {
  const me = v.seat!;
  const P = v.players;
  const mine = v.myHand!;
  const opts = followable(mine, v.table[0]);
  const unknown = deckFor(P).filter((c) => !v.seen.includes(c) && !mine.includes(c));
  const mult = v.round === ROUNDS ? 2 : 1;
  const val = opts.map(() => 0);
  for (let s = 0; s < n; s++) {
    shuffle(unknown, rng);
    let x = 0;
    const others = v.handCounts.map((k, p) => (p === me ? [] : unknown.slice(x, (x += k))));
    opts.forEach((c, i) => {
      const hands = others.map((h, p) => (p === me ? mine.filter((y) => y !== c) : h.slice()));
      const pts = Array(P).fill(0);
      playout(P, hands, v.lead, [...v.table, c], pts, mult, rng);
      const rest = pts.reduce((a, y) => a + y, 0) - pts[me];
      val[i] += pts[me] - rest / (P - 1);
    });
  }
  return opts.map((card, i) => ({ card, value: n ? val[i] / n : 0 })).sort((a, b) => b.value - a.value);
}

export function numberTrickBot(v: TrickView, level: BotLevel, rng: () => number): TrickMove | null {
  if (!v.myHand || v.seat === null) return null;
  const opts = followable(v.myHand, v.table[0]);
  if (!opts.length) return null;
  if (opts.length === 1 || level === 'easy') return { card: opts[Math.floor(rng() * opts.length)] };
  return { card: rateCards(v, SAMPLES[level], rng)[0].card };
}
