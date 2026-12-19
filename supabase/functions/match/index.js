// 자동 생성 파일입니다. 고치려면 src/server/edge.ts를 고친 뒤 npm run build:functions

// src/server/edge.ts
import { createClient } from "npm:@supabase/supabase-js@2";

// src/core/game.ts
function replay(def, config, seed, moves, k = moves.length) {
  let s = def.init(config, mulberry32(seed));
  for (const [n, { seat, move }] of moves.slice(0, k).entries()) {
    const r = def.play(s, seat, move);
    if (!r.ok) throw new Error(`기보 ${n + 1}수가 규칙에 맞지 않습니다: ${r.reason}`);
    s = r.state;
  }
  return s;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// src/games/sudoku-duel/bot.ts
var other = (s) => s === 0 ? 1 : 0;
var pick = (a, rng) => a[Math.floor(rng() * a.length)];
var put = (cells, m) => {
  const c = cells.slice();
  c[m.i] = { d: m.d, seat: 0, n: 0 };
  return c;
};
var wins = (cells, m) => completed(put(cells, m), m.i).length > 0;
function easy(s, ms, rng) {
  const w = ms.filter((m) => wins(s.cells, m));
  return w.length && rng() < 0.6 ? w[0] : pick(ms, rng);
}
function normal(s, ms, rng) {
  let best = ms[0];
  let bestScore = -Infinity;
  for (const m of ms) {
    const cells = put(s.cells, m);
    let score;
    if (completed(cells, m.i).length) score = 1e4;
    else {
      const next = { ...s, cells, last: m.d, turn: other(s.turn), over: null };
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
function hard(s, ms, rng, opt = {}) {
  if (!destination(s)) return normal(s, ms, rng);
  const hardLimit = opt.hardLimitMs ?? 1500;
  const softLimit = opt.softLimitMs ?? 500;
  const R = (i) => i / 9 | 0;
  const C = (i) => i % 9;
  const B = (i) => regionOf(i) - 1;
  const d = new Int8Array(81);
  const rM = new Int32Array(9), cM = new Int32Array(9), bM = new Int32Array(9);
  const rC = new Int8Array(9), cC = new Int8Array(9), bC = new Int8Array(9);
  s.cells.forEach((c, i) => {
    if (!c) return;
    d[i] = c.d;
    const bit = 1 << c.d;
    rM[R(i)] |= bit;
    cM[C(i)] |= bit;
    bM[B(i)] |= bit;
    rC[R(i)]++;
    cC[C(i)]++;
    bC[B(i)]++;
  });
  const hist = [0, 1].map((p2) => s.log.filter((e) => e.seat === p2).map((e) => e.d));
  const gen = (p2, k) => {
    const h = hist[p2], n = h.length;
    const ban = (n > 0 ? 1 << h[n - 1] : 0) | (n > 1 ? 1 << h[n - 2] : 0) | (n > 2 ? 1 << h[n - 3] : 0);
    const out = [];
    for (const i of REGION[k]) {
      if (d[i]) continue;
      const used = rM[R(i)] | cM[C(i)] | bM[B(i)] | ban;
      for (let x = 1; x <= 9; x++) if (!(used >> x & 1)) out.push(i * 10 + x);
    }
    return out;
  };
  const undo = (p2, mv) => {
    const i = mv / 10 | 0, x = mv % 10, bit = ~(1 << x);
    d[i] = 0;
    rM[R(i)] &= bit;
    cM[C(i)] &= bit;
    bM[B(i)] &= bit;
    hist[p2].pop();
    rC[R(i)]--;
    cC[C(i)]--;
    bC[B(i)]--;
  };
  const applyAll = (p2, mv) => {
    const i = mv / 10 | 0, x = mv % 10, bit = 1 << x;
    d[i] = x;
    rM[R(i)] |= bit;
    cM[C(i)] |= bit;
    bM[B(i)] |= bit;
    hist[p2].push(x);
    const a = ++rC[R(i)] === 9, b = ++cC[C(i)] === 9, c = ++bC[B(i)] === 9;
    return a || b || c;
  };
  const WIN = 1e6, t0 = Date.now();
  let stop = false, nodes = 0;
  const negamax = (p2, k, depth, a, b) => {
    if ((++nodes & 1023) === 0 && Date.now() - t0 > hardLimit) stop = true;
    if (stop) return 0;
    const list = gen(p2, k);
    if (!list.length) return -WIN - depth;
    if (depth === 0) return list.length;
    let best = -Infinity;
    for (const mv of list) {
      const v = applyAll(p2, mv) ? WIN + depth : -negamax(other(p2), mv % 10, depth - 1, -b, -a);
      undo(p2, mv);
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
      if (v > bv) {
        bv = v;
        bm = mv;
      }
    }
    if (stop) break;
    choice = bm;
    if (bv >= WIN || Date.now() - t0 > softLimit) break;
  }
  return { i: choice / 10 | 0, d: choice % 10 };
}
function sudokuBot(s, level, rng = Math.random, opt) {
  const ms = legalMoves(s);
  if (!ms.length) return null;
  if (level === "easy") return easy(s, ms, rng);
  if (level === "hard") return hard(s, ms, rng, opt);
  return normal(s, ms, rng);
}

// src/games/sudoku-duel/engine.ts
var range9 = [0, 1, 2, 3, 4, 5, 6, 7, 8];
var regionOf = (i) => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor(i % 9 / 3) + 1;
var ALL_CELLS = Array.from({ length: 81 }, (_, i) => i);
var REGION = [[], ...range9.map((k) => ALL_CELLS.filter((i) => regionOf(i) === k + 1))];
var rowOf = (i) => range9.map((c) => Math.floor(i / 9) * 9 + c);
var colOf = (i) => range9.map((r) => r * 9 + i % 9);
var other2 = (s) => s === 0 ? 1 : 0;
var destination = (s) => s.last;
function bannedDigits(s, seat) {
  return s.log.filter((e) => e.seat === seat).slice(-3).map((e) => e.d);
}
function clashes(cells, i, d) {
  const has = (a) => a.some((j) => j !== i && cells[j]?.d === d);
  const out = [];
  if (has(rowOf(i))) out.push("row");
  if (has(colOf(i))) out.push("col");
  if (has(REGION[regionOf(i)])) out.push("region");
  return out;
}
function completed(cells, i) {
  const full = (a) => a.every((j) => cells[j]);
  const out = [];
  if (full(rowOf(i))) out.push({ kind: "row", cells: rowOf(i) });
  if (full(colOf(i))) out.push({ kind: "col", cells: colOf(i) });
  if (full(REGION[regionOf(i)])) out.push({ kind: "region", cells: [...REGION[regionOf(i)]] });
  return out;
}
function legalMoves(s, seat = s.turn) {
  if (s.over || seat !== s.turn) return [];
  const k = destination(s);
  const ban = bannedDigits(s, seat);
  const out = [];
  for (const i of k ? REGION[k] : ALL_CELLS) {
    if (s.cells[i]) continue;
    for (let d = 1; d <= 9; d++) if (!ban.includes(d) && clashes(s.cells, i, d).length === 0) out.push({ i, d });
  }
  return out;
}
function check(s, seat, m) {
  if (s.over) return "over";
  if (seat !== s.turn) return "turn";
  if (!Number.isInteger(m.i) || m.i < 0 || m.i > 80) return "cell";
  if (!Number.isInteger(m.d) || m.d < 1 || m.d > 9) return "digit";
  if (s.cells[m.i]) return "filled";
  const k = destination(s);
  if (k && regionOf(m.i) !== k) return "dest";
  if (bannedDigits(s, seat).includes(m.d)) return "recent";
  const c = clashes(s.cells, m.i, m.d);
  return c.length ? c[0] : null;
}
function init(config) {
  return { cells: Array(81).fill(null), first: config.first, turn: config.first, last: 0, log: [], over: null };
}
function play(s0, seat, m) {
  const bad = check(s0, seat, m);
  if (bad) return { ok: false, reason: bad };
  const s = structuredClone(s0);
  s.cells[m.i] = { d: m.d, seat, n: s.log.length + 1 };
  s.log.push({ seat, i: m.i, d: m.d });
  const done = completed(s.cells, m.i);
  if (done.length) {
    s.over = { winner: seat, reason: "line", detail: { cell: m.i, lines: done } };
    return { ok: true, state: s };
  }
  s.last = m.d;
  s.turn = other2(seat);
  if (legalMoves(s).length === 0) s.over = { winner: seat, reason: "choke", detail: { region: m.d } };
  return { ok: true, state: s };
}
var sudokuDuel = {
  id: "sudoku-duel",
  name: "스도쿠 듀얼",
  players: { min: 2, max: 2 },
  init: (config) => init(config),
  toAct: (s) => s.over ? [] : [s.turn],
  legalMoves,
  play,
  result: (s) => s.over,
  // 모든 정보가 공개된 게임이라 그대로 보여 줍니다.
  view: (s) => s,
  bot: (s, seat, level, rng) => seat === s.turn ? sudokuBot(s, level, rng) : null
};

// src/games/one-two-three-poker/bot.ts
var pick2 = (a, rng) => a[Math.floor(rng() * a.length)];
function opponentCombos(v, level) {
  const me = v.seat;
  const opp = me === 0 ? 1 : 0;
  const said = v.declared[opp];
  const shown = v.rounds.filter((r) => r.combos[opp]).map((r) => r.combos[opp]);
  const shownKeys = new Set(shown.map(key));
  const spent = [0, 1, 2].map((pos) => [0, 1, 2, 3].map((d) => shown.filter((c) => c[pos] === d).length));
  const out = [];
  for (let h = 0; h <= 3; h++)
    for (let t = 0; t <= 3; t++)
      for (let o = 0; o <= 3; o++) {
        const c = [h, t, o];
        if (h + t + o === 0 || shownKeys.has(key(c))) continue;
        if (said && declare(c).join() !== said.join()) continue;
        let w = 1;
        if (level === "hard") {
          for (let pos = 0; pos < 3; pos++) w *= Math.max(0, CARDS_PER_DIGIT - spent[pos][c[pos]]) / CARDS_PER_DIGIT;
        }
        if (w > 0) out.push({ c, w });
      }
  return out;
}
function winChance(v, mine, level) {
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
function chooseCombo(v, moves, level, rng) {
  if (level === "easy") return pick2(moves, rng);
  const combos = moves.map((m) => m.combo).sort((a, b) => valueOf(a) - valueOf(b));
  if (v.phase === "tiebreak") return { type: "submit", combo: combos[combos.length - 1] };
  let q = 0.3 + 0.1 * v.base + (rng() - 0.5) * 0.3;
  q = Math.min(0.98, Math.max(0, q));
  const cand = combos.slice(Math.max(0, Math.floor(q * combos.length) - 3), Math.floor(q * combos.length) + 4);
  if (level === "hard") {
    const hidden = cand.filter((c) => declare(c).length === 2);
    if (hidden.length) return { type: "submit", combo: pick2(hidden, rng) };
  }
  return { type: "submit", combo: pick2(cand.length ? cand : combos, rng) };
}
function chooseBet(v, moves, level, rng) {
  const me = v.seat;
  const opp = me === 0 ? 1 : 0;
  const has = (t) => moves.some((m) => m.type === t);
  const raises = moves.filter((m) => m.type === "raise");
  const raiseTo = (to) => {
    if (!raises.length) return null;
    const max = raises[raises.length - 1].to;
    return { type: "raise", to: Math.max(raises[0].to, Math.min(max, to, BET_CAP)) };
  };
  const facing = v.bets[opp] > v.bets[me];
  if (level === "easy") {
    if (facing) return rng() < 0.85 ? { type: "call" } : { type: "fold" };
    return rng() < 0.2 && raises.length ? raiseTo(v.bets[me] + 1) : { type: "check" };
  }
  const p = winChance(v, v.myCombo, level);
  const bluff = level === "hard" ? 0.12 : 0.08;
  if (facing) {
    const toCall = v.bets[opp] - v.bets[me];
    const odds = toCall / (v.pot + toCall);
    if (p > 0.8 && raises.length) return raiseTo(v.bets[opp] + 1 + Math.floor(p * 3));
    if (p >= odds || rng() < bluff) return { type: "call" };
    return has("fold") ? { type: "fold" } : { type: "call" };
  }
  if (p > 0.65 && raises.length) return raiseTo(v.bets[me] + 1 + Math.floor((p - 0.5) * 6));
  if (p < 0.25 && raises.length && rng() < bluff) return raiseTo(v.bets[me] + 2);
  return { type: "check" };
}
function pokerBot(v, moves, level, rng = Math.random) {
  if (!moves.length || v.seat === null) return null;
  return moves[0].type === "submit" ? chooseCombo(v, moves, level, rng) : chooseBet(v, moves, level, rng);
}

// src/games/one-two-three-poker/engine.ts
var ROUNDS = 10;
var BASE_BETS = [1, 1, 1, 1, 2, 2, 2, 3, 3, 5];
var START_CHIPS = 30;
var BET_CAP = 12;
var CARDS_PER_DIGIT = 3;
var other3 = (s) => s === 0 ? 1 : 0;
var key = (c) => c.join("");
var valueOf = (c) => c[0] * 100 + c[1] * 10 + c[2];
var declare = (c) => [1, 2, 3].filter((d) => c.includes(d));
var newHand = () => [0, 1, 2].map(() => [0, 1, 2, 3].map(() => CARDS_PER_DIGIT));
var baseBet = (round) => BASE_BETS[round - 1] ?? 0;
function availableCombos(hand, used) {
  const out = [];
  for (let h = 0; h <= 3; h++) {
    if (!hand[0][h]) continue;
    for (let t = 0; t <= 3; t++) {
      if (!hand[1][t]) continue;
      for (let o = 0; o <= 3; o++) {
        if (!hand[2][o]) continue;
        const c = [h, t, o];
        if (h + t + o === 0 || used.includes(key(c))) continue;
        out.push(c);
      }
    }
  }
  return out;
}
function startGame(s, first) {
  s.gameFirst = first;
  s.round = 0;
  s.chips = [START_CHIPS, START_CHIPS];
  s.hands = [newHand(), newHand()];
  s.usedCombos = [[], []];
  s.rounds = [];
  startRound(s, first);
}
function startRound(s, first) {
  s.round += 1;
  s.roundFirst = first;
  s.submitted = [null, null];
  s.pending = [];
  s.phase = "submit";
  const base = baseBet(s.round);
  s.bets = [0, 1].map((p) => Math.min(base, s.chips[p]));
  s.chips = s.chips.map((c, p) => c - s.bets[p]);
  const can = [0, 1].map((p) => availableCombos(s.hands[p], s.usedCombos[p]).length > 0);
  if (!can[0] || !can[1]) {
    const winner = can[0] ? 0 : can[1] ? 1 : null;
    finishRound(s, "nocombo", winner);
  }
}
function equalize(s) {
  const m = Math.min(s.bets[0], s.bets[1]);
  for (const p of [0, 1]) {
    s.chips[p] += s.bets[p] - m;
    s.bets[p] = m;
  }
}
function finishRound(s, how, winner, folder) {
  const pot = s.bets[0] + s.bets[1];
  if (winner === null) s.chips = s.chips.map((c, p) => c + s.bets[p]);
  else s.chips[winner] += pot;
  s.rounds.push({
    round: s.round,
    base: baseBet(s.round),
    first: s.roundFirst,
    combos: [...s.submitted],
    declared: s.submitted.map((c) => c ? declare(c) : null),
    shown: how === "showdown",
    how,
    folder,
    bets: [...s.bets],
    winner,
    chipsAfter: [...s.chips]
  });
  s.bets = [0, 0];
  s.pending = [];
  const broke = [0, 1].filter((p) => s.chips[p] === 0);
  if (broke.length === 1) return finishGame(s, other3(broke[0]), "bankrupt");
  if (s.round >= ROUNDS) {
    if (s.chips[0] !== s.chips[1]) return finishGame(s, s.chips[0] > s.chips[1] ? 0 : 1, "chips");
    return startTiebreak(s);
  }
  startRound(s, winner ?? s.roundFirst);
}
function startTiebreak(s) {
  s.phase = "tiebreak";
  s.submitted = [null, null];
  s.pending = [];
  const can = [0, 1].map((p) => availableCombos(s.hands[p], s.usedCombos[p]).length > 0);
  if (!can[0] || !can[1]) {
    const winner = can[0] ? 0 : can[1] ? 1 : null;
    finishGame(s, winner, winner === null ? "draw" : "tiebreak", true);
  }
}
function finishGame(s, winner, reason, tiebreak = false) {
  s.games.push({
    winner,
    reason: winner === null ? "draw" : reason,
    rounds: s.rounds,
    tiebreak: tiebreak ? { combos: [...s.submitted] } : void 0,
    chips: [...s.chips]
  });
  if (winner !== null) s.wins[winner] += 1;
  const need = s.config.bestOf === 3 ? 2 : 1;
  if (winner !== null && s.wins[winner] >= need) {
    s.over = { winner, reason: "match", detail: { wins: [...s.wins] } };
    return;
  }
  if (s.config.bestOf === 1) {
    s.over = { winner: null, reason: "draw", detail: { wins: [...s.wins] } };
    return;
  }
  s.gameNo += 1;
  startGame(s, other3(s.gameFirst));
}
function init2(config, rng = Math.random) {
  const first = config.first ?? (rng() < 0.5 ? 0 : 1);
  const s = {
    config: { bestOf: config.bestOf, first },
    wins: [0, 0],
    gameNo: 1,
    games: [],
    over: null
  };
  startGame(s, first);
  return s;
}
function toAct(s) {
  if (s.over) return [];
  if (s.phase === "bet") return s.pending.slice(0, 1);
  return [0, 1].filter((p) => s.submitted[p] === null);
}
function raiseCap(s, seat) {
  return Math.min(BET_CAP, s.bets[seat] + s.chips[seat]);
}
function legalMoves2(s, seat) {
  if (!toAct(s).includes(seat)) return [];
  if (s.phase !== "bet") {
    return availableCombos(s.hands[seat], s.usedCombos[seat]).map((combo) => ({ type: "submit", combo }));
  }
  const me = s.bets[seat], opp = s.bets[other3(seat)];
  const out = [];
  if (opp > me) out.push({ type: "call" }, { type: "fold" });
  else out.push({ type: "check" });
  if (s.chips[other3(seat)] > 0) for (let to = Math.max(me, opp) + 1; to <= raiseCap(s, seat); to++) out.push({ type: "raise", to });
  return out;
}
function play2(s0, seat, m) {
  if (s0.over) return { ok: false, reason: "over" };
  if (!toAct(s0).includes(seat)) return { ok: false, reason: "turn" };
  const s = structuredClone(s0);
  const opp = other3(seat);
  if (s.phase === "submit" || s.phase === "tiebreak") {
    if (m.type !== "submit") return { ok: false, reason: "phase" };
    const c = m.combo;
    if (!Array.isArray(c) || c.length !== 3 || !c.every((d) => Number.isInteger(d) && d >= 0 && d <= 3)) return { ok: false, reason: "combo" };
    if (c[0] + c[1] + c[2] === 0) return { ok: false, reason: "zero" };
    if (s.usedCombos[seat].includes(key(c))) return { ok: false, reason: "used" };
    if (c.some((d, pos) => s.hands[seat][pos][d] <= 0)) return { ok: false, reason: "card" };
    c.forEach((d, pos) => s.hands[seat][pos][d] -= 1);
    s.usedCombos[seat].push(key(c));
    s.submitted[seat] = [c[0], c[1], c[2]];
    if (s.submitted[opp] === null) return { ok: true, state: s };
    if (s.phase === "tiebreak") {
      const v = s.submitted.map((x) => valueOf(x));
      const w = v[0] === v[1] ? null : v[0] > v[1] ? 0 : 1;
      finishGame(s, w, w === null ? "draw" : "tiebreak", true);
      return { ok: true, state: s };
    }
    s.phase = "bet";
    if (s.chips[0] === 0 || s.chips[1] === 0) {
      equalize(s);
      showdown(s);
    } else s.pending = [s.roundFirst, other3(s.roundFirst)];
    return { ok: true, state: s };
  }
  const me = s.bets[seat], them = s.bets[opp];
  switch (m.type) {
    case "check":
      if (them > me) return { ok: false, reason: "check" };
      s.pending = s.pending.filter((p) => p !== seat);
      if (!s.pending.length) showdown(s);
      return { ok: true, state: s };
    case "call": {
      if (them <= me) return { ok: false, reason: "call" };
      const pay = Math.min(them - me, s.chips[seat]);
      s.chips[seat] -= pay;
      s.bets[seat] += pay;
      equalize(s);
      showdown(s);
      return { ok: true, state: s };
    }
    case "fold":
      if (them <= me) return { ok: false, reason: "fold" };
      finishRound(s, "fold", opp, seat);
      return { ok: true, state: s };
    case "raise": {
      const to = m.to;
      if (!Number.isInteger(to) || to <= Math.max(me, them) || to > raiseCap(s, seat) || s.chips[opp] === 0) return { ok: false, reason: "raise" };
      s.chips[seat] -= to - me;
      s.bets[seat] = to;
      s.pending = [opp];
      return { ok: true, state: s };
    }
    default:
      return { ok: false, reason: "phase" };
  }
}
function showdown(s) {
  const v = s.submitted.map((c) => valueOf(c));
  finishRound(s, "showdown", v[0] === v[1] ? null : v[0] > v[1] ? 0 : 1);
}
function hideRound(r, seat) {
  return { ...r, combos: r.combos.map((c, p) => r.shown || p === seat ? c : null) };
}
function view(s, seat) {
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
    declared: s.submitted.map((c) => both && c ? declare(c) : null),
    myHand: seat === null ? null : structuredClone(s.hands[seat]),
    myCombo: seat === null ? null : s.submitted[seat],
    myUsedCombos: seat === null ? null : [...s.usedCombos[seat]],
    rounds: s.rounds.map((r) => hideRound(r, seat)),
    // 끝난 판의 폴드 카드도 공개하지 않습니다 (기획서의 확인 필요 항목, 기본값은 비공개)
    games: s.games.map((g) => ({
      ...g,
      rounds: g.rounds.map((r) => hideRound(r, seat)),
      tiebreak: g.tiebreak
    })),
    over: s.over
  };
}
var oneTwoThreePoker = {
  id: "one-two-three-poker",
  name: "1·2·3 포커",
  players: { min: 2, max: 2 },
  init: init2,
  toAct,
  legalMoves: legalMoves2,
  play: play2,
  result: (s) => s.over,
  view,
  // 봇은 자기에게 보이는 정보(view)만 보고 판단합니다.
  bot: (s, seat, level, rng) => toAct(s).includes(seat) ? pokerBot(view(s, seat), legalMoves2(s, seat), level, rng) : null
};

// src/games/oetonggil/cards.ts
var BASIC_CARDS = 12;
var CARDS = [
  { in: [34, 2], out: [24, 3], t: [[17, 6], [25, 5], [28, 3]], n: [[4, 6], [10, 4]], min: 9 },
  { in: [31, 2], out: [0, 3], t: [[6, 2], [21, 2], [25, 3]], n: [[3, 3], [7, 4]], min: 12 },
  { in: [35, 2], out: [6, 3], t: [[9, 5], [12, 1], [28, 4]], n: [[4, 3], [6, 2]], min: 13 },
  { in: [30, 2], out: [34, 2], t: [[13, 4], [16, 5], [32, 1]], n: [[2, 5], [8, 4]], min: 14 },
  { in: [34, 2], out: [18, 3], t: [[16, 6], [19, 1], [35, 3]], n: [[1, 3], [11, 3]], min: 14 },
  { in: [6, 3], out: [33, 2], t: [[9, 5], [20, 2], [24, 4]], n: [[1, 6], [9, 3]], min: 15 },
  { in: [32, 2], out: [12, 3], t: [[4, 6], [8, 6], [27, 4]], n: [[3, 5], [10, 5]], min: 17 },
  { in: [33, 2], out: [18, 3], t: [[10, 2], [23, 2], [26, 4]], n: [[4, 5], [6, 3]], min: 17 },
  { in: [0, 3], out: [30, 2], t: [[7, 2], [11, 2], [22, 4]], n: [[1, 4], [10, 4]], min: 17 },
  { in: [24, 3], out: [35, 2], t: [[15, 1], [19, 5], [29, 2]], n: [[5, 5], [8, 4]], min: 18 },
  { in: [34, 2], out: [12, 3], t: [[8, 1], [27, 2], [31, 5]], n: [[4, 4], [8, 6]], min: 19 },
  { in: [31, 2], out: [6, 3], t: [[10, 5], [26, 6], [30, 1]], n: [[5, 4], [6, 5]], min: 19 },
  { in: [30, 2], out: [0, 3], t: [[1, 5], [9, 3], [19, 1]], n: [[2, 3], [6, 5]], min: 11 },
  { in: [34, 2], out: [18, 3], t: [[3, 5], [13, 5], [27, 4]], n: [[4, 2], [8, 3]], min: 12 },
  { in: [32, 2], out: [6, 3], t: [[14, 2], [22, 6], [33, 5]], n: [[3, 5], [10, 3]], min: 12 },
  { in: [24, 3], out: [35, 2], t: [[8, 4], [28, 2], [30, 1]], n: [[4, 3], [6, 2]], min: 12 },
  { in: [0, 3], out: [24, 3], t: [[7, 3], [18, 4], [21, 2]], n: [[0, 3], [6, 4]], min: 12 },
  { in: [35, 2], out: [30, 2], t: [[21, 5], [25, 2], [29, 3]], n: [[5, 6], [8, 3]], min: 13 },
  { in: [0, 3], out: [30, 3], t: [[14, 5], [25, 6], [33, 3]], n: [[3, 2], [7, 5]], min: 13 },
  { in: [24, 3], out: [33, 2], t: [[9, 5], [20, 3], [34, 5]], n: [[4, 4], [6, 2]], min: 14 },
  { in: [18, 3], out: [32, 2], t: [[16, 4], [20, 3], [33, 3]], n: [[2, 4], [8, 4]], min: 14 },
  { in: [24, 3], out: [33, 2], t: [[4, 4], [22, 3], [26, 3]], n: [[3, 4], [10, 5]], min: 14 },
  { in: [30, 2], out: [6, 3], t: [[4, 6], [8, 5], [21, 6]], n: [[2, 3], [8, 5]], min: 14 },
  { in: [30, 3], out: [6, 3], t: [[8, 5], [12, 2], [25, 3]], n: [[5, 3], [9, 4]], min: 14 },
  { in: [34, 2], out: [6, 3], t: [[1, 6], [9, 2], [22, 3]], n: [[2, 4], [10, 4]], min: 14 },
  { in: [12, 3], out: [33, 2], t: [[13, 5], [16, 3], [24, 4]], n: [[5, 4], [6, 3]], min: 14 },
  { in: [0, 3], out: [33, 2], t: [[9, 2], [25, 4], [29, 3]], n: [[0, 4], [9, 5]], min: 14 },
  { in: [31, 2], out: [35, 2], t: [[0, 4], [8, 2], [26, 1]], n: [[5, 5], [6, 6]], min: 14 },
  { in: [0, 3], out: [34, 2], t: [[7, 1], [16, 2], [35, 3]], n: [[3, 3], [11, 6]], min: 15 },
  { in: [30, 3], out: [35, 2], t: [[2, 4], [10, 3], [19, 2]], n: [[4, 3], [7, 4]], min: 15 },
  { in: [32, 2], out: [0, 3], t: [[6, 2], [20, 5], [28, 6]], n: [[2, 4], [10, 4]], min: 15 },
  { in: [30, 3], out: [35, 2], t: [[10, 5], [28, 4], [31, 3]], n: [[2, 5], [7, 4]], min: 15 },
  { in: [34, 2], out: [0, 3], t: [[2, 6], [10, 1], [26, 2]], n: [[0, 5], [11, 2]], min: 15 },
  { in: [30, 2], out: [34, 2], t: [[3, 6], [16, 5], [20, 2]], n: [[3, 3], [7, 3]], min: 16 },
  { in: [31, 2], out: [12, 3], t: [[10, 4], [21, 5], [34, 1]], n: [[4, 4], [10, 5]], min: 16 },
  { in: [12, 3], out: [35, 2], t: [[15, 2], [18, 1], [28, 3]], n: [[1, 4], [9, 6]], min: 16 },
  { in: [30, 3], out: [0, 3], t: [[13, 2], [21, 4], [24, 1]], n: [[1, 5], [7, 5]], min: 17 },
  { in: [30, 2], out: [35, 2], t: [[4, 4], [15, 1], [19, 4]], n: [[5, 4], [11, 6]], min: 17 },
  { in: [33, 2], out: [0, 3], t: [[12, 4], [20, 3], [28, 1]], n: [[5, 5], [11, 2]], min: 18 },
  { in: [32, 2], out: [6, 3], t: [[11, 3], [14, 4], [22, 6]], n: [[2, 5], [9, 5]], min: 18 },
  { in: [12, 3], out: [35, 2], t: [[6, 2], [9, 3], [27, 6]], n: [[5, 3], [11, 4]], min: 18 },
  { in: [35, 2], out: [0, 3], t: [[14, 5], [28, 6], [32, 5]], n: [[1, 5], [11, 3]], min: 18 },
  { in: [30, 2], out: [6, 3], t: [[14, 5], [23, 6], [27, 5]], n: [[1, 5], [8, 5]], min: 18 },
  { in: [0, 3], out: [34, 2], t: [[9, 6], [24, 2], [27, 1]], n: [[5, 4], [7, 6]], min: 19 },
  { in: [32, 2], out: [0, 3], t: [[5, 6], [19, 2], [22, 2]], n: [[2, 6], [9, 5]], min: 19 },
  { in: [30, 2], out: [0, 3], t: [[5, 6], [7, 4], [15, 5]], n: [[3, 5], [11, 4]], min: 19 },
  { in: [32, 2], out: [18, 3], t: [[5, 6], [22, 1], [26, 3]], n: [[5, 6], [8, 4]], min: 20 },
  { in: [31, 2], out: [35, 2], t: [[0, 4], [13, 2], [26, 4]], n: [[4, 5], [6, 4]], min: 20 }
];

// src/games/oetonggil/routes.ts
var N = 6;
var CELLS = 36;
var SLOTS = 12;
var PID = [[0, 1, 2, 3], [1, 0, 4, 5], [2, 4, 0, 6], [3, 5, 6, 0]];
var cache = /* @__PURE__ */ new Map();
function routesOf(card) {
  const hit = cache.get(card);
  if (hit) return hit;
  const K = CARDS[card];
  const fix = new Uint8Array(CELLS);
  const lim = new Uint8Array(SLOTS);
  K.t.forEach(([i, q]) => fix[i] = q);
  K.n.forEach(([s, v]) => lim[s] = v);
  const need = K.t.length;
  const [goal, od] = K.out;
  const seen = new Uint8Array(CELLS);
  const mark = new Int32Array(CELLS);
  const stack = new Int32Array(CELLS);
  const cnt = new Uint8Array(SLOTS);
  const piece = new Uint8Array(CELLS);
  const path = [];
  const out = [];
  let stamp = 0;
  const reach = (x) => {
    stamp++;
    let sp = 0;
    stack[sp++] = x;
    mark[x] = stamp;
    while (sp) {
      const y = stack[--sp], r = y / N | 0, c = y % N;
      const nb = [c < 5 ? y + 1 : -1, r < 5 ? y + N : -1, c ? y - 1 : -1, r ? y - N : -1];
      for (const z of nb) if (z >= 0 && !seen[z] && mark[z] !== stamp) {
        mark[z] = stamp;
        stack[sp++] = z;
      }
    }
    if (mark[goal] !== stamp) return false;
    for (const [i] of K.t) if (!seen[i] && mark[i] !== stamp) return false;
    return true;
  };
  const go = (x, from, got) => {
    const r = x / N | 0, c = x % N;
    if (lim[r] && cnt[r] === lim[r] || lim[N + c] && cnt[N + c] === lim[N + c]) return;
    const f = fix[x];
    seen[x] = 1;
    cnt[r]++;
    cnt[N + c]++;
    path.push(x);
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
        if (d === from || f && f !== PID[from][d]) continue;
        if (d === 0 ? r === 0 : d === 1 ? c === 5 : d === 2 ? r === 5 : c === 0) continue;
        const y = d === 0 ? x - N : d === 1 ? x + 1 : d === 2 ? x + N : x - 1;
        if (seen[y] || !reach(y)) continue;
        piece[x] = PID[from][d];
        go(y, (d + 2) % 4, got);
        piece[x] = 0;
      }
    }
    seen[x] = 0;
    cnt[r]--;
    cnt[N + c]--;
    path.pop();
  };
  go(K.in[0], K.in[1], 0);
  cache.set(card, out);
  return out;
}
function fits(r, tiles, nums) {
  for (let i = 0; i < CELLS; i++) if (tiles[i] && r.p[i] !== tiles[i]) return false;
  for (let s = 0; s < SLOTS; s++) if (nums[s] && r.cnt[s] !== nums[s]) return false;
  return true;
}
function possibleRoutes(card, tiles, nums, list = routesOf(card)) {
  return list.filter((r) => fits(r, tiles, nums));
}
function completedRoute(card, tiles, nums) {
  for (const r of routesOf(card)) if (fits(r, tiles, nums) && r.cells.every((i) => tiles[i])) return r;
  return null;
}
var adjacent = (a, b) => {
  const d = Math.abs(a - b);
  return d === N || d === 1 && (a / N | 0) === (b / N | 0);
};
function straight(cells) {
  const s = [...cells].sort((a, b) => a - b);
  const d = s.length > 1 ? s[1] - s[0] : 0;
  return s.every((x, i) => !i || x - s[i - 1] === d && adjacent(x, s[i - 1]));
}

// src/games/oetonggil/bot.ts
var LV = {
  easy: { slip: 0.12, spot: 0.6, see: 0.75, K: 1 },
  normal: { slip: 0.03, spot: 0.9, see: 0.97, K: 16 },
  hard: { slip: 0, spot: 1, see: 1, K: 24, lim: 60, budget: 1500 }
};
var remaining = (r, tiles) => r.cells.filter((i) => !tiles[i]);
function finish(S) {
  for (const r of S.list) {
    const c = remaining(r, S.tiles);
    if (c.length && c.length <= 3 && straight(c)) return c.map((i) => [i, r.p[i]]);
  }
  return null;
}
function apply(S, m) {
  const tiles = S.tiles.slice();
  m.cells.forEach(([i, p]) => tiles[i] = p);
  const nums = S.nums.slice();
  const tokens = S.tokens.slice();
  if (m.num) {
    nums[m.num.s] = m.num.v;
    tokens[S.turn]--;
  }
  return { card: S.card, tiles, nums, tokens, turn: 1 - S.turn, list: possibleRoutes(S.card, tiles, nums, S.list) };
}
function subsets(cells) {
  const out = [];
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
function safeMoves(S) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const r of S.list) {
    for (const c of subsets(remaining(r, S.tiles))) {
      const cells = c.map((i) => [i, r.p[i]]);
      const k = cells.join(";");
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ t: "tile", cells });
      if (S.tokens[S.turn] < 1) continue;
      const t = S.tiles.slice();
      cells.forEach(([i, p]) => t[i] = p);
      const L = possibleRoutes(S.card, t, S.nums, S.list);
      if (L.length < 2) continue;
      for (let s = 0; s < SLOTS; s++) {
        if (S.nums[s]) continue;
        const vs = new Set(L.map((x) => x.cnt[s]));
        if (vs.size > 1) {
          for (const v of vs) if (v >= 1 && v <= 6) out.push({ t: "tile", cells, num: { s, v } });
        }
      }
    }
  }
  return out;
}
function solver(budget0) {
  let budget = budget0;
  const memo = /* @__PURE__ */ new Map();
  const solve = (S) => {
    const key2 = `${S.tiles.join("")}|${S.nums.join("")}|${S.tokens[S.turn]}${S.tokens[1 - S.turn]}`;
    const m = memo.get(key2);
    if (m !== void 0) return m;
    if (finish(S)) {
      memo.set(key2, true);
      return true;
    }
    if (--budget < 0) return null;
    const mv = safeMoves(S).map((x) => [x, apply(S, x)]);
    budget -= mv.length >> 3;
    mv.sort((a, b) => a[1].list.length - b[1].list.length);
    let unk = false;
    for (const [, T] of mv) {
      const r = solve(T);
      if (r === false) {
        memo.set(key2, true);
        return true;
      }
      if (r === null) {
        unk = true;
        if (budget < 0) return null;
      }
    }
    if (unk) return null;
    memo.set(key2, false);
    return false;
  };
  return { solve, left: () => budget };
}
function wild(S, rng) {
  const e = [];
  for (let i = 0; i < CELLS; i++) if (!S.tiles[i]) e.push(i);
  if (!e.length) return { t: "call" };
  const c = [e[Math.floor(rng() * e.length)]];
  const want = 1 + Math.floor(rng() * 3);
  for (const x of e) if (c.length < want && !c.includes(x) && c.some((y) => adjacent(x, y)) && straight([...c, x]) && rng() < 0.5) c.push(x);
  return { t: "tile", cells: c.map((i) => [i, 1 + Math.floor(rng() * 6)]) };
}
function sample(S, rng) {
  const r = S.list[Math.floor(rng() * S.list.length)];
  const rem = remaining(r, S.tiles);
  const want = 1 + Math.floor(rng() * 3);
  const c = [rem[Math.floor(rng() * rem.length)]];
  while (c.length < want) {
    const q = rem.filter((x) => !c.includes(x) && c.some((y) => adjacent(x, y)) && straight([...c, x]));
    if (!q.length) break;
    c.push(q[Math.floor(rng() * q.length)]);
  }
  const mv = { t: "tile", cells: c.map((i) => [i, r.p[i]]) };
  if (rng() < 0.28 && S.tokens[S.turn] > 0) {
    const s = Math.floor(rng() * SLOTS);
    const v = r.cnt[s];
    if (!S.nums[s] && v >= 1 && v <= 6) mv.num = { s, v };
  }
  return mv;
}
function oetonggilBot(s, level, rng) {
  const L = LV[level];
  if (s.phase === "draft") {
    const pool = s.cut === null ? s.offer : s.offer.filter((c) => c !== s.cut);
    const card = pool[Math.floor(rng() * pool.length)];
    return s.cut === null ? { t: "cut", card } : { t: "pick", card };
  }
  const S = { card: s.card, tiles: s.tiles.slice(), nums: s.nums.slice(), tokens: s.tokens.slice(), turn: s.turn, list: possibleRoutes(s.card, s.tiles, s.nums) };
  if (s.phase === "proof") {
    const r = S.list[0];
    return r ? { t: "prove", cells: remaining(r, S.tiles).map((i) => [i, r.p[i]]) } : { t: "concede" };
  }
  if (!S.list.length) return rng() < L.spot || S.tiles.every((x) => x) ? { t: "call" } : wild(S, rng);
  const f = finish(S);
  if (f && rng() < L.see) return { t: "tile", cells: f };
  if (rng() < L.slip) return wild(S, rng);
  if (L.lim && S.list.length <= L.lim) {
    const { solve, left } = solver(L.budget);
    const mv = safeMoves(S).map((x) => [x, apply(S, x)]).sort((a, b) => a[1].list.length - b[1].list.length);
    const open = [];
    for (const [x, T] of mv) {
      const r = solve(T);
      if (r === false) return x;
      if (r === null) open.push(x);
      if (left() < 0) break;
    }
    if (open.length) return open[Math.floor(rng() * open.length)];
  }
  let first = null;
  for (let k = 0; k < L.K; k++) {
    const x = sample(S, rng);
    first ??= x;
    if (L.K === 1 || !finish(apply(S, x))) return x;
  }
  return first;
}

