import { SudokuArt, PokerArt } from './art/GameArt.js';
/**
 * 화면에 올라가는 게임 목록. 새 게임은 엔진(GameDef)과 화면 컴포넌트를 만든 뒤 여기에 한 줄 추가합니다.
 */
import type { ComponentType } from 'react';
import type { Seat } from '../core/game.js';
import type { MatchSetup } from './match.js';
import { SudokuGame } from './sudoku/SudokuGame.js';
import { PokerGame } from './poker/PokerGame.js';
import type { RuleBook } from './rules/RulesDialog.js';
import { sudokuRules } from './sudoku/rules.js';
import { pokerRules } from './poker/rules.js';

export interface GameEntry {
  id: string;
  name: string;
  players: string;
  length: string;
  tagline: string;
  rules: RuleBook;
  /** 홈 패널 오른쪽 아래 그림 */
  Art: ComponentType;
  firstLabel: string;
  options: { key: string; label: string; choices: { value: string; label: string }[] }[];
  makeConfig: (first: Seat, options: Record<string, string>) => unknown;
  Component: ComponentType<{ setup: MatchSetup<unknown>; onRematch: () => void }>;
}

export const GAMES: GameEntry[] = [
  {
    id: 'sudoku-duel',
    name: '스도쿠 듀얼',
    players: '2인',
    length: '약 40~45수',
    Art: SudokuArt,
    tagline: '내가 적은 숫자가 상대가 다음에 둘 구역을 정합니다. 줄을 완성하거나 상대를 질식시키면 승리.',
    rules: sudokuRules,
    firstLabel: '선공',
    options: [],
    makeConfig: (first) => ({ first }),
    Component: SudokuGame,
  },
  {
    id: 'one-two-three-poker',
    name: '1·2·3 포커',
    players: '2인',
    length: '한 판 10라운드',
    Art: PokerArt,
    tagline: '세 장의 카드로 세 자리 숫자를 만들고, 쓴 숫자의 종류만 공개한 채 칩을 겁니다.',
    rules: pokerRules,
    firstLabel: '1라운드 선',
    options: [{ key: 'bestOf', label: '대국 길이', choices: [{ value: '3', label: '3판 2선승' }, { value: '1', label: '한 판' }] }],
    makeConfig: (first, o) => ({ first, bestOf: Number(o.bestOf) === 1 ? 1 : 3 }),
    Component: PokerGame,
  },
];
