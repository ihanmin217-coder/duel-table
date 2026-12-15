/**
 * 1·2·3 포커 봇. 자기에게 보이는 정보(PokerView)만 사용합니다.
 *
 * - 쉬움: 아무 조합이나 내고, 베팅은 거의 따라가기만 합니다.
 * - 보통: 기본 베팅이 큰 라운드에 강한 조합을 쓰고, 상대의 말에 숨은 조합으로 이길 확률을 계산해 베팅합니다.
 * - 어려움: 보통에 더해, 공개된 상대 카드로 상대의 남은 카드를 추적하고, 잘 숨는 조합(두 종류를 말하는 조합)을 선호합니다.
 */
import type { BotLevel } from '../../core/game.js';
import { BET_CAP, CARDS_PER_DIGIT, declare, key, valueOf, type Combo, type PokerMove, type PokerView } from './engine.js';

const pick = <T>(a: T[], rng: () => number): T => a[Math.floor(rng() * a.length)];

/** 상대가 낼 수 있었던 조합들과 그 가중치 */
function opponentCombos(v: PokerView, level: BotLevel): { c: Combo; w: number }[] {
  const me = v.seat!;
  const opp = me === 0 ? 1 : 0;
  const said = v.declared[opp];
  // 이번 판에 공개된 상대 조합 (이미 낸 조합은 다시 낼 수 없음)
  const shown = v.rounds.filter((r) => r.combos[opp]).map((r) => r.combos[opp]!);
  const shownKeys = new Set(shown.map(key));
  // 상대가 자리별로 이미 쓴 것이 확인된 장수
  const spent = [0, 1, 2].map((pos) => [0, 1, 2, 3].map((d) => shown.filter((c) => c[pos] === d).length));
  const out: { c: Combo; w: number }[] = [];
  for (let h = 0; h <= 3; h++)
    for (let t = 0; t <= 3; t++)
      for (let o = 0; o <= 3; o++) {
        const c: Combo = [h, t, o];
        if (h + t + o === 0 || shownKeys.has(key(c))) continue;
        if (said && declare(c).join() !== said.join()) continue;
        let w = 1;
        if (level === 'hard') {
          for (let pos = 0; pos < 3; pos++) w *= Math.max(0, CARDS_PER_DIGIT - spent[pos][c[pos]]) / CARDS_PER_DIGIT;
        }
        if (w > 0) out.push({ c, w });
      }
  return out;
}

export function winChance(v: PokerView, mine: Combo, level: BotLevel): number {
  const opts = opponentCombos(v, level);
  let total = 0, score = 0;
  const my = valueOf(mine);
  for (const { c, w } of opts) {
    const x = valueOf(c);
    total += w;
    score += w * (my > x ? 1 : my === x ? 0.5 : 0);
  }
  return total ? score / total : 0.5;
}

function chooseCombo(v: PokerView, moves: PokerMove[], level: BotLevel, rng: () => number): PokerMove {
  if (level === 'easy') return pick(moves, rng);
  const combos = moves.map((m) => (m as { combo: Combo }).combo).sort((a, b) => valueOf(a) - valueOf(b));
  // 기본 베팅이 큰 라운드일수록 강한 조합을 씁니다. 연장전은 가장 강한 조합.
  if (v.phase === 'tiebreak') return { type: 'submit', combo: combos[combos.length - 1] };
  let q = 0.3 + 0.1 * v.base + (rng() - 0.5) * 0.3;
  q = Math.min(0.98, Math.max(0, q));
  const cand = combos.slice(Math.max(0, Math.floor(q * combos.length) - 3), Math.floor(q * combos.length) + 4);
  if (level === 'hard') {
    // 두 종류를 말하는 조합이 가장 잘 숨습니다 (룰북 팁)
    const hidden = cand.filter((c) => declare(c).length === 2);
    if (hidden.length) return { type: 'submit', combo: pick(hidden, rng) };
  }
  return { type: 'submit', combo: pick(cand.length ? cand : combos, rng) };
}

function chooseBet(v: PokerView, moves: PokerMove[], level: BotLevel, rng: () => number): PokerMove {
  const me = v.seat!;
  const opp = me === 0 ? 1 : 0;
  const has = (t: PokerMove['type']) => moves.some((m) => m.type === t);
  const raises = moves.filter((m): m is { type: 'raise'; to: number } => m.type === 'raise');
  const raiseTo = (to: number): PokerMove | null => {
    if (!raises.length) return null;
    const max = raises[raises.length - 1].to;
    return { type: 'raise', to: Math.max(raises[0].to, Math.min(max, to, BET_CAP)) };
  };
  const facing = v.bets[opp] > v.bets[me];

  if (level === 'easy') {
    if (facing) return rng() < 0.85 ? { type: 'call' } : { type: 'fold' };
    return rng() < 0.2 && raises.length ? raiseTo(v.bets[me] + 1)! : { type: 'check' };
  }

  const p = winChance(v, v.myCombo!, level);
  const bluff = level === 'hard' ? 0.12 : 0.08;
  if (facing) {
    const toCall = v.bets[opp] - v.bets[me];
    const odds = toCall / (v.pot + toCall); // 콜에 필요한 승률
    if (p > 0.8 && raises.length) return raiseTo(v.bets[opp] + 1 + Math.floor(p * 3))!;
    if (p >= odds || rng() < bluff) return { type: 'call' };
    return has('fold') ? { type: 'fold' } : { type: 'call' };
  }
  if (p > 0.65 && raises.length) return raiseTo(v.bets[me] + 1 + Math.floor((p - 0.5) * 6))!;
  if (p < 0.25 && raises.length && rng() < bluff) return raiseTo(v.bets[me] + 2)!;
  return { type: 'check' };
}

export function pokerBot(v: PokerView, moves: PokerMove[], level: BotLevel, rng: () => number = Math.random): PokerMove | null {
  if (!moves.length || v.seat === null) return null;
  return moves[0].type === 'submit' ? chooseCombo(v, moves, level, rng) : chooseBet(v, moves, level, rng);
}
