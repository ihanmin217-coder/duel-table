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

// no-bot:./bot.js
var no = () => {
  throw new Error("서버에서는 봇을 쓰지 않습니다");
};
var sudokuBot = no;
var pokerBot = no;
var numberTrickBot = no;

// src/games/sudoku-duel/engine.ts
var range9 = [0, 1, 2, 3, 4, 5, 6, 7, 8];
var regionOf = (i) => Math.floor(Math.floor(i / 9) / 3) * 3 + Math.floor(i % 9 / 3) + 1;
var ALL_CELLS = Array.from({ length: 81 }, (_, i) => i);
var REGION = [[], ...range9.map((k) => ALL_CELLS.filter((i) => regionOf(i) === k + 1))];
var rowOf = (i) => range9.map((c) => Math.floor(i / 9) * 9 + c);
var colOf = (i) => range9.map((r) => r * 9 + i % 9);
var other = (s) => s === 0 ? 1 : 0;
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
  s.turn = other(seat);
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

// src/games/one-two-three-poker/engine.ts
var ROUNDS = 10;
var BASE_BETS = [1, 1, 1, 1, 2, 2, 2, 3, 3, 5];
var START_CHIPS = 30;
var BET_CAP = 12;
var CARDS_PER_DIGIT = 3;
var other2 = (s) => s === 0 ? 1 : 0;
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
  if (broke.length === 1) return finishGame(s, other2(broke[0]), "bankrupt");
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
  startGame(s, other2(s.gameFirst));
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
  const me = s.bets[seat], opp = s.bets[other2(seat)];
  const out = [];
  if (opp > me) out.push({ type: "call" }, { type: "fold" });
  else out.push({ type: "check" });
  if (s.chips[other2(seat)] > 0) for (let to = Math.max(me, opp) + 1; to <= raiseCap(s, seat); to++) out.push({ type: "raise", to });
  return out;
}
function play2(s0, seat, m) {
  if (s0.over) return { ok: false, reason: "over" };
  if (!toAct(s0).includes(seat)) return { ok: false, reason: "turn" };
  const s = structuredClone(s0);
  const opp = other2(seat);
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
    } else s.pending = [s.roundFirst, other2(s.roundFirst)];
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
function shuffle(a, rng) {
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
function init3(config, rng = Math.random) {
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
    decks: Array.from({ length: ROUNDS2 }, () => shuffle(deckFor(P), rng)),
    over: null
  };
  deal(s);
  return s;
}
function toAct2(s) {
  if (s.over) return [];
  return [(s.lead + s.table.length) % s.players];
}
function legalMoves3(s, seat) {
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
function play3(s0, seat, m) {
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
  init: init3,
  toAct: toAct2,
  legalMoves: legalMoves3,
  play: play3,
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
  }
};

