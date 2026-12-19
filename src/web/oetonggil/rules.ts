/** 외통길 규칙 (외통길 규칙서 6판 기준) — 그림 카드, 요약, 전체 규칙 */
import type { RuleBook } from '../rules/RulesDialog.js';
import { CARDS } from '../../games/oetonggil/cards.js';
import { PIECE_SIDES, routesOf } from '../../games/oetonggil/routes.js';

const FONT = 'font-family="IBM Plex Sans KR,sans-serif"';
const svg = (w: number, h: number, body: string) => `<svg viewBox="0 0 ${w} ${h}" role="img" aria-hidden="true">${body}</svg>`;
const text = (x: number, y: number, t: string, size = 14, fill = 'var(--ink)', weight = '') =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-size="${size}" fill="${fill}" ${FONT}${weight ? ` font-weight="${weight}"` : ''}>${t}</text>`;

const MID: [number, number][] = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
/** 칸 (x, y)에 크기 c의 조각 p */
function piece(x: number, y: number, c: number, p: number, color = 'var(--ink)', w = 3.2) {
  const [a, b] = PIECE_SIDES[p];
  const P = (k: number) => `${x + MID[k][0] * c} ${y + MID[k][1] * c}`;
  const d = (a + 2) % 4 === b ? `M${P(a)}L${P(b)}` : `M${P(a)}Q${x + c / 2} ${y + c / 2} ${P(b)}`;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
}
function grid(x: number, y: number, c: number, n = 6) {
  let d = '';
  for (let i = 0; i <= n; i++) d += `M${x + c * i} ${y}V${y + c * n}M${x} ${y + c * i}H${x + c * n}`;
  return `<rect x="${x}" y="${y}" width="${c * n}" height="${c * n}" fill="var(--paper)"/><path d="${d}" stroke="var(--line)" fill="none"/>`;
}
const dot = (x: number, y: number, v: number | string, r = 9) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="var(--band)"/>` + text(x, y + 4.5, String(v), 12, '#fff', '700');
function arrow(x: number, y: number, rot: number, fill: string) {
  return `<path d="M-6 4L0 -5L6 4Z" transform="translate(${x} ${y}) rotate(${rot})" fill="${fill}" stroke="var(--ink)" stroke-width="1.5"/>`;
}

// 1번 카드의 가장 짧은 길로 완성 예시를 그립니다
const K0 = CARDS[0];
const R0 = [...routesOf(0)].sort((a, b) => a.cells.length - b.cells.length)[0];

function boardPic(x: number, y: number, c: number, opts: { route?: boolean; hl?: number[] } = {}) {
  let o = grid(x, y, c);
  for (const i of opts.hl ?? []) o += `<rect x="${x + c * (i % 6)}" y="${y + c * Math.floor(i / 6)}" width="${c}" height="${c}" fill="var(--hl)"/>`;
  if (opts.route) for (const i of R0.cells) {
    const fixed = K0.t.some(([j]) => j === i);
    o += piece(x + c * (i % 6), y + c * Math.floor(i / 6), c, R0.p[i], fixed ? 'var(--ink)' : i % 2 ? 'var(--blue)' : 'var(--red)');
  }
  else for (const [i, p] of K0.t) o += piece(x + c * (i % 6), y + c * Math.floor(i / 6), c, p);
  // 숫자: 오른쪽 = 행, 위쪽 = 열
  for (const [s, v] of K0.n) o += s < 6 ? dot(x + c * 6 + 13, y + c * s + c / 2, v) : dot(x + c * (s - 6) + c / 2, y - 13, v);
  const io = (cell: number, side: number, out: boolean) => {
    const cx = x + c * (cell % 6) + c / 2, cy = y + c * Math.floor(cell / 6) + c / 2;
    const dx = [0, 1, 0, -1][side], dy = [-1, 0, 1, 0][side];
    return arrow(cx + dx * (c / 2 + 9), cy + dy * (c / 2 + 9), side * 90 + (out ? 0 : 180), out ? 'var(--paper)' : 'var(--ink)');
  };
  return o + io(K0.in[0], K0.in[1], false) + io(K0.out[0], K0.out[1], true);
}

