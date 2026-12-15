/** 스도쿠 듀얼 규칙 (규칙서 v2 기준) — 그림 카드, 요약, 전체 규칙 */
import type { RuleBook } from '../rules/RulesDialog.js';

interface Mini {
  nums?: boolean;
  hl?: number[];
  hc?: number[];
  cells?: [number, number, 'A' | 'B' | 'G'][];
  ring?: number[];
  x?: number[];
}

/** 9×9 판 그림 (프로토타입의 규칙 카드 그림을 그대로 옮김) */
function mini(o: Mini): string {
  const S = 30, W = 270, g: string[] = [];
  const at = (i: number) => [(i % 9) * S, Math.floor(i / 9) * S];
  g.push(`<rect width="${W}" height="${W}" fill="var(--paper)"/>`);
  for (const k of o.hl ?? []) { const r = Math.floor((k - 1) / 3), c = (k - 1) % 3; g.push(`<rect x="${c * 90}" y="${r * 90}" width="90" height="90" fill="var(--hl)"/>`); }
  for (const i of o.hc ?? []) { const [x, y] = at(i); g.push(`<rect x="${x}" y="${y}" width="${S}" height="${S}" fill="var(--hl)"/>`); }
  if (o.nums) for (let k = 1; k <= 9; k++) { const r = Math.floor((k - 1) / 3), c = (k - 1) % 3; g.push(`<text x="${c * 90 + 45}" y="${r * 90 + 64}" text-anchor="middle" font-family="Gaegu,cursive" font-weight="700" font-size="64" fill="var(--ink)" opacity=".16">${k}</text>`); }
  for (let j = 1; j < 9; j++) { const b = j % 3 === 0, sw = b ? 2.5 : 1, col = b ? 'var(--bold)' : 'var(--line)'; g.push(`<line x1="${j * S}" y1="0" x2="${j * S}" y2="${W}" stroke="${col}" stroke-width="${sw}"/><line x1="0" y1="${j * S}" x2="${W}" y2="${j * S}" stroke="${col}" stroke-width="${sw}"/>`); }
  g.push(`<rect x="1.25" y="1.25" width="${W - 2.5}" height="${W - 2.5}" fill="none" stroke="var(--bold)" stroke-width="2.5"/>`);
  for (const [i, d, p] of o.cells ?? []) { const [x, y] = at(i); g.push(`<text x="${x + 15}" y="${y + 23}" text-anchor="middle" font-family="Gaegu,cursive" font-weight="700" font-size="24" fill="${p === 'A' ? 'var(--blue)' : p === 'B' ? 'var(--red)' : 'var(--mute)'}"${p === 'G' ? ' opacity=".7"' : ''}>${d}</text>`); }
  for (const i of o.ring ?? []) { const [x, y] = at(i); g.push(`<rect x="${x + 2}" y="${y + 2}" width="${S - 4}" height="${S - 4}" rx="4" fill="none" stroke="var(--ink)" stroke-width="2.5"/>`); }
  for (const i of o.x ?? []) { const [x, y] = at(i); g.push(`<path d="M${x + 5} ${y + 5}L${x + 25} ${y + 25}M${x + 25} ${y + 5}L${x + 5} ${y + 25}" stroke="var(--red)" stroke-width="3" stroke-linecap="round"/>`); }
  return `<svg viewBox="-2 -2 ${W + 4} ${W + 4}" role="img" aria-hidden="true">${g.join('')}</svg>`;
}

/** 최근 3개 금지 그림 */
function chips(): string {
  const font = 'font-family="IBM Plex Sans KR,sans-serif"';
  const row = (y: number, label: string, ds: number[]) =>
    `<text x="0" y="${y + 24}" font-size="15" fill="var(--ink)" ${font}>${label}</text>` +
    ds.map((d, j) => { const x = 110 + j * 44; return `<rect x="${x}" y="${y}" width="36" height="36" rx="7" fill="var(--paper)" stroke="var(--line)"/><text x="${x + 18}" y="${y + 27}" text-anchor="middle" font-family="Gaegu,cursive" font-weight="700" font-size="26" fill="var(--blue)">${d}</text><line x1="${x + 5}" y1="${y + 18}" x2="${x + 31}" y2="${y + 18}" stroke="var(--red)" stroke-width="3"/>`; }).join('');
  return `<svg viewBox="0 0 330 200" role="img" aria-hidden="true">${row(10, '지금 못 씀', [5, 2, 8])}<path d="M165 62v28m-8-9 8 10 8-10" stroke="var(--ink)" stroke-width="2.5" fill="none"/><text x="180" y="82" font-size="15" fill="var(--ink)" ${font}>4를 적으면</text>${row(104, '다음에 못 씀', [2, 8, 4])}<text x="110" y="176" font-size="15" fill="var(--ink)" ${font}>5는 다시 쓸 수 있어요</text></svg>`;
}

