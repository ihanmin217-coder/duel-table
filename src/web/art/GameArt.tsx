// 홈 게임 패널 오른쪽 아래에 놓는 게임별 그림 (장식용, 화면 읽기 프로그램에서는 숨김)

const INK = 'rgba(255,255,255,.92)';
const FAINT = 'rgba(255,255,255,.35)';

/** 스도쿠 듀얼: 3×3 구역 판, 형광펜 구역, 파랑·빨강 펜 숫자 */
export function SudokuArt() {
  const s = 12; // 칸 크기
  const nums: [number, number, string, string][] = [
    [0, 0, '5', '#9fb6ff'],
    [1, 3, '3', '#ff9c8f'],
    [2, 7, '8', '#9fb6ff'],
    [4, 4, '1', '#b3261e'],
    [3, 1, '7', '#9fb6ff'],
    [5, 6, '2', '#ff9c8f'],
    [7, 2, '9', '#9fb6ff'],
    [6, 5, '4', '#ff9c8f'],
    [8, 8, '6', '#9fb6ff'],
  ];
  return (
    <svg viewBox="-4 -4 116 116" aria-hidden="true">
      <rect x="36" y="36" width="36" height="36" fill="rgba(255,222,125,.85)" />
      {Array.from({ length: 10 }, (_, i) => (
        <g key={i} stroke={i % 3 === 0 ? INK : FAINT} strokeWidth={i % 3 === 0 ? 2 : 1}>
          <line x1={i * s} y1="0" x2={i * s} y2={9 * s} />
          <line x1="0" y1={i * s} x2={9 * s} y2={i * s} />
        </g>
      ))}
      {nums.map(([r, c, d, col]) => (
        <text key={`${r}${c}`} x={c * s + 6} y={r * s + 10} fontSize="10" fontWeight="700" textAnchor="middle" fill={col}>
          {d}
        </text>
      ))}
    </svg>
  );
}

/** 1·2·3 포커: 펼친 카드 세 장(3·0·2)과 칩 더미 */
export function PokerArt() {
  const card = (x: number, rot: number, n: string) => (
    <g transform={`rotate(${rot} 60 110)`}>
      <rect x={x} y="14" width="34" height="50" rx="5" fill="rgba(255,255,255,.95)" />
      <rect x={x + 3} y="17" width="28" height="44" rx="3" fill="none" stroke="rgba(31,45,99,.25)" />
      <text x={x + 17} y="47" fontSize="24" fontWeight="700" textAnchor="middle" fill="#1f2d63">
        {n}
      </text>
    </g>
  );
  const chip = (cx: number, cy: number) => (
    <g>
      <ellipse cx={cx} cy={cy + 3} rx="14" ry="5" fill="rgba(0,0,0,.25)" />
      <ellipse cx={cx} cy={cy} rx="14" ry="5" fill="#d8b46a" stroke="rgba(255,255,255,.8)" />
    </g>
  );
  return (
    <svg viewBox="0 0 120 112" aria-hidden="true">
      {card(20, -16, '3')}
      {card(43, 0, '0')}
      {card(66, 16, '2')}
      {chip(30, 100)}
      {chip(30, 94)}
      {chip(30, 88)}
      {chip(92, 100)}
      {chip(92, 94)}
    </svg>
  );
}

/** 넘버 트릭: 네 방향에서 모인 두 자리 카드 네 장 (가운데 형광펜 카드가 승자) */
export function TrickArt() {
  const card = (x: number, y: number, rot: number, n: string, hl = false) => (
    <g transform={`rotate(${rot} ${x + 17} ${y + 25})`}>
      {hl && <rect x={x - 3} y={y - 3} width="40" height="56" rx="7" fill="rgba(255,222,125,.9)" />}
      <rect x={x} y={y} width="34" height="50" rx="5" fill="rgba(255,255,255,.95)" />
      <text x={x + 17} y={y + 33} fontSize="19" fontWeight="700" textAnchor="middle" fill="#1f2d63">
        {n}
      </text>
    </g>
  );
  return (
    <svg viewBox="0 0 120 112" aria-hidden="true">
      {card(43, 4, 0, '31')}
      {card(6, 34, -12, '32')}
      {card(80, 34, 12, '12')}
      {card(43, 58, 0, '34', true)}
    </svg>
  );
}

/** 외통길: 6×6 판 위로 입구에서 출구까지 이어지는 한 줄기 길과 숫자 칸 */
export function OetonggilArt() {
  const s = 16;
  // 칸 중심을 잇는 길 (왼쪽 입구 → 아래쪽 출구)
  const pts: [number, number][] = [[-0.6, 1], [0, 1], [1, 1], [2, 1], [2, 2], [2, 3], [1, 3], [1, 4], [2, 4], [3, 4], [4, 4], [4, 3], [4, 2], [5, 2], [5, 3], [5, 4], [5, 5], [5, 5.6]];
  const d = pts.map(([c, r], k) => `${k ? 'L' : 'M'}${c * s + s / 2} ${r * s + s / 2}`).join('');
  return (
    <svg viewBox="-18 -14 128 124" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <g key={i} stroke={FAINT} strokeWidth="1">
          <line x1={i * s} y1="0" x2={i * s} y2={6 * s} />
          <line x1="0" y1={i * s} x2={6 * s} y2={i * s} />
        </g>
      ))}
      <path d={d} fill="none" stroke={INK} strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
      <path d="M-14 20l8 4-8 4z" fill={INK} />
      <circle cx={6 * s + 8} cy={4 * s + 8} r="6" fill="#d8b46a" />
      <text x={6 * s + 8} y={4 * s + 11.5} fontSize="9" fontWeight="700" textAnchor="middle" fill="#1f2d63">4</text>
      <circle cx={2 * s + 8} cy="-6" r="6" fill="#d8b46a" />
      <text x={2 * s + 8} y="-2.5" fontSize="9" fontWeight="700" textAnchor="middle" fill="#1f2d63">3</text>
    </svg>
  );
}