// src/server/service.ts
var TIME_PRESETS = {
  none: { kind: "none" },
  m30: { kind: "move", sec: 30 },
  m60: { kind: "move", sec: 60 },
  m120: { kind: "move", sec: 120 },
  t3: { kind: "total", sec: 180 },
  t5: { kind: "total", sec: 300 },
  t10: { kind: "total", sec: 600 },
  a12: { kind: "async", hours: 12 },
  a24: { kind: "async", hours: 24 },
  a72: { kind: "async", hours: 72 }
};
var LIVE_TIME_OPTIONS = {
  "sudoku-duel": ["none", "m30", "m60", "t3", "t5", "t10"],
  "one-two-three-poker": ["none", "m60", "m120"],
  "number-trick": ["none", "m30", "m60"]
};
var ASYNC_TIME_OPTIONS = ["a12", "a24", "a72"];
var RANKED_TIME = "m60";
var RANKED_OPTIONS = {
  "number-trick": (o) => ({ players: o.players === "3" ? "3" : "4" })
};
var RATING_FIRST_GAMES = ["one-two-three-poker"];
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
  const patch = advanceClock(m.time_control, clock, g.def.toAct(state), mover, now, n);
  if (n > 2) patch.timeout_results = m.time_control.kind === "none" ? null : Array.from({ length: n }, (_, p) => forfeit(g, state, p, n, "timeout"));
  return patch;
}
async function createMatch(db, user, input, rand = Math.random) {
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
  const ids = seatIds(m);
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
  if (m.status === "playing") {
    if (!m.clock && m.time_control.kind !== "none") {
      const patch = clockPatch(g, m, state, null, null, now);
      await db.updateMatch(id, patch);
      m = { ...m, ...patch };
    }
    const n = m.seats ?? 2;
    const loser = n > 2 ? timeoutLoser(m, now) : null;
    const timeout = n > 2 ? loser === null ? null : forfeit(g, state, loser, n, "timeout") : timeoutResult(m, now);
    if (timeout) {
      const patch = { status: "over", result: timeout, ...noDeadlines(n) };
      await db.updateMatch(id, patch);
      m = (m.ranked ? await db.getMatch(id) : null) ?? { ...m, ...patch };
    }
  }
  return { m, seat, g, moves, state };
}
async function toView(db, m, seat, def, state, moveCount) {
  const all = seatIds(m);
  const nick = await db.nicknames(all.filter((x) => !!x));
  const playing = m.status === "playing";
  const toAct3 = playing ? def.toAct(state) : [];
  return {
    id: m.id,
    game: m.game,
    status: m.status,
    seat,
    names: all.map((u) => u ? nick[u] ?? "이름 없음" : null),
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
    clock: m.status === "playing" && m.clock ? {
      deadline: deadlinesOf(m).map((d) => d ? Date.parse(d) : null),
      bank: all.map((_, p) => m.time_control.kind === "total" && m.clock.since[p] === null ? m.clock.bank[p] : null),
      now: Date.now()
    } : null
  };
}
async function getMatchView(db, user, id) {
  const { m, seat, g, moves, state } = await load(db, user, id);
  return toView(db, m, seat, g.def, state, moves.length);
}
async function playMove(db, user, id, move) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { m, seat, g, moves, state } = await load(db, user, id);
    if (m.status !== "playing") throw new ServiceError("status", m.status === "waiting" ? "상대가 아직 들어오지 않았습니다." : "끝난 대국입니다.");
    if (!g.def.toAct(state).includes(seat)) throw new ServiceError("turn", "지금은 내 차례가 아닙니다.");
    const r = g.def.play(state, seat, move);
    if (!r.ok) throw new ServiceError(`illegal:${r.reason}`, "규칙에 맞지 않는 수입니다.");
    if (!await db.insertMove(id, moves.length, seat, move)) continue;
    const result = g.def.result(r.state);
    const patch = { move_count: moves.length + 1 };
    if (result) Object.assign(patch, { status: "over", result, ...noDeadlines(m.seats ?? 2) });
    else Object.assign(patch, clockPatch(g, m, r.state, m.clock, seat, Date.now()));
    await db.updateMatch(id, patch);
    const after = result && m.ranked ? await db.getMatch(id) ?? { ...m, ...patch } : { ...m, ...patch };
    return toView(db, after, seat, g.def, r.state, moves.length + 1);
  }
  throw new ServiceError("busy", "잠시 후 다시 시도해 주세요.", 409);
}
async function resign(db, user, id) {
  const { m, seat, g, state, moves } = await load(db, user, id);
  if (m.status !== "playing") throw new ServiceError("status", "끝난 대국입니다.");
  const result = forfeit(g, state, seat, m.seats ?? 2, "resign");
  await db.updateMatch(id, { status: "over", result, ...noDeadlines(m.seats ?? 2) });
  const after = m.ranked ? await db.getMatch(id) ?? { ...m, status: "over", result } : { ...m, status: "over", result };
  return toView(db, after, seat, g.def, state, moves.length);
}
async function queueMatch(db, user, game, rand = Math.random, options = {}) {
  const g = spec(game);
  const opts = RANKED_OPTIONS[game]?.(options) ?? {};
  const size = seatCount(g, g.makeConfig(0, opts));
  const ratingFirst = RATING_FIRST_GAMES.includes(game);
  const first = ratingFirst ? 0 : Math.floor(rand() * size);
  const matched = await db.tryPair(game, user, g.makeConfig(first, opts), Math.floor(rand() * 2 ** 31), TIME_PRESETS[RANKED_TIME], size, ratingFirst);
  return { matched };
}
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
  const all = seatIds(m);
  const nick = await db.nicknames(all.filter((x) => !!x));
  return { game: m.game, seat, names: all.map((u) => u ? nick[u] ?? "이름 없음" : null), frames, result: m.result };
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
    }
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
        return json(await queueMatch(db, user, String(body.game), Math.random, typeof body.options === "object" && body.options ? body.options : {}));
      case "unqueue":
        await unqueueMatch(db, user);
        return json({ ok: true });
      default:
        return json({ error: "action", message: "알 수 없는 요청입니다." }, 400);
    }
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ error: "server", message: "서버 오류가 났습니다." }, 500);
  }
});