/** 숫자판 그림: 금지 숫자는 꺼져 있음 */
function pad(): string {
  const off = [2, 5, 8];
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((d, j) => {
    const x = 30 + (j % 3) * 80, y = 10 + Math.floor(j / 3) * 60, dim = off.includes(d);
    return `<rect x="${x}" y="${y}" width="70" height="50" rx="10" fill="var(--paper)" stroke="var(--line)" opacity="${dim ? 0.35 : 1}"/><text x="${x + 35}" y="${y + 36}" text-anchor="middle" font-family="Gaegu,cursive" font-weight="700" font-size="30" fill="var(--ink)" opacity="${dim ? 0.35 : 1}">${d}</text>`;
  });
  return `<svg viewBox="0 0 300 200" role="img" aria-hidden="true">${keys.join('')}</svg>`;
}

const ROW0: [number, number, 'A' | 'B' | 'G'][] = [[0, 3, 'A'], [1, 1, 'B'], [2, 9, 'A'], [3, 6, 'B'], [5, 2, 'A'], [6, 8, 'B'], [7, 4, 'A'], [8, 5, 'B']];

export const sudokuRules: RuleBook = {
  sourceUrl: 'https://claude.ai/artifact/GnU4hmVjpfe3NqoNocy99P',
  cards: [
    { title: '내 숫자가 상대의 행선지', text: '판은 3×3 구역 9개이고, 왼쪽 위부터 1~9번입니다. 내가 적은 숫자가 상대가 다음에 두어야 할 구역 번호가 됩니다.', svg: mini({ nums: true }) },
    { title: '선공은 아무 곳에나', text: '선공이 빈 판 아무 칸에 첫 숫자를 적으며 시작합니다. 5를 적었다면 상대는 5번 구역에 두어야 합니다.', svg: mini({ cells: [[10, 5, 'A']], ring: [10], hl: [5] }) },
    { title: '행선지 구역 안에서만', text: '상대가 5번 구역에 3을 적었습니다. 이제 나는 3번 구역 안의 빈칸에만 둘 수 있습니다.', svg: mini({ cells: [[10, 5, 'A'], [40, 3, 'B']], ring: [40], hl: [3] }) },
    { title: '스도쿠 규칙을 지킵니다', text: '같은 가로줄, 세로줄, 구역에 이미 있는 숫자는 적을 수 없습니다. 후보 숫자 메모 없이 머릿속으로만 계산합니다.', svg: mini({ hc: [0, 1, 2, 3, 4, 5, 6, 7, 8], cells: [[1, 7, 'A'], [22, 4, 'B'], [6, 7, 'G']], x: [6] }) },
    { title: '최근 3개 금지', text: '내가 마지막으로 적은 숫자 3개는 다시 쓸 수 없습니다. 5, 2, 8을 적은 뒤 4를 적으면, 다음에는 2, 8, 4가 막히고 5가 풀립니다.', svg: chips() },
    { title: '완성 승리', text: '가로줄, 세로줄, 구역 중 하나의 마지막 9번째 칸을 채우면 즉시 이깁니다.', svg: mini({ hc: [0, 1, 2, 3, 4, 5, 6, 7, 8], cells: ROW0.concat([[4, 7, 'G']]), ring: [4] }) },
    { title: '질식 승리', text: '상대가 행선지 구역에 쓸 수 있는 숫자가 하나도 없으면 이깁니다. 최근 3개 금지도 함께 따집니다. 대부분의 게임은 이렇게 끝납니다.', svg: mini({ hl: [6], cells: [[33, 1, 'A'], [34, 2, 'B'], [35, 3, 'A'], [42, 4, 'B'], [44, 6, 'A'], [51, 7, 'B'], [53, 9, 'A'], [40, 5, 'B'], [46, 8, 'A'], [7, 8, 'B'], [70, 5, 'A']], x: [43, 52] }) },
    { title: '웹 버전에서는', text: '반칙이 되는 수는 아예 둘 수 없습니다. 쓸 수 없는 숫자는 숫자판에서 꺼지고, 질식은 자동으로 판정합니다.', svg: pad() },
  ],
  summary: [
    '두 사람이 9×9 스도쿠 판에 번갈아 숫자를 하나씩 적습니다.',
    '선공은 첫 수를 빈 판 아무 곳에나 둡니다.',
    '직전에 적힌 숫자 = 이번에 내가 두어야 할 구역 번호(왼쪽 위 1번 ~ 오른쪽 아래 9번).',
    '같은 가로줄·세로줄·구역에 있는 숫자와 내가 최근에 쓴 숫자 3개는 쓸 수 없습니다.',
    '줄이나 구역의 9번째 칸을 채우면 즉시 승리(완성 승리).',
    '상대가 행선지 구역에 둘 숫자가 없으면 승리(질식 승리). 무승부는 없습니다.',
  ],
  full: [
    { h: '1. 소개', p: ['"당신의 숫자가 상대의 운명을 결정합니다." 스도쿠 듀얼은 스도쿠 규칙 위에서 두 사람이 번갈아 숫자를 적는 1:1 추상전략 게임입니다. 내가 적은 숫자가 상대가 다음에 숫자를 적어야 할 구역을 정합니다.', '인원은 2명, 게임 길이는 보통 40~45수입니다. 후보 숫자 메모는 허용하지 않습니다. 모든 계산은 머릿속으로만 합니다.'] },
    { h: '2. 게임 목표', p: ['아래 두 조건 중 하나를 먼저 달성한 플레이어가 즉시 승리합니다. 게임은 반드시 승자가 가려지며 무승부는 없습니다.'], list: ['질식 승리: 상대가 자신의 차례에 규칙에 맞는 숫자를 하나도 적을 수 없게 만들면 승리합니다. 대부분의 게임은 이 방식으로 끝납니다.', '완성 승리: 가로줄, 세로줄, 구역 중 하나의 마지막 9번째 칸을 채우면 즉시 승리합니다. 판이 차면서 완성할 수 있는 줄은 급격히 줄어들기 때문에, 이 조건은 불리한 쪽의 역전 수단이 됩니다.'] },
    { h: '3. 게임 준비', p: ['선후공을 정하고, 선공이 빈 판 아무 곳에나 첫 숫자를 적으며 시작합니다. 이 숫자부터 행선지가 적용되고, 수순 번호는 1번입니다.', '보드의 3×3 구역 9개는 왼쪽 위부터 오른쪽 아래까지 1번부터 9번까지 번호를 가집니다.'] },
    { h: '4. 진행 방식', p: ['두 사람은 번갈아 한 칸씩 숫자를 적으며, 매 턴은 아래 순서로 진행합니다.'], list: ['행선지 확인: 수순 번호가 가장 큰 숫자가 직전 수입니다. 그 숫자와 같은 번호의 구역이 이번 턴의 행선지입니다. 예: 상대가 직전에 5를 적었다면, 판 정중앙의 5번 구역에 적어야 합니다.', '착수: 행선지 구역의 빈칸 하나에 1~9 중 하나를 적습니다. 같은 가로줄 9칸, 같은 세로줄 9칸, 같은 구역 9칸에 같은 숫자가 없어야 하고, 최근 3개 금지 규칙도 지켜야 합니다.', '수순 표기: 적은 숫자의 칸 오른쪽 아래에 몇 번째 수인지 작게 표시됩니다.', '승리 확인: 이 수로 줄이나 구역이 완성됐다면 즉시 승리합니다. 아니라면 적은 숫자가 상대의 행선지가 되고 턴이 넘어갑니다.'] },
    { h: '최근 3개 금지', p: ['자기가 마지막으로 적은 숫자 3개와 같은 숫자는 쓸 수 없습니다.', '예: A가 최근에 차례로 5, 2, 8을 적었다면, A는 이번 턴에 5, 2, 8을 쓸 수 없습니다. 이번에 4를 적으면 다음 턴에는 2, 8, 4를 쓸 수 없고 5는 다시 쓸 수 있습니다.', '숫자가 곧 행선지이므로, 이 규칙은 내가 상대를 보낼 수 있는 구역도 제한합니다. 어떤 숫자를 지금 쓰고 어떤 숫자를 아껴 둘지가 전략의 핵심이 됩니다.', '한 번 적은 숫자는 수정하거나 지울 수 없습니다.'] },
    { h: '5. 특수 상황', p: ['행선지 구역에 빈칸은 있지만 어느 칸에도 지금 쓸 수 있는 숫자(최근 3개 금지 포함)를 규칙에 맞게 적을 수 없으면 질식으로 패배합니다. 구역이 꽉 차는 순간 그 구역을 완성한 사람이 이기므로, 꽉 찬 구역으로 보내지는 일은 없습니다.'] },
    { h: '6. 반칙 (웹 버전)', p: ['종이판에서는 같은 줄·구역에 이미 있는 숫자, 행선지가 아닌 구역, 최근 3개 중 하나를 적으면 반칙으로 패배합니다. 웹 버전에서는 이런 수를 아예 둘 수 없게 막고, 질식은 자동으로 판정합니다.'] },
  ],
};
