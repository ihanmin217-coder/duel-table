/**
 * 1·2·3 포커와 넘버 트릭 튜토리얼의 마지막 연습 문제.
 * 튜토리얼은 플레이어(0번 좌석)가 이기는 장면으로 끝납니다.
 * 판은 실제 엔진으로 정해 둔 수순을 진행해서 만들므로, 기록·점수가 모두 규칙과 맞습니다.
 */
import { mulberry32, type Seat } from '../../core/game.js';
import { availableCombos, oneTwoThreePoker as poker, valueOf, type Combo, type PokerMove, type PokerState } from '../../games/one-two-three-poker/engine.js';
import { numberTrick as trick, type TrickState } from '../../games/number-trick/engine.js';

function must<S>(r: { ok: true; state: S } | { ok: false; reason: string }): S {
  if (!r.ok) throw new Error(`튜토리얼 수순이 규칙에 맞지 않습니다: ${r.reason}`);
  return r.state;
}

/**
 * 튜토리얼 상대: 남은 조합 중 가장 낮은 것을 내고, 베팅은 체크나 콜만 합니다.
 * 처음 배우는 사람이 이기는 경험을 하도록 일부러 약하게 둡니다.
 */
export function pokerTutor(s: PokerState, seat: Seat): PokerMove | null {
  const moves = poker.legalMoves(s, seat);
  if (!moves.length) return null;
  if (moves[0].type === 'submit') {
    const combos = moves.map((m) => (m as { combo: Combo }).combo);
    combos.sort((a, b) => valueOf(a) - valueOf(b));
    return { type: 'submit', combo: combos[0] };
  }
  return moves.find((m) => m.type === 'call') ?? moves.find((m) => m.type === 'check') ?? moves[0];
}

/** [상대(1번), 나(0번)] 순서의 9라운드 수순. 승자가 번갈아 바뀌어 9라운드 후 칩은 나 28, 상대 32입니다 */
const POKER_SCRIPT: [Combo, Combo][] = [
  [[1, 0, 0], [1, 1, 0]], // 나 승
  [[2, 1, 1], [0, 0, 1]], // 상대 승
  [[2, 2, 2], [0, 1, 2]], // 상대 승
  [[1, 1, 1], [2, 0, 0]], // 나 승
  [[3, 0, 0], [0, 2, 3]], // 상대 승
  [[1, 2, 2], [2, 1, 0]], // 나 승
  [[3, 1, 1], [1, 0, 2]], // 상대 승
  [[2, 0, 0], [2, 2, 1]], // 나 승
  [[3, 2, 2], [1, 2, 3]], // 상대 승
];

/**
 * 마지막 10라운드, 칩 28 대 32로 뒤진 상황.
 * 상대는 백의 자리 1·2·3을 모두 써서 0만 남았고, 나는 백의 자리 3이 세 장 남았습니다.
 */
export function pokerComeback(): PokerState {
  let s = poker.init({ bestOf: 1, first: 0 }, mulberry32(1));
  for (const [bot, me] of POKER_SCRIPT) {
    s = must(poker.play(s, 1, { type: 'submit', combo: bot }));
    s = must(poker.play(s, 0, { type: 'submit', combo: me }));
    while (s.phase === 'bet' && !s.over) s = must(poker.play(s, poker.toAct(s)[0], { type: 'check' }));
  }
  if (s.round !== 10 || s.chips[0] + s.bets[0] !== 28 || availableCombos(s.hands[1], s.usedCombos[1]).some((c) => c[0] > 0)) {
    throw new Error('포커 튜토리얼 판이 예상과 다릅니다');
  }
  return s;
}

/**
 * 넘버 트릭 4인, 3라운드(점수 2배)의 7번째 트릭. 나는 27점, 1등은 37점.
 * 테이블에 14·04·34가 나와 4가 셋입니다. 00을 내면 0도 셋이 되어 동률,
 * 가장 작은 카드인 00이 혼자 4점 × 2배 = 8점을 얻고 역전합니다. 55를 내면 집니다.
 */
const TRICK_SEED = 1249;
export const TRICK_WIN_CARD = 0;

export function trickComeback(): TrickState {
  const rng = mulberry32(TRICK_SEED * 7 + 3);
  let s = trick.init({ players: 4, first: 0 }, mulberry32(TRICK_SEED));
  while (!(s.round === 3 && s.hands[0].length === 2 && s.table.length === 3 && trick.toAct(s)[0] === 0)) {
    if (s.over || (s.round === 3 && s.hands[0].length < 2)) throw new Error('넘버 트릭 튜토리얼 판을 만들지 못했습니다');
    const seat = trick.toAct(s)[0];
    s = must(trick.play(s, seat, trick.bot!(s, seat, 'easy', rng)!));
  }
  return s;
}
