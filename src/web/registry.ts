import { SudokuArt, PokerArt, TrickArt, OetonggilArt } from './art/GameArt.js';
/**
 * 화면에 올라가는 게임 목록. 새 게임은 엔진(GameDef)과 화면 컴포넌트를 만든 뒤 여기에 한 줄 추가합니다.
 */
import type { ComponentType } from 'react';
import type { Seat } from '../core/game.js';
import type { Match } from './match.js';
import { GAME_SPECS, seatCount, type AnyGame } from '../games/index.js';
import { NumberTrickGame } from './number-trick/NumberTrickGame.js';
import { numberTrickRules } from './number-trick/rules.js';
import { OetonggilGame } from './oetonggil/OetonggilGame.js';
import { oetonggilRules } from './oetonggil/rules.js';
import { SudokuGame } from './sudoku/SudokuGame.js';
import { PokerGame } from './poker/PokerGame.js';
import type { RuleBook } from './rules/RulesDialog.js';
import { sudokuRules } from './sudoku/rules.js';
import { pokerRules } from './poker/rules.js';

export interface GameEntry {
  id: string;
  name: string;
  players: string;
  /** 분류·메커니즘 키워드 (게임 선택 화면과 로비에 태그로 표시) */
  tags: string[];
  length: string;
  tagline: string;
  rules: RuleBook;
  /** 홈 패널 오른쪽 아래 그림 */
  Art: ComponentType;
  firstLabel: string;
  options: { key: string; label: string; choices: { value: string; label: string }[] }[];
  def: AnyGame;
  makeConfig: (first: Seat, options: Record<string, string>) => unknown;
  /** 이 설정의 좌석 수 (2인 게임은 2) */
  seatsFor: (options: Record<string, string>) => number;
  /** 랜덤 매칭에서 고를 수 있는 설정 (넘버 트릭: 인원) */
  rankedOptions?: string[];
  Component: ComponentType<{ m: Match; onRematch?: () => void }>;
}

export const GAMES: GameEntry[] = [
  {
    id: 'sudoku-duel',
    name: '스도쿠 듀얼',
    players: '2인',
    tags: ['퍼즐', '추상 전략', '숫자 배치'],
    length: '약 40~45수',
    Art: SudokuArt,
    tagline: '내가 적은 숫자가 상대가 다음에 둘 구역을 정합니다. 줄을 완성하거나 상대를 질식시키면 승리.',
    rules: sudokuRules,
    firstLabel: '선공',
    options: [],
    ...GAME_SPECS['sudoku-duel'],
    seatsFor: () => 2,
    Component: SudokuGame,
  },
  {
    id: 'one-two-three-poker',
    name: '1·2·3 포커',
    players: '2인',
    tags: ['블러핑', '카드', '베팅', '동시 선택'],
    length: '한 판 10라운드',
    Art: PokerArt,
    tagline: '세 장의 카드로 세 자리 숫자를 만들고, 쓴 숫자의 종류만 공개한 채 칩을 겁니다.',
    rules: pokerRules,
    firstLabel: '1라운드 선',
    options: [{ key: 'bestOf', label: '대국 길이', choices: [{ value: '3', label: '3판 2선승' }, { value: '1', label: '한 판' }] }],
    ...GAME_SPECS['one-two-three-poker'],
    seatsFor: () => 2,
    Component: PokerGame,
  },
  {
    id: 'number-trick',
    name: '넘버 트릭',
    players: '3~4인',
    tags: ['트릭테이킹', '카드', '다수결', '눈치 싸움'],
    length: '3라운드 · 트릭 24번',
    Art: TrickArt,
    tagline: '나온 숫자를 모두 세어 가장 많은 숫자에 붙은 사람이 점수. 다수에 붙을지, 동률로 판을 깨고 혼자 4점을 가져갈지 고르세요.',
    rules: numberTrickRules,
    firstLabel: '1라운드 첫 선',
    options: [{ key: 'players', label: '인원', choices: [{ value: '4', label: '4인' }, { value: '3', label: '3인' }] }],
    rankedOptions: ['players'],
    ...GAME_SPECS['number-trick'],
    seatsFor: (o) => seatCount(GAME_SPECS['number-trick'], GAME_SPECS['number-trick'].makeConfig(0, o)),
    Component: NumberTrickGame,
  },  {
    id: 'oetonggil',
    name: '외통길',
    players: '2인',
    tags: ['추상 전략', '길 잇기', '타일 놓기', '수읽기'],
    length: '한 판 약 17턴',
    Art: OetonggilArt,
    tagline: '번갈아 타일을 놓아 입구에서 출구까지 단 하나의 길을 만듭니다. 마지막 타일을 놓거나, 길이 막혔음을 먼저 꿰뚫어 보면 승리.',
    rules: oetonggilRules,
    firstLabel: '선공',
    options: [{ key: 'deck', label: '시작 카드', choices: [{ value: 'basic', label: '기본 12장 중 1장' }, { value: 'draft', label: '숙련자용 3장 추리기' }] }],
    ...GAME_SPECS.oetonggil,
    seatsFor: () => 2,
    Component: OetonggilGame,
  },
];
