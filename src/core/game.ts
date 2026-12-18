/**
 * 모든 게임이 따르는 공통 엔진 틀.
 *
 * 플랫폼(로비, 방, 시계, 기보, 리플레이, 전적)은 이 인터페이스만 보고 움직입니다.
 * 새 게임은 GameDef 하나를 구현해 등록하면 됩니다.
 *
 * - 엔진은 화면·네트워크와 무관한 순수 함수입니다. 같은 코드를 브라우저와 서버에서 함께 씁니다.
 * - 상태(State)는 JSON으로 저장할 수 있어야 합니다.
 * - 숨겨진 정보가 있는 게임은 view()에서 각 플레이어가 볼 수 있는 것만 돌려줍니다.
 *   서버는 State를 절대 브라우저로 보내지 않고 view() 결과만 보냅니다.
 */

/** 좌석 번호. 2인 게임은 0(선/파랑), 1(후/빨강) */
export type Seat = number;

export type MoveResult<State> =
  | { ok: true; state: State }
  | { ok: false; reason: string };

export interface GameResult {
  /** 이긴 좌석. 무승부면 null */
  winner: Seat | null;
  /** 게임별 승리 이유 코드 (예: 'line', 'choke', 'chips') */
  reason: string;
  /** 3인 이상 게임의 좌석별 순위 (1부터, 같으면 공동 순위). 랭크전 레이팅이 이 값을 씁니다 */
  places?: number[];
  /** 화면용 추가 정보 */
  detail?: unknown;
}

export interface GameDef<State, Move, Config = unknown, View = State> {
  id: string;
  name: string;
  players: { min: number; max: number };

  /** 첫 상태. rng는 셔플 등 무작위가 필요한 게임용(재현 가능한 기보를 위해 주입) */
  init(config: Config, rng: () => number): State;

  /** 지금 행동해야 하는 좌석들. 동시 행동 게임은 여러 좌석을 돌려줍니다. 끝났으면 빈 배열 */
  toAct(state: State): Seat[];

  /** seat가 지금 둘 수 있는 모든 수 (봇, 입력 도움, 검증용) */
  legalMoves(state: State, seat: Seat): Move[];

  /** 수를 적용합니다. 반칙이면 상태를 바꾸지 않고 이유를 돌려줍니다. */
  play(state: State, seat: Seat, move: Move): MoveResult<State>;

  /** 끝났으면 결과, 아니면 null */
  result(state: State): GameResult | null;

  /** seat가 볼 수 있는 정보만 담은 화면용 상태. seat가 null이면 관전자 시점 */
  view(state: State, seat: Seat | null): View;

  /** 봇의 수. 없으면 봇 대전을 지원하지 않는 게임 */
  bot?(state: State, seat: Seat, level: BotLevel, rng: () => number): Move | null;
}

export type BotLevel = 'easy' | 'normal' | 'hard';

/** 기보에 남는 한 수 */
export interface RecordedMove<Move> {
  seat: Seat;
  move: Move;
}

/** 기보로부터 k수까지 진행한 상태를 다시 만듭니다 (리플레이, 서버 검증용) */
export function replay<State, Move, Config, View>(
  def: GameDef<State, Move, Config, View>,
  config: Config,
  seed: number,
  moves: RecordedMove<Move>[],
  k = moves.length,
): State {
  let s = def.init(config, mulberry32(seed));
  for (const [n, { seat, move }] of moves.slice(0, k).entries()) {
    const r = def.play(s, seat, move);
    if (!r.ok) throw new Error(`기보 ${n + 1}수가 규칙에 맞지 않습니다: ${r.reason}`);
    s = r.state;
  }
  return s;
}

/** 시드로 재현 가능한 난수 (0 이상 1 미만) */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