// src/games/oetonggil/engine.ts
var TOKENS = 3;
var PROOF_MS = 18e4;
var other4 = (s) => s === 0 ? 1 : 0;
var isInt = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
function setUp(s, card) {
  const K = CARDS[card];
  s.card = card;
  s.tiles = Array(CELLS).fill(0);
  s.nums = Array(SLOTS).fill(0);
  K.t.forEach(([i, p]) => s.tiles[i] = p);
  K.n.forEach(([q, v]) => s.nums[q] = v);
  s.phase = "play";
  s.turn = s.first;
}
function init3(config, rng) {
  const deck = config.deck === "draft" ? "draft" : "basic";
  const s = {
    first: config.first,
    deck,
    phase: "draft",
    turn: config.first,
    offer: [],
    cut: null,
    card: -1,
    tiles: Array(CELLS).fill(0),
    nums: Array(SLOTS).fill(0),
    tokens: [TOKENS, TOKENS],
    caller: null,
    log: [],
    over: null
  };
  if (deck === "basic") setUp(s, Math.floor(rng() * BASIC_CARDS));
  else {
    while (s.offer.length < 3) {
      const c = Math.floor(rng() * CARDS.length);
      if (!s.offer.includes(c)) s.offer.push(c);
    }
  }
  return s;
}
var emptyCells = (s) => s.tiles.flatMap((p, i) => p ? [] : [i]);
function placementsOk(s, cells) {
  if (!Array.isArray(cells)) return "move";
  const seen = /* @__PURE__ */ new Set();
  for (const c of cells) {
    if (!Array.isArray(c) || !isInt(c[0], 0, CELLS - 1)) return "cell";
    if (!isInt(c[1], 1, 6)) return "piece";
    if (s.tiles[c[0]] || seen.has(c[0])) return "filled";
    seen.add(c[0]);
  }
  return null;
}
function check2(s, seat, m) {
  if (s.over) return "over";
  if (seat !== s.turn) return "turn";
  if (!m || typeof m !== "object") return "move";
  switch (m.t) {
    case "cut":
      if (s.phase !== "draft" || s.cut !== null) return "phase";
      return s.offer.includes(m.card) ? null : "card";
    case "pick":
      if (s.phase !== "draft" || s.cut === null) return "phase";
      return s.offer.includes(m.card) && m.card !== s.cut ? null : "card";
    case "tile": {
      if (s.phase !== "play") return "phase";
      if (!emptyCells(s).length) return "full";
      if (!Array.isArray(m.cells) || m.cells.length < 1 || m.cells.length > 3) return "count";
      const bad = placementsOk(s, m.cells);
      if (bad) return bad;
      if (!straight(m.cells.map((c) => c[0]))) return "line";
      if (m.num !== void 0) {
        if (!m.num || !isInt(m.num.s, 0, SLOTS - 1)) return "slot";
        if (!isInt(m.num.v, 1, 6)) return "value";
        if (s.nums[m.num.s]) return "numTaken";
        if (s.tokens[seat] < 1) return "tokens";
      }
      return null;
    }
    case "call":
      return s.phase === "play" ? null : "phase";
    case "prove":
      if (s.phase !== "proof") return "phase";
      return placementsOk(s, m.cells);
    case "concede":
      return s.phase === "proof" ? null : "phase";
    default:
      return "move";
  }
}
function play3(s0, seat, m) {
  const bad = check2(s0, seat, m);
  if (bad) return { ok: false, reason: bad };
  const s = structuredClone(s0);
  s.log.push({ seat, move: structuredClone(m) });
  switch (m.t) {
    case "cut":
      s.cut = m.card;
      s.turn = other4(seat);
      break;
    case "pick":
      setUp(s, m.card);
      break;
    case "tile": {
      m.cells.forEach(([i, p]) => s.tiles[i] = p);
      const done = completedRoute(s.card, s.tiles, s.nums);
      if (done) {
        s.phase = "over";
        s.over = { winner: seat, reason: "build", detail: { cells: done.cells } };
        break;
      }
      if (m.num) {
        s.nums[m.num.s] = m.num.v;
        s.tokens[seat]--;
      }
      s.turn = other4(seat);
      break;
    }
    case "call":
      s.phase = "proof";
      s.caller = seat;
      s.turn = other4(seat);
      break;
    case "prove": {
      const t = s.tiles.slice();
      m.cells.forEach(([i, p]) => t[i] = p);
      const done = completedRoute(s.card, t, s.nums);
      if (!done) return { ok: false, reason: "proof" };
      s.tiles = t;
      s.phase = "over";
      s.over = { winner: seat, reason: "proved", detail: { cells: done.cells } };
      break;
    }
    case "concede":
      s.phase = "over";
      s.over = blockedResult(s);
      break;
  }
  return { ok: true, state: s };
}
function blockedResult(s, reason = "blocked") {
  const r = possibleRoutes(s.card, s.tiles, s.nums)[0];
  return { winner: s.caller ?? other4(s.turn), reason, detail: { possible: r ? Array.from(r.p) : null } };
}
function legalMoves3(s, seat = s.turn) {
  if (s.over || seat !== s.turn) return [];
  if (s.phase === "draft") return s.cut === null ? s.offer.map((card) => ({ t: "cut", card })) : s.offer.filter((c) => c !== s.cut).map((card) => ({ t: "pick", card }));
  if (s.phase === "proof") return [{ t: "concede" }];
  const out = [{ t: "call" }];
  for (const i of emptyCells(s)) for (let p = 1; p <= 6; p++) out.push({ t: "tile", cells: [[i, p]] });
  return out;
}
var oetonggil = {
  id: "oetonggil",
  name: "외통길",
  players: { min: 2, max: 2 },
  init: init3,
  toAct: (s) => s.over ? [] : [s.turn],
  legalMoves: legalMoves3,
  play: play3,
  result: (s) => s.over,
  // 모든 정보가 공개된 게임이라 그대로 보여 줍니다.
  view: (s) => s,
  bot: (s, seat, level, rng) => seat === s.turn && !s.over ? oetonggilBot(s, level, rng) : null
};