const pics = {
  goal: svg(330, 210, boardPic(90, 26, 24, { route: true }) + text(165, 204, '입구에서 출구까지 하나의 길을 완성하면 승리', 13)),
  start: svg(330, 210, boardPic(90, 26, 24) + text(165, 204, '시작 카드대로 입구·출구, 길 3개, 숫자 2개를 놓습니다', 13)),
  place: svg(330, 200,
    grid(20, 30, 22, 4) + [5, 6, 7].map((i) => `<rect x="${20 + 22 * (i % 4)}" y="${30 + 22 * Math.floor(i / 4)}" width="22" height="22" fill="var(--hl)"/>` + piece(20 + 22 * (i % 4), 30 + 22 * Math.floor(i / 4), 22, i === 6 ? 6 : 5, 'var(--blue)')).join('') +
    text(64, 140, '한 줄로 1~3개', 14, 'var(--ink)', '700') + text(64, 160, '모양은 자유', 13, 'var(--mute)') +
    grid(222, 30, 22, 4) + [5, 6, 10].map((i) => `<rect x="${222 + 22 * (i % 4)}" y="${30 + 22 * Math.floor(i / 4)}" width="22" height="22" fill="var(--soft)"/>` + piece(222 + 22 * (i % 4), 30 + 22 * Math.floor(i / 4), 22, 5, 'var(--mute)')).join('') +
    `<path d="M228 36l76 76M304 36l-76 76" stroke="var(--red)" stroke-width="4" stroke-linecap="round"/>` +
    text(266, 140, 'ㄱ자는 안 됨', 14, 'var(--ink)', '700') + text(266, 160, '떨어진 칸도 안 됨', 13, 'var(--mute)') +
    text(165, 192, '앞면 직선, 뒷면 곡선 · 원하는 방향으로', 13, 'var(--mute)')),
  number: svg(330, 200,
    text(165, 30, '숫자는 완성될 때 그 줄의 타일 수', 13, 'var(--mute)') +
    `<rect x="30" y="70" width="144" height="24" fill="var(--hl)" opacity=".7"/>` +
    Array.from({ length: 7 }, (_, k) => `<path d="M${30 + 24 * k} 70V94" stroke="var(--line)"/>`).join('') +
    `<path d="M30 70H174M30 94H174" stroke="var(--line)"/>` +
    [[1, 6], [2, 5], [3, 5], [4, 3]].map(([k, p]) => piece(30 + 24 * k, 70, 24, p, 'var(--blue)')).join('') +
    dot(190, 82, 4) + text(262, 78, '이 줄에는 길이', 13) + text(262, 98, '정확히 4개', 14, 'var(--ink)', '700') +
    text(165, 150, '타일을 놓은 뒤에만, 숫자권 1개를 내고 놓습니다', 13) +
    text(165, 174, '1인당 숫자권 3개', 13, 'var(--mute)')),
  call: svg(330, 200,
    `<rect x="40" y="18" width="250" height="56" rx="16" fill="var(--soft)" stroke="var(--line)"/>` + text(165, 54, '“막혔다!”', 24, 'var(--red)', '700') +
    `<circle cx="80" cy="128" r="30" fill="var(--paper)" stroke="var(--ink)" stroke-width="2"/><path d="M80 128V108M80 128l14 8" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/>` +
    text(80, 182, '3분', 15, 'var(--ink)', '700') +
    text(220, 116, '상대가 증명하면 상대 승리', 13) + text(220, 140, '못 하면 선언한 사람 승리', 13, 'var(--ink)', '700') +
    text(220, 168, '누가 막았는지는 따지지 않음', 12, 'var(--mute)')),
  end: svg(330, 200,
    grid(30, 40, 24, 3) + `<rect x="30" y="64" width="72" height="24" fill="var(--hl)"/>` + text(66, 140, '나란한 빈칸 3개', 13) + text(66, 160, '→ 한 번에 메워 승리', 13, 'var(--ink)', '700') +
    grid(220, 40, 24, 3) + `<rect x="220" y="40" width="24" height="24" fill="var(--hl)"/><rect x="268" y="88" width="24" height="24" fill="var(--hl)"/>` +
    text(256, 140, '떨어진 빈칸 2개', 13) + text(256, 160, '→ 내 차례면 불리', 13, 'var(--ink)', '700') +
    text(165, 192, '턴을 넘길 수 없다는 점이 종반의 핵심입니다', 13, 'var(--mute)')),
};

export const oetonggilRules: RuleBook = {
  sourceUrl: 'https://claude.ai/artifact/5aXvF4aP1Esti6AQG8j7Nu',
  cards: [
    { title: '단 하나의 길', text: '두 사람이 같은 판에 번갈아 타일을 놓아 입구에서 출구까지 단 하나의 길을 만듭니다. 마지막 타일을 놓아 길을 완성하거나, 더는 완성할 수 없음을 먼저 꿰뚫어 본 사람이 이깁니다.', svg: pics.goal },
    { title: '게임 준비', text: '각자 숫자권 3개를 받습니다. 기본 시작 카드 12장 중 1장을 뽑아 그림대로 입구와 출구, 길 타일 3개, 숫자 2개를 놓습니다. 모든 시작 카드는 길을 완성할 수 있습니다.', svg: pics.start },
    { title: '길 놓기', text: '자기 턴에는 길 타일을 1~3개 놓습니다. 2개 이상이면 가로나 세로로 나란히 이어진 칸에 놓아야 하고, 그림은 직선이든 곡선이든 상관없습니다. 전에 놓인 타일과 붙지 않아도 됩니다.', svg: pics.place },
    { title: '숫자 놓기', text: '길을 놓은 뒤 숫자권 하나를 내고 빈 숫자 칸에 1~6 중 하나를 놓을 수 있습니다. 숫자는 길이 완성될 때 그 줄에 있어야 하는 타일의 정확한 개수입니다.', svg: pics.number },
    { title: '"막혔다!"', text: '지금 판에서 길을 완성할 수 없다고 보면 타일 대신 선언합니다. 상대가 3분 안에 빈칸에 타일을 더해 완성을 증명하면 상대가, 못 하면 선언한 사람이 이깁니다.', svg: pics.call },
    { title: '종반', text: '턴을 넘길 수 없어서, 한 번에 메울 수 없는 빈칸을 상대에게 넘기는 것이 핵심입니다. 빈칸이 없는데 완성되지 않았다면 반드시 선언해야 합니다.', svg: pics.end },
  ],
  summary: [
    '6×6 판에 번갈아 길 타일을 놓아 입구에서 출구까지 하나의 길을 만듭니다.',
    '한 턴: 길 타일 1~3개를 가로나 세로 한 줄로 놓고(필수), 숫자를 1개 놓을 수 있습니다(선택, 숫자권 1개 사용, 1인당 3개).',
    '숫자는 완성될 때 그 줄에 있어야 하는 타일의 정확한 개수입니다. 길을 놓지 않고 숫자만 놓을 수는 없습니다.',
    '타일을 놓아 하나의 길, 남는 타일 없음, 숫자 일치를 모두 채우면 즉시 승리합니다. 숫자를 놓기 전에 확인합니다.',
    '완성할 수 없다고 보면 "막혔다!"를 선언합니다. 상대가 3분 안에 길을 증명하면 상대 승리, 못 하면 선언한 사람 승리입니다.',
    '빈칸이 없는데 완성되지 않았다면 반드시 선언해야 합니다.',
  ],
  full: [
    { h: '게임 소개', p: ['두 사람이 같은 판에 번갈아 타일을 놓아 입구에서 출구까지 단 하나의 길을 만듭니다. 마지막 타일을 놓아 길을 완성하거나, 더는 길을 완성할 수 없음을 먼저 꿰뚫어 본 사람이 이깁니다.', '인원 2명 · 운이 없는 2인 추상 전략'] },
    { h: '구성물', table: [['구성물', '수량', '설명'], ['게임 판', '1장', '6×6 칸과 숫자 칸 12개(위쪽 6칸은 열, 오른쪽 6칸은 행)'], ['시작 카드', '기본 12장, 추가 36장', '입구, 출구, 길 타일 3개, 숫자 2개의 위치'], ['입구·출구 표시', '각 1개', '카드에 나온 대로 판의 왼쪽이나 아래쪽 가장자리에 놓습니다'], ['길 타일', '36개', '앞면 직선, 뒷면 90도 곡선. 원하는 면과 방향으로 놓습니다'], ['숫자 조각', '1~6 각 8개', '공용. 숫자 칸에 놓습니다'], ['숫자권', '1인당 3개', '숫자를 놓을 때마다 하나를 냅니다'], ['3분 타이머', '1개', '길 증명에 씁니다']], p: ['열은 왼쪽부터 A~F, 행은 위부터 1~6으로 부릅니다.'] },
    { h: '게임 준비', list: ['각자 숫자권 3개를 받습니다.', '선공과 후공을 정합니다. 첫 판은 무작위로 정하고, 다음 판부터는 서로 바꿉니다.', '기본 시작 카드 12장(1~12번)을 섞어 1장을 뽑습니다.', '카드 그림대로 입구와 출구, 길 타일 3개, 숫자 조각 2개를 판에 놓습니다. 이때 숫자권은 쓰지 않습니다.'], p: ['모든 시작 카드는 길을 완성할 수 있습니다.'] },
    { h: '턴 진행', p: ['선공부터 번갈아 턴을 진행합니다. 자기 턴에는 길을 놓거나, "막혔다!"를 선언합니다. 턴을 넘길 수는 없습니다.'] },
    { h: '길 놓기', list: ['길 타일을 1~3개 놓습니다(필수). 2개 이상 놓을 때는 가로나 세로로 나란히 이어진 칸에 놓습니다. ㄱ자로 꺾어서 놓을 수는 없습니다.', '숫자를 1개 놓습니다(선택). 숫자권 하나를 내고, 빈 숫자 칸에 1~6 중 원하는 숫자를 놓습니다.', '한 줄이어야 하는 것은 타일을 놓는 칸입니다. 타일의 그림은 직선이든 곡선이든 상관없습니다.', '전에 놓인 타일과 붙을 필요는 없습니다. 그림이 이어질 필요도 없습니다.', '숫자를 넘기거나 길을 막는 배치도 할 수 있습니다. 단, 상대가 "막혔다!"를 선언할 수 있습니다.', '숫자는 길이 완성될 때 그 줄에 있어야 하는 타일의 정확한 개수입니다. 적어도 많아도 안 됩니다.', '길 타일을 놓지 않고 숫자만 놓을 수는 없습니다.', '놓은 타일과 숫자는 옮기거나 회수할 수 없으며, 게임이 끝날 때까지 남습니다.'] },
    { h: '"막혔다!" 선언', list: ['자기 턴을 시작할 때, 지금 판에서는 길을 완성할 수 없다고 판단하면 타일을 놓는 대신 선언합니다.', '누가 원인을 만들었는지는 따지지 않습니다. 자신이 일부러 막은 판을 상대가 지나쳤다면, 다음 자기 턴에 직접 선언해도 됩니다.', '선언하면 곧바로 길 증명으로 넘어가며, 게임은 그 결과로 끝납니다.'] },
    { h: '길 완성', p: ['자기 턴에 타일을 놓아 아래 세 조건을 모두 만족하면 즉시 이깁니다. 숫자를 놓기 전에 확인합니다.'], list: ['하나의 길: 입구에서 출구까지 끊김이나 갈림길 없이 이어집니다.', '남는 타일 없음: 판 위의 모든 타일이 그 길에 포함됩니다.', '숫자 일치: 숫자가 놓인 줄마다 타일 수가 그 숫자와 같습니다. 숫자가 없는 줄은 따지지 않습니다.'] },
    { h: '길 증명', p: ['"막혔다!"를 들은 사람은 3분 안에 길을 완성할 수 있음을 보여야 합니다.', '빈칸이 없는데 길이 완성되지 않았다면, 차례인 사람은 반드시 "막혔다!"를 선언해야 합니다.'], list: ['길 타일을 개수 제한 없이 빈칸에 더합니다. 이번에 더하는 타일은 자유롭게 옮기고 회수할 수 있습니다. 한 줄로 놓을 필요도 없습니다.', '선언 전에 놓여 있던 타일과 숫자는 건드릴 수 없습니다. 숫자를 새로 놓을 수도 없습니다.', '3분 안에 완성 조건을 모두 만족하면 증명한 사람이 이깁니다.', '시간이 지나거나 포기하면 선언한 사람이 이깁니다.'] },
    { h: '자주 묻는 질문', list: ['숫자보다 타일이 적은 상태도 규칙 위반입니까? 아닙니다. 개수는 길을 완성할 때만 맞으면 됩니다.', '완성할 수 있는데도 하지 않아도 됩니까? 됩니다. 다만 상대가 다음 턴에 완성할 수 있습니다.', '숫자권을 다 쓰면 어떻게 됩니까? 남은 게임 동안 길 타일만 놓습니다.'] },
    { h: '숙련자용 규칙: 3장 추리기', p: ['방을 만들 때 "숙련자용 3장 추리기"를 고르면 카드를 1장 뽑는 대신 두 사람이 함께 시작 배치를 정합니다. 선공과 후공은 카드를 공개하기 전에 정합니다.'], list: ['시작 카드 48장을 모두 섞어 3장을 공개합니다.', '선공이 1장을 골라 뺍니다.', '후공이 남은 2장 중 1장을 고릅니다. 이 카드가 이번 판의 시작 배치입니다.'] },
    { h: '웹에서 달라지는 점', list: ['규칙에 맞지 않는 배치(ㄱ자, 4개 이상, 숫자만 놓기)는 아예 놓이지 않습니다.', '길 완성은 타일을 놓을 때마다 자동으로 확인합니다.', '길 증명은 판 위에 타일을 놓고 "증명 완료"를 누릅니다. 틀리면 3분 안에서 계속 고칠 수 있습니다. 게임이 끝나면 실제로 길이 있었는지 흐리게 보여 줍니다.', '시간 제한을 고르면 한 수마다 적용되고, 시간을 넘기면 집니다. 길 증명의 3분은 시간 제한 설정과 상관없이 항상 적용됩니다.'] },
    { h: '참고한 게임', p: ["타일을 한 줄로 1~3개씩 놓고 불가능을 선언하는 구조는 방송 프로그램 '더 지니어스'의 모노레일과, 줄마다 개수를 적는 방식은 퍼즐 Train Tracks와 닮았습니다."] },
  ],
};