// src/games/number-trick/bot.ts
var SAMPLES = { easy: 0, normal: 6, hard: 40 };
function shuffle(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function playout(P, hands, lead, table, pts, mult, rng) {
  for (; ; ) {
    while (table.length < P) {
      const h = hands[(lead + table.length) % P];
      const o = followable(h, table[0]);
      const c = o[Math.floor(rng() * o.length)];
      h.splice(h.indexOf(c), 1);
      table.push(c);
    }
    const j = judge(table);
    j.points.forEach((x, i) => pts[(lead + i) % P] += x * mult);
    lead = (lead + j.winner) % P;
    table = [];
    if (!hands[lead].length) return;
  }
}
function rateCards(v, n, rng) {
  const me = v.seat;
  const P = v.players;
  const mine = v.myHand;
  const opts = followable(mine, v.table[0]);
  const unknown = deckFor(P).filter((c) => !v.seen.includes(c) && !mine.includes(c));
  const mult = v.round === ROUNDS2 ? 2 : 1;
  const val = opts.map(() => 0);
  for (let s = 0; s < n; s++) {
    shuffle(unknown, rng);
    let x = 0;
    const others = v.handCounts.map((k, p) => p === me ? [] : unknown.slice(x, x += k));
    opts.forEach((c, i) => {
      const hands = others.map((h, p) => p === me ? mine.filter((y) => y !== c) : h.slice());
      const pts = Array(P).fill(0);
      playout(P, hands, v.lead, [...v.table, c], pts, mult, rng);
      const rest = pts.reduce((a, y) => a + y, 0) - pts[me];
      val[i] += pts[me] - rest / (P - 1);
    });
  }
  return opts.map((card, i) => ({ card, value: n ? val[i] / n : 0 })).sort((a, b) => b.value - a.value);
}
function numberTrickBot(v, level, rng) {
  if (!v.myHand || v.seat === null) return null;
  const opts = followable(v.myHand, v.table[0]);
  if (!opts.length) return null;
  if (opts.length === 1 || level === "easy") return { card: opts[Math.floor(rng() * opts.length)] };
  return { card: rateCards(v, SAMPLES[level], rng)[0].card };
}

// src/games/number-trick/engine.ts
var ROUNDS2 = 3;
var HAND_SIZE = 8;
var TIE_POINTS = 4;
var digits = (c) => [Math.floor(c / 10), c % 10];
var topDigit = (players) => players === 4 ? 5 : 4;
function deckFor(players) {
  const m = topDigit(players);
  const d = [];
  for (let a = 0; a <= m; a++) for (let b = 0; b <= m; b++) d.push(a * 10 + b);
  return d;
}
function shuffle2(a, rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function followable(hand, lead) {
  if (lead === void 0) return [...hand];
  const ld = digits(lead);
  const same = hand.filter((c) => digits(c).some((d) => ld.includes(d)));
  return same.length ? same : [...hand];
}
function judge(cards, tiePoints = TIE_POINTS) {
  const k = [0, 0, 0, 0, 0, 0];
  for (const c of cards) for (const d of digits(c)) k[d]++;
  const count = Math.max(...k);
  const top = k.map((x, i) => x === count ? i : -1).filter((i) => i >= 0);
  const pts = cards.map(() => 0);
  let w = -1;
  if (top.length > 1) {
    cards.forEach((c, i) => {
      if (w < 0 || c < cards[w]) w = i;
    });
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
function nextRoundLead(scores, prevLead) {
  const P = scores.length;
  const m = Math.min(...scores);
  for (let i = 1; i <= P; i++) {
    const p = (prevLead + i) % P;
    if (scores[p] === m) return { lowest: p, lead: (p + 1) % P };
  }
  throw new Error("unreachable");
}
function deal(s) {
  const d = s.decks[s.round - 1];
  s.hands = Array.from({ length: s.players }, (_, p) => d.slice(p * HAND_SIZE, (p + 1) * HAND_SIZE).sort((a, b) => a - b));
  s.rest = d.slice(s.players * HAND_SIZE);
  s.table = [];
  s.roundScores.push(Array(s.players).fill(0));
}
function init4(config, rng = Math.random) {
  const P = config.players === 3 ? 3 : 4;
  const first = config.first !== void 0 && config.first >= 0 && config.first < P ? config.first : Math.floor(rng() * P);
  const s = {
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
    decks: Array.from({ length: ROUNDS2 }, () => shuffle2(deckFor(P), rng)),
    over: null
  };
  deal(s);
  return s;
}
function toAct2(s) {
  if (s.over) return [];
  return [(s.lead + s.table.length) % s.players];
}
function legalMoves4(s, seat) {
  if (!toAct2(s).includes(seat)) return [];
  return followable(s.hands[seat], s.table[0]).map((card) => ({ card }));
}
function placesOf(scores, last) {
  const better = (a, b) => scores[a] > scores[b] || scores[a] === scores[b] && last[a] > last[b];
  return scores.map((_, p) => 1 + scores.filter((_2, q) => better(q, p)).length);
}
function finalResult(s) {
  const places = placesOf(s.scores, s.roundScores[ROUNDS2 - 1]);
  const top = places.map((x, p) => x === 1 ? p : -1).filter((p) => p >= 0);
  return {
    winner: top.length === 1 ? top[0] : null,
    reason: top.length === 1 ? "points" : "shared",
    places,
    detail: { winners: top, scores: [...s.scores] }
  };
}
function forfeitResult(s, loser, reason) {
  const others = s.scores.map((x, p) => p === loser ? -Infinity : x);
  const cur = s.roundScores[s.round - 1] ?? s.scores.map(() => 0);
  const places = placesOf(others, cur.map((x, p) => p === loser ? -Infinity : x));
  const top = places.map((x, p) => x === 1 ? p : -1).filter((p) => p >= 0);
  return { winner: top.length === 1 ? top[0] : null, reason, places, detail: { loser, winners: top, scores: [...s.scores] } };
}
function play4(s0, seat, m) {
  if (s0.over) return { ok: false, reason: "over" };
  if (!toAct2(s0).includes(seat)) return { ok: false, reason: "turn" };
  const card = m?.card;
  if (typeof card !== "number" || !s0.hands[seat].includes(card)) return { ok: false, reason: "card" };
  if (!followable(s0.hands[seat], s0.table[0]).includes(card)) return { ok: false, reason: "follow" };
  const s = structuredClone(s0);
  s.hands[seat] = s.hands[seat].filter((c) => c !== card);
  s.table.push(card);
  if (s.table.length < s.players) return { ok: true, state: s };
  const P = s.players;
  const j = judge(s.table);
  const mult = s.round === ROUNDS2 ? 2 : 1;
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
    if (s.round === ROUNDS2) s.over = finalResult(s);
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
function view2(s, seat) {
  const seen = [...s.log.filter((r) => r.round === s.round).flatMap((r) => r.cards), ...s.table];
  return {
    seat,
    players: s.players,
    round: s.round,
    roundLead: s.roundLead,
    lead: s.lead,
    toAct: toAct2(s),
    myHand: seat === null ? null : [...s.hands[seat]],
    handCounts: s.hands.map((h) => h.length),
    table: [...s.table],
    scores: [...s.scores],
    roundScores: s.roundScores.map((r) => [...r]),
    log: structuredClone(s.log),
    over: s.over,
    seen
  };
}
var numberTrick = {
  id: "number-trick",
  name: "넘버 트릭",
  players: { min: 3, max: 4 },
  init: init4,
  toAct: toAct2,
  legalMoves: legalMoves4,
  play: play4,
  result: (s) => s.over,
  view: view2,
  bot: (s, seat, level, rng) => toAct2(s).includes(seat) ? numberTrickBot(view2(s, seat), level, rng) : null
};

// src/games/index.ts
var seatCount = (spec2, config) => spec2.seats?.(config) ?? 2;
var GAME_SPECS = {
  "sudoku-duel": { def: sudokuDuel, makeConfig: (first) => ({ first }) },
  "one-two-three-poker": {
    def: oneTwoThreePoker,
    makeConfig: (first, o) => ({ first, bestOf: Number(o.bestOf) === 1 ? 1 : 3 })
  },
  "number-trick": {
    def: numberTrick,
    makeConfig: (first, o) => {
      const players = Number(o.players) === 3 ? 3 : 4;
      return { players, first: first < players ? first : 0 };
    },
    seats: (c) => c.players === 3 ? 3 : 4,
    forfeit: (s, loser, reason) => forfeitResult(s, loser, reason)
  },
  oetonggil: {
    def: oetonggil,
    makeConfig: (first, o) => ({ first, deck: o.deck === "draft" ? "draft" : "basic" }),
    forcedLimitMs: (s) => s.phase === "proof" ? PROOF_MS : null
  }
};

// src/server/service.ts
var TIME_PRESETS = {
  none: { kind: "none" },
  m30: { kind: "move", sec: 30 },
  m60: { kind: "move", sec: 60 },
  m120: { kind: "move", sec: 120 },
  m180: { kind: "move", sec: 180 },
  t3: { kind: "total", sec: 180 },
  t5: { kind: "total", sec: 300 },
  t7: { kind: "total", sec: 420 },
  t10: { kind: "total", sec: 600 },
  a12: { kind: "async", hours: 12 },
  a24: { kind: "async", hours: 24 },
  a72: { kind: "async", hours: 72 }
};
var LIVE_TIME_OPTIONS = {
  "sudoku-duel": ["none", "m30", "m60", "t3", "t5", "t10"],
  "one-two-three-poker": ["none", "m60", "m120", "t3", "t5", "t10"],
  "number-trick": ["none", "m30", "m60", "t3", "t5", "t10"],
  oetonggil: ["none", "m60", "m180", "t3", "t5", "t10"]
};
var ASYNC_TIME_OPTIONS = ["a12", "a24", "a72"];
var RANKED_TIME = "t7";
var RANKED_TIME_BY_GAME = {};
var rankedTime = (game) => RANKED_TIME_BY_GAME[game] ?? RANKED_TIME;
var RANKED_OPTIONS = {
  "number-trick": (o) => ({ players: o.players === "3" ? "3" : "4" })
};
var RATING_FIRST_GAMES = ["one-two-three-poker"];
var PLACEMENT_GAMES = 3;
var PLACEMENT_BOTS = ["easy", "normal", "hard"];
var BOT_RATING = { easy: 1300, normal: 1500, hard: 1700 };
var BOT_LABEL = { easy: "쉬움", normal: "보통", hard: "어려움" };
var botTier = (rating) => rating < 1400 ? "easy" : rating < 1600 ? "normal" : "hard";
var DISCONNECT_MS = 45e3;
var ASYNC_GAMES = ["sudoku-duel"];
function limitMs(tc, clock, seat) {
  if (tc.kind === "move") return tc.sec * 1e3;
  if (tc.kind === "async") return tc.hours * 36e5;
  if (tc.kind === "total") return clock.bank[seat];
  return Infinity;
}
function advanceClock(tc, clock, toAct3, mover, now, seats = 2) {
  if (tc.kind === "none") return { clock: null, ...noDeadlines(seats) };
  const all = Array.from({ length: seats }, (_, p) => p);
  const c = clock ? structuredClone(clock) : { since: all.map(() => null), bank: all.map(() => tc.kind === "total" ? tc.sec * 1e3 : 0) };
  if (mover !== null && tc.kind === "total" && c.since[mover] !== null) c.bank[mover] = Math.max(0, c.bank[mover] - (now - c.since[mover]));
  for (const p of all) {
    if (!toAct3.includes(p)) c.since[p] = null;
    else if (c.since[p] === null || p === mover) c.since[p] = now;
  }
  const dl = (p) => c.since[p] === null ? null : new Date(c.since[p] + limitMs(tc, c, p)).toISOString();
  return { clock: c, ...Object.fromEntries(all.map((p) => [DEADLINE_COLS[p], dl(p)])) };
}
var SEAT_COLS = ["seat0", "seat1", "seat2", "seat3"];
var DEADLINE_COLS = ["deadline0", "deadline1", "deadline2", "deadline3"];
function withForcedLimit(g, state, patch, now) {
  const ms = g.forcedLimitMs?.(state);
  if (ms == null) return patch;
  const out = { ...patch };
  for (const p of g.def.toAct(state)) out[DEADLINE_COLS[p]] = new Date(now + ms).toISOString();
  return out;
}
function noDeadlines(seats = 2) {
  return Object.fromEntries(DEADLINE_COLS.slice(0, Math.max(2, seats)).map((k) => [k, null]));
}
function seatIds(m) {
  return SEAT_COLS.slice(0, m.seats ?? 2).map((k) => m[k] ?? null);
}
function deadlinesOf(m) {
  return DEADLINE_COLS.slice(0, m.seats ?? 2).map((k) => m[k] ?? null);
}
function timeoutLoser(m, now) {
  const d = deadlinesOf(m).map((x) => x ? Date.parse(x) : Infinity);
  const min = Math.min(...d);
  return min < now ? d.indexOf(min) : null;
}
function timeoutResult(m, now) {
  const d = [m.deadline0, m.deadline1].map((x) => x ? Date.parse(x) : Infinity);
  if (Math.min(d[0], d[1]) >= now) return null;
  const winner = d[0] < d[1] ? 1 : d[1] < d[0] ? 0 : null;
  return { winner, reason: "timeout" };
}
async function ensureAllowed(db, user) {
  if (db.restricted && await db.restricted(user)) throw new ServiceError("restricted", "운영 정책에 따라 이용이 제한된 계정입니다. 문의는 이용약관의 연락처로 해 주세요.", 403);
}
var ServiceError = class extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
};
var CODE_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newInviteCode(rand = Math.random) {
  let s = "";
  for (let i = 0; i < 6; i++) s += CODE_ABC[Math.floor(rand() * CODE_ABC.length)];
  return s;
}
function spec(game) {
  const g = GAME_SPECS[game];
  if (!g) throw new ServiceError("game", "없는 게임입니다.");
  return g;
}
async function seatNames(db, m) {
  const all = seatIds(m);
  const nick = await db.nicknames(all.filter((x) => !!x));
  return all.map((u, p) => {
    const b = m.bots?.[p];
    if (b) return `AI · ${BOT_LABEL[b]}`;
    return u ? nick[u] ?? "이름 없음" : null;
  });
}
var humanSeats = (m) => seatIds(m).flatMap((u, p) => u && !m.bots?.[p] ? [p] : []);
async function runBots(db, m, g, state, n) {
  if (!m.bots?.some(Boolean) || !g.def.bot) return { state, n };
  for (let guard = 0; guard < 500 && !g.def.result(state); guard++) {
    const seat = g.def.toAct(state).find((p) => m.bots?.[p]);
    if (seat === void 0) break;
    const mv = g.def.bot(state, seat, m.bots[seat], mulberry32((m.seed ^ Math.imul(n + 1, 2654435761)) >>> 0));
    if (mv == null) break;
    const r = g.def.play(state, seat, mv);
    if (!r.ok) break;
    if (!await db.insertMove(m.id, n, seat, mv)) break;
    state = r.state;
    n++;
  }
  return { state, n };
}
function seatOf(m, user) {
  const i = seatIds(m).indexOf(user);
  return i < 0 ? null : i;
}
function forfeit(g, state, loser, seats, reason) {
  if (seats === 2) return { winner: loser === 0 ? 1 : 0, reason };
  if (g.forfeit) return g.forfeit(state, loser, reason);
  return { winner: null, reason, places: Array.from({ length: seats }, (_, p) => p === loser ? seats : 1) };
}
function clockPatch(g, m, state, clock, mover, now) {
  const n = m.seats ?? 2;
  const patch = withForcedLimit(g, state, advanceClock(m.time_control, clock, g.def.toAct(state), mover, now, n), now);
  if (n > 2) patch.timeout_results = m.time_control.kind === "none" ? null : Array.from({ length: n }, (_, p) => forfeit(g, state, p, n, "timeout"));
  return patch;
}
async function createMatch(db, user, input, rand = Math.random) {
  await ensureAllowed(db, user);
  const g = spec(input.game);
  const seats = seatCount(g, g.makeConfig(0, input.options ?? {}));
  const first = input.first === "me" ? 0 : input.first === "opp" ? 1 : Math.floor(rand() * seats);
  const config = g.makeConfig(first, input.options ?? {});
  const time = TIME_PRESETS[input.time ?? "none"];
  if (time?.kind === "async" && !ASYNC_GAMES.includes(input.game)) throw new ServiceError("time", "이 게임은 비동기 대국을 열지 않습니다.");
  const allowed = [...LIVE_TIME_OPTIONS[input.game] ?? ["none"], ...ASYNC_GAMES.includes(input.game) ? ASYNC_TIME_OPTIONS : []];
  if (!time || !allowed.includes(input.time ?? "none")) throw new ServiceError("time", "이 게임에서 고를 수 없는 시간 규칙입니다.");
  const row = await db.insertMatch({
    game: input.game,
    config,
    seed: Math.floor(rand() * 2 ** 31),
    seat0: user,
    seat1: null,
    ...seats > 2 ? { seat2: null, seat3: null, seats } : {},
    invite_code: newInviteCode(rand),
    status: "waiting",
    is_public: input.public === true,
    time_control: time,
    created_by: user
  });
  return getMatchView(db, user, row.id);
}
async function joinMatch(db, user, code) {
  const m = await db.getMatchByCode(code.replace(/\s/g, "").toUpperCase());
  if (!m || m.status !== "waiting") throw new ServiceError("code", "방 코드를 찾을 수 없습니다.", 404);
  if (seatOf(m, user) !== null) return getMatchView(db, user, m.id);
  await ensureAllowed(db, user);
  const ids = seatIds(m);
  const others = ids.filter((x) => !!x);
  if (db.blockedAmong && await db.blockedAmong(user, others)) throw new ServiceError("blocked", "이 방에는 들어갈 수 없습니다.", 403);
  const full = () => new ServiceError("full", ids.length > 2 ? "이미 모든 자리가 찬 방입니다." : "이미 두 사람이 모두 들어온 방입니다.", 409);
  let seat = -1;
  for (let i = 1; i < ids.length; i++) {
    if (ids[i] !== null) continue;
    if (await db.takeSeat(m.id, i, user)) {
      seat = i;
      break;
    }
  }
  if (seat < 0) throw full();
  if (m.time_control.kind === "async") {
    const now = await db.getMatch(m.id);
    if (now && seatIds(now).every((x) => x !== null)) return begin(db, user, now);
  }
  await db.updateMatch(m.id, {});
  return getMatchView(db, user, m.id);
}
async function startMatch(db, user, id) {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError("match", "방을 찾을 수 없습니다.", 404);
  if (m.created_by !== user) throw new ServiceError("host", "방장만 시작할 수 있습니다.", 403);
  if (m.status !== "waiting") throw new ServiceError("status", "이미 시작했거나 닫힌 방입니다.");
  if (seatIds(m).some((x) => x === null)) throw new ServiceError("alone", (m.seats ?? 2) > 2 ? "모든 자리가 차야 시작할 수 있습니다." : "상대가 들어와야 시작할 수 있습니다.");
  return begin(db, user, m);
}
async function begin(db, user, m) {
  const g = spec(m.game);
  const state = replay(g.def, m.config, m.seed, []);
  await db.updateMatch(m.id, { status: "playing", invite_code: null, ...clockPatch(g, m, state, null, null, Date.now()) });
  return getMatchView(db, user, m.id);
}
async function leaveMatch(db, user, id) {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError("match", "방을 찾을 수 없습니다.", 404);
  const seat = seatOf(m, user);
  if (seat === null) throw new ServiceError("seat", "이 방의 참가자가 아닙니다.", 403);
  if (m.status !== "waiting") throw new ServiceError("status", "대국 중에는 기권으로 나갈 수 있습니다.");
  if (m.created_by === user) {
    await db.updateMatch(id, { status: "cancelled", invite_code: null });
  } else {
    await db.updateMatch(id, { [SEAT_COLS[seat]]: null });
  }
  return null;
}
async function load(db, user, id, now = Date.now()) {
  let m = await db.getMatch(id);
  if (!m) throw new ServiceError("match", "대국을 찾을 수 없습니다.", 404);
  const seat = seatOf(m, user);
  if (seat === null) throw new ServiceError("seat", "이 대국의 참가자가 아닙니다.", 403);
  const g = spec(m.game);
  const moves = await db.listMoves(id);
  const state = replay(g.def, m.config, m.seed, moves);
  let seen = [];
  if (m.status === "playing") {
    if (!m.clock && m.time_control.kind !== "none") {
      const patch = clockPatch(g, m, state, null, null, now);
      await db.updateMatch(id, patch);
      m = { ...m, ...patch };
      if (m.ranked) await db.touch(id, humanSeats(m));
    }
    const n = m.seats ?? 2;
    const loser = n > 2 ? timeoutLoser(m, now) : null;
    let end = n > 2 ? loser === null ? null : forfeit(g, state, loser, n, "timeout") : timeoutResult(m, now);
    if (!end && m.ranked) {
      seen = await db.seen(id);
      const gone = disconnected(m, seen, now);
      if (gone !== null) end = forfeit(g, state, gone, n, "disconnect");
    }
    if (end) {
      const patch = { status: "over", result: end, ...noDeadlines(n) };
      await db.updateMatch(id, patch);
      m = (m.ranked ? await db.getMatch(id) : null) ?? { ...m, ...patch };
    } else if (m.ranked) {
      await db.touch(id, [seat]);
      seen = seen.map((t, p) => p === seat ? now : t);
    }
  }
  return { m, seat, g, moves, state, seen };
}
function disconnected(m, seen, now) {
  let lo = null;
  for (const p of humanSeats(m)) {
    const t = seen[p];
    if (t == null || now - t <= DISCONNECT_MS) continue;
    if (lo === null || t < seen[lo]) lo = p;
  }
  return lo;
}
async function toView(db, m, seat, def, state, moveCount, seen = []) {
  const all = seatIds(m);
  const names = await seatNames(db, m);
  const playing = m.status === "playing";
  const now = Date.now();
  const toAct3 = playing ? def.toAct(state) : [];
  return {
    id: m.id,
    game: m.game,
    status: m.status,
    seat,
    names,
    view: def.view(state, seat),
    legal: toAct3.includes(seat) ? def.legalMoves(state, seat) : [],
    toAct: toAct3,
    result: m.result ?? def.result(state),
    moveCount,
    inviteCode: m.status === "waiting" ? m.invite_code : null,
    host: m.created_by === all[seat],
    isPublic: m.is_public,
    ranked: m.ranked,
    ratingChange: m.rating_change ?? null,
    timeControl: m.time_control ?? { kind: "none" },
    clock: m.status === "playing" && (m.clock || deadlinesOf(m).some(Boolean)) ? {
      deadline: deadlinesOf(m).map((d) => d ? Date.parse(d) : null),
      bank: all.map((_, p) => m.clock && m.time_control.kind === "total" && m.clock.since[p] === null ? m.clock.bank[p] : null),
      now: Date.now()
    } : null,
    away: playing && m.ranked ? all.map((_, p) => seen[p] != null && now - seen[p] > 1e4 ? now - seen[p] : null) : null,
    bots: m.bots ?? null
  };
}
async function getMatchView(db, user, id) {
  const { m, seat, g, moves, state, seen } = await load(db, user, id);
  return toView(db, m, seat, g.def, state, moves.length, seen);
}
async function playMove(db, user, id, move) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { m, seat, g, moves, state, seen } = await load(db, user, id);
    if (m.status !== "playing") throw new ServiceError("status", m.status === "waiting" ? "상대가 아직 들어오지 않았습니다." : "끝난 대국입니다.");
    if (!g.def.toAct(state).includes(seat)) throw new ServiceError("turn", "지금은 내 차례가 아닙니다.");
    const r = g.def.play(state, seat, move);
    if (!r.ok) throw new ServiceError(`illegal:${r.reason}`, "규칙에 맞지 않는 수입니다.");
    if (!await db.insertMove(id, moves.length, seat, move)) continue;
    const after_ = await runBots(db, m, g, r.state, moves.length + 1);
    const result = g.def.result(after_.state);
    const patch = { move_count: after_.n };
    if (result) Object.assign(patch, { status: "over", result, ...noDeadlines(m.seats ?? 2) });
    else Object.assign(patch, clockPatch(g, m, after_.state, m.clock, seat, Date.now()));
    await db.updateMatch(id, patch);
    const after = result && m.ranked ? await db.getMatch(id) ?? { ...m, ...patch } : { ...m, ...patch };
    return toView(db, after, seat, g.def, after_.state, after_.n, seen);
  }
  throw new ServiceError("busy", "잠시 후 다시 시도해 주세요.", 409);
}
async function resign(db, user, id) {
  const { m, seat, g, state, moves, seen } = await load(db, user, id);
  if (m.status !== "playing") throw new ServiceError("status", "끝난 대국입니다.");
  const result = forfeit(g, state, seat, m.seats ?? 2, "resign");
  await db.updateMatch(id, { status: "over", result, ...noDeadlines(m.seats ?? 2) });
  const after = m.ranked ? await db.getMatch(id) ?? { ...m, status: "over", result } : { ...m, status: "over", result };
  return toView(db, after, seat, g.def, state, moves.length, seen);
}
async function queueMatch(db, user, game, rand = Math.random, options = {}, wantBot = false) {
  await ensureAllowed(db, user);
  const g = spec(game);
  const opts = RANKED_OPTIONS[game]?.(options) ?? {};
  const size = seatCount(g, g.makeConfig(0, opts));
  const ratingFirst = RATING_FIRST_GAMES.includes(game);
  const st = await db.rankStatus(user, game);
  const info = { placement: Math.min(st.seasonGames, PLACEMENT_GAMES), tier: botTier(st.rating) };
  const going = await db.activeRanked(user, game);
  if (going) {
    await db.unqueue(user);
    return { matched: going, ...info };
  }
  if (st.seasonGames < PLACEMENT_GAMES || wantBot) {
    if (!g.def.bot) throw new ServiceError("bot", "이 게임은 AI가 없습니다.");
    const level = st.seasonGames < PLACEMENT_GAMES ? PLACEMENT_BOTS[st.seasonGames] : botTier(st.rating);
    await db.unqueue(user);
    return { matched: await createBotMatch(db, user, game, opts, size, level, st.rating, rand), ...info };
  }
  const first = ratingFirst ? 0 : Math.floor(rand() * size);
  const matched = await db.tryPair(game, user, g.makeConfig(first, opts), Math.floor(rand() * 2 ** 31), TIME_PRESETS[rankedTime(game)], size, ratingFirst);
  return { matched, ...info };
}
async function createBotMatch(db, user, game, opts, size, level, rating, rand) {
  const g = spec(game);
  const me = Math.floor(rand() * size);
  const first = RATING_FIRST_GAMES.includes(game) ? rating > BOT_RATING[level] ? me : rating < BOT_RATING[level] ? (me + 1) % size : Math.floor(rand() * size) : Math.floor(rand() * size);
  const seats = Array.from({ length: size }, (_, p) => p === me ? user : null);
  const row = await db.insertMatch({
    game,
    config: g.makeConfig(first, opts),
    seed: Math.floor(rand() * 2 ** 31),
    seat0: seats[0],
    seat1: seats[1],
    ...size > 2 ? { seat2: seats[2], seat3: seats[3] ?? null, seats: size } : {},
    invite_code: null,
    status: "playing",
    is_public: false,
    ranked: true,
    bots: seats.map((u) => u ? null : level),
    time_control: TIME_PRESETS[rankedTime(game)],
    created_by: user
  });
  const done = await runBots(db, row, g, replay(g.def, row.config, row.seed, []), 0);
  if (done.n) await db.updateMatch(row.id, { move_count: done.n });
  return row.id;
}
async function closeMatchesFor(db, user, ids) {
  await db.unqueue(user);
  for (const id of ids) {
    const m = await db.getMatch(id);
    if (!m || seatOf(m, user) === null) continue;
    try {
      if (m.status === "waiting") await leaveMatch(db, user, id);
      else if (m.status === "playing") await resign(db, user, id);
    } catch (e) {
      if (!(e instanceof ServiceError)) throw e;
    }
  }
}
async function matchOpponent(db, user, id, seat) {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError("match", "방을 찾을 수 없습니다.", 404);
  if (seatOf(m, user) === null) throw new ServiceError("seat", "이 방의 참가자가 아닙니다.", 403);
  const target = seatIds(m)[seat];
  if (!Number.isInteger(seat) || !target) throw new ServiceError("seat", "그 자리에는 아무도 없습니다.");
  if (target === user) throw new ServiceError("self", "나 자신은 신고하거나 차단할 수 없습니다.");
  const nick = await db.nicknames([target]);
  return { match: m, target, nickname: nick[target] ?? null };
}
var REPORT_REASONS = ["nickname", "manners", "cheating", "other"];
async function unqueueMatch(db, user) {
  await db.unqueue(user);
}
async function replayMatch(db, user, id) {
  const m = await db.getMatch(id);
  if (!m) throw new ServiceError("match", "대국을 찾을 수 없습니다.", 404);
  const seat = seatOf(m, user);
  if (seat === null) throw new ServiceError("seat", "이 대국의 참가자가 아닙니다.", 403);
  if (m.status !== "over") throw new ServiceError("status", "끝난 대국만 다시 볼 수 있습니다.");
  const g = spec(m.game);
  const moves = await db.listMoves(id);
  let state = replay(g.def, m.config, m.seed, []);
  const frames = [g.def.view(state, seat)];
  for (const mv of moves) {
    const r = g.def.play(state, mv.seat, mv.move);
    if (!r.ok) break;
    state = r.state;
    frames.push(g.def.view(state, seat));
  }
  return { game: m.game, seat, names: await seatNames(db, m), frames, result: m.result };
}

// src/server/edge.ts
var CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
var json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
function supabaseStore(sb) {
  const one = async (q) => {
    const { data, error } = await q;
    if (error) throw error;
    return data;
  };
  return {
    getMatch: async (id) => await one(sb.from("matches").select("*").eq("id", id).maybeSingle()),
    getMatchByCode: async (code) => await one(sb.from("matches").select("*").eq("invite_code", code).maybeSingle()),
    insertMatch: async (row) => await one(sb.from("matches").insert(row).select("*").single()),
    takeSeat: async (id, seat, user) => {
      const col = SEAT_COLS[seat];
      const rows = await one(sb.from("matches").update({ [col]: user }).eq("id", id).is(col, null).select("id"));
      return rows.length === 1;
    },
    updateMatch: async (id, patch) => {
      await one(sb.from("matches").update({ ...patch, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", id));
    },
    listMoves: async (id) => {
      const rows = await one(sb.from("match_moves").select("seat, move").eq("match_id", id).order("n"));
      return rows;
    },
    insertMove: async (id, n, seat, move) => {
      const { error } = await sb.from("match_moves").insert({ match_id: id, n, seat, move });
      if (!error) return true;
      if (error.code === "23505") return false;
      throw error;
    },
    nicknames: async (ids) => {
      if (!ids.length) return {};
      const rows = await one(sb.from("profiles").select("id, nickname").in("id", ids));
      return Object.fromEntries(rows.map((r) => [r.id, r.nickname]));
    },
    tryPair: async (game, user, config, seed, time, size, ratingFirst) => await one(sb.rpc("try_pair", { p_game: game, p_user: user, p_config: config, p_seed: seed, p_time: time, p_size: size, ...ratingFirst ? { p_rating_first: true } : {} })),
    unqueue: async (user) => {
      await one(sb.from("match_queue").delete().eq("user_id", user));
    },
    rankStatus: async (user, game) => {
      const rows = await one(sb.rpc("rank_status", { p_user: user, p_game: game }));
      return { rating: rows?.[0]?.rating ?? 1500, seasonGames: rows?.[0]?.season_games ?? 0 };
    },
    activeRanked: async (user, game) => {
      const rows = await one(
        sb.from("matches").select("id").eq("game", game).eq("ranked", true).eq("status", "playing").or(`seat0.eq.${user},seat1.eq.${user},seat2.eq.${user},seat3.eq.${user}`).order("created_at", { ascending: false }).limit(1)
      );
      return rows[0]?.id ?? null;
    },
    touch: async (id, seats) => {
      if (!seats.length) return;
      const at = (/* @__PURE__ */ new Date()).toISOString();
      await one(sb.from("match_presence").upsert(seats.map((seat) => ({ match_id: id, seat, seen_at: at }))));
    },
    seen: async (id) => {
      const rows = await one(sb.from("match_presence").select("seat, seen_at").eq("match_id", id));
      const out = [null, null, null, null];
      for (const r of rows) out[r.seat] = Date.parse(r.seen_at);
      return out;
    },
    blockedAmong: async (user, others) => {
      if (!others.length) return false;
      const a = `blocker.eq.${user},blocked.in.(${others.join(",")})`;
      const b = `blocked.eq.${user},blocker.in.(${others.join(",")})`;
      const rows = await one(sb.from("blocks").select("blocker").or(`and(${a}),and(${b})`).limit(1));
      return rows.length > 0;
    },
    restricted: async (user) => await one(sb.rpc("is_restricted", { u: user })) === true
  };
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: auth } = await sb.auth.getUser(token);
  const user = auth?.user?.id;
  if (!user) return json({ error: "auth", message: "로그인이 필요합니다." }, 401);
  try {
    const body = await req.json();
    const db = supabaseStore(sb);
    switch (body.action) {
      case "create":
        return json(await createMatch(db, user, { game: String(body.game), first: body.first, options: body.options ?? {}, public: body.public === true, time: typeof body.time === "string" ? body.time : "none" }));
      case "join":
        return json(await joinMatch(db, user, String(body.code ?? "")));
      case "start":
        return json(await startMatch(db, user, String(body.id)));
      case "leave":
        return json(await leaveMatch(db, user, String(body.id)));
      case "state":
        return json(await getMatchView(db, user, String(body.id)));
      case "play":
        return json(await playMove(db, user, String(body.id), body.move));
      case "resign":
        return json(await resign(db, user, String(body.id)));
      case "replay":
        return json(await replayMatch(db, user, String(body.id)));
      case "queue":
        return json(await queueMatch(db, user, String(body.game), Math.random, typeof body.options === "object" && body.options ? body.options : {}, body.bot === true));
      case "unqueue":
        await unqueueMatch(db, user);
        return json({ ok: true });
      case "block": {
        const { match, target } = await matchOpponent(db, user, String(body.id), Number(body.seat));
        const { error } = await sb.from("blocks").upsert({ blocker: user, blocked: target }, { onConflict: "blocker,blocked", ignoreDuplicates: true });
        if (error) throw error;
        if (match.status === "waiting" && match.created_by === user) {
          const seat = SEAT_COLS[Number(body.seat)];
          await sb.from("matches").update({ [seat]: null, updated_at: (/* @__PURE__ */ new Date()).toISOString() }).eq("id", match.id).eq(seat, target);
        }
        return json({ ok: true });
      }
      case "report": {
        const reason = String(body.reason);
        if (!REPORT_REASONS.includes(reason)) return json({ error: "reason", message: "신고 사유를 골라 주세요." }, 400);
        const { match, target, nickname } = await matchOpponent(db, user, String(body.id), Number(body.seat));
        const since = new Date(Date.now() - 864e5).toISOString();
        const { count } = await sb.from("reports").select("id", { count: "exact", head: true }).eq("reporter", user).gt("created_at", since);
        if ((count ?? 0) >= 20) return json({ error: "limit", message: "오늘은 더 신고할 수 없습니다. 내일 다시 시도해 주세요." }, 429);
        const detail = typeof body.detail === "string" ? body.detail.trim().slice(0, 500) : "";
        const { error } = await sb.from("reports").insert({ reporter: user, target, target_nickname: nickname, match_id: match.id, reason, detail: detail || null });
        if (error && error.code !== "23505") throw error;
        return json({ ok: true });
      }
      case "withdraw": {
        const { data: p } = await sb.from("profiles").select("nickname").eq("id", user).maybeSingle();
        if (p && String(body.confirm ?? "").trim() !== p.nickname) return json({ error: "confirm", message: "닉네임이 맞지 않습니다." }, 400);
        const cols = SEAT_COLS.map((c) => `${c}.eq.${user}`).join(",");
        const active = (await sb.from("matches").select("id").in("status", ["waiting", "playing"]).or(cols)).data;
        await closeMatchesFor(db, user, (active ?? []).map((r) => r.id));
        const { error } = await sb.auth.admin.deleteUser(user);
        if (error) throw error;
        return json({ ok: true });
      }
      default:
        return json({ error: "action", message: "알 수 없는 요청입니다." }, 400);
    }
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ error: "server", message: "서버 오류가 났습니다." }, 500);
  }
});
