/**
 * 메모 그리기: 게임 화면 위에 펜으로 자유롭게 그립니다 (사용자 요청 2026-12-19).
 * - 그림은 이 기기의 브라우저에만 남고 서버로 보내지 않으므로 나만 봅니다.
 * - 온라인 대국은 대국마다 따로 저장해 새로고침해도 남고, 한 기기 대국은 화면을 떠나면 사라집니다.
 * - 그리는 동안에는 판을 누를 수 없고, '그리기 끝'을 누르면 그림은 보인 채로 다시 판을 누를 수 있습니다.
 * - 좌표는 화면 너비에 대한 비율로 저장해 창 크기가 바뀌어도 같은 자리에 남습니다.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

interface Stroke {
  /** 색 이름 (PENS의 키) */
  c: string;
  /** [x, y] 화면 너비 대비 비율 */
  p: [number, number][];
}

const PENS: Record<string, { label: string; color: string; width: number; alpha: number }> = {
  red: { label: '빨강', color: '#d23a2c', width: 3, alpha: 1 },
  blue: { label: '파랑', color: '#2346c9', width: 3, alpha: 1 },
  green: { label: '초록', color: '#1f8a4c', width: 3, alpha: 1 },
  hl: { label: '형광펜', color: '#ff4fa3', width: 16, alpha: 0.35 },
};
type Tool = keyof typeof PENS | 'eraser';

const MAX_STROKES = 400;
const KEY = (k: string) => `rh-memo:${k}`;

/** 이 기기에 남겨 두는 대국 메모 수. 넘으면 가장 오래 안 고친 메모부터 지웁니다 */
const KEEP_MEMOS = 30;

function loadStrokes(key?: string): Stroke[] {
  if (!key) return [];
  try {
    const raw = localStorage.getItem(KEY(key));
    const v = raw ? JSON.parse(raw) : null;
    return Array.isArray(v?.s) ? v.s : [];
  } catch {
    return [];
  }
}

function prune() {
  const all: { k: string; t: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith('rh-memo:')) continue;
    try { all.push({ k, t: Number(JSON.parse(localStorage.getItem(k) ?? '{}').t) || 0 }); } catch { all.push({ k, t: 0 }); }
  }
  all.sort((a, b) => b.t - a.t).slice(KEEP_MEMOS).forEach(({ k }) => localStorage.removeItem(k));
}

function saveStrokes(key: string | undefined, s: Stroke[]) {
  if (!key) return;
  try {
    if (s.length) {
      localStorage.setItem(KEY(key), JSON.stringify({ t: Date.now(), s }));
      prune();
    } else localStorage.removeItem(KEY(key));
  } catch {
    /* 저장 공간이 꽉 찼으면 이번 화면에서만 유지합니다 */
  }
}

/** 게임 화면을 감싸 메모 그리기를 붙입니다. storageKey가 있으면 그 이름으로 이 기기에 저장합니다 */
export function MemoLayer({ storageKey, children }: { storageKey?: string; children: ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<Stroke[]>(() => loadStrokes(storageKey));
  const [drawing, setDrawing] = useState(false);
  const [shown, setShown] = useState(true);
  const [tool, setTool] = useState<Tool>('red');
  const live = useRef<Stroke | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    setStrokes(loadStrokes(storageKey));
  }, [storageKey]);

  // 화면 크기를 따라갑니다
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const paint = useCallback(() => {
    const cv = canvas.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(size.w * dpr) || cv.height !== Math.round(size.h * dpr)) {
      cv.width = Math.round(size.w * dpr);
      cv.height = Math.round(size.h * dpr);
    }
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    if (!shown) return;
    const all = live.current ? [...strokes, live.current] : strokes;
    for (const s of all) {
      const pen = PENS[s.c] ?? PENS.red;
      ctx.globalAlpha = pen.alpha;
      ctx.strokeStyle = pen.color;
      ctx.fillStyle = pen.color;
      ctx.lineWidth = pen.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (s.p.length === 1) {
        ctx.beginPath();
        ctx.arc(s.p[0][0] * size.w, s.p[0][1] * size.w, pen.width / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      ctx.beginPath();
      s.p.forEach(([x, y], i) => (i ? ctx.lineTo(x * size.w, y * size.w) : ctx.moveTo(x * size.w, y * size.w)));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }, [strokes, shown, size]);

  useEffect(paint, [paint]);

  const commit = (next: Stroke[]) => {
    const s = next.slice(-MAX_STROKES);
    setStrokes(s);
    saveStrokes(storageKey, s);
  };

  const pt = (e: React.PointerEvent): [number, number] => {
    const r = canvas.current!.getBoundingClientRect();
    const w = r.width || 1;
    return [(e.clientX - r.left) / w, (e.clientY - r.top) / w];
  };

  /** 지우개: 닿은 선을 통째로 지웁니다 */
  const eraseAt = ([x, y]: [number, number]) => {
    const r = 14 / (size.w || 1);
    const keep = strokes.filter((s) => !s.p.some(([a, b]) => (a - x) ** 2 + (b - y) ** 2 < r * r));
    if (keep.length !== strokes.length) commit(keep);
  };

  const down = (e: React.PointerEvent) => {
    if (!drawing) return;
    e.preventDefault();
    (e.target as Element).setPointerCapture?.(e.pointerId);
    if (tool === 'eraser') return eraseAt(pt(e));
    live.current = { c: tool, p: [pt(e)] };
    paint();
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing) return;
    if (tool === 'eraser') {
      if (e.buttons) eraseAt(pt(e));
      return;
    }
    if (!live.current) return;
    const p = pt(e);
    const last = live.current.p[live.current.p.length - 1];
    // 너무 촘촘한 점은 건너뛰어 저장 크기를 줄입니다
    if ((p[0] - last[0]) ** 2 + (p[1] - last[1]) ** 2 < (1.5 / (size.w || 1)) ** 2) return;
    live.current.p.push([Math.round(p[0] * 10000) / 10000, Math.round(p[1] * 10000) / 10000]);
    paint();
  };
  const up = () => {
    if (!live.current) return;
    const s = live.current;
    live.current = null;
    commit([...strokes, s]);
  };

  const startDrawing = () => {
    setShown(true);
    setDrawing(true);
  };

  return (
    <div className="memo-host">
      <div className={`memo-tools ${drawing ? 'on' : ''}`} role="toolbar" aria-label="메모 그리기">
        {!drawing ? (
          <>
            <button className="memo-toggle" onClick={startDrawing} title="나만 보이는 메모를 판 위에 그립니다">✏️ 메모 그리기</button>
            {strokes.length > 0 && <button onClick={() => setShown(!shown)}>{shown ? '메모 숨기기' : `메모 보이기 (${strokes.length})`}</button>}
          </>
        ) : (
          <>
            <span className="memo-note">나만 보이는 메모 · 그리는 동안은 판을 누를 수 없습니다</span>
            <div className="memo-pens">
              {Object.entries(PENS).map(([k, p]) => (
                <button key={k} className={`pen ${tool === k ? 'on' : ''}`} onClick={() => setTool(k)} aria-pressed={tool === k} title={p.label}>
                  <i style={{ background: p.color, opacity: p.alpha < 1 ? 0.7 : 1 }} />
                  {p.label}
                </button>
              ))}
              <button className={`pen ${tool === 'eraser' ? 'on' : ''}`} onClick={() => setTool('eraser')} aria-pressed={tool === 'eraser'}>지우개</button>
            </div>
            <div className="memo-acts">
              <button disabled={!strokes.length} onClick={() => commit(strokes.slice(0, -1))}>되돌리기</button>
              <button disabled={!strokes.length} onClick={() => commit([])}>모두 지우기</button>
              <button className="pri" onClick={() => setDrawing(false)}>그리기 끝</button>
            </div>
          </>
        )}
      </div>
      <div ref={wrap} className="memo-wrap">
        {children}
        <canvas
          ref={canvas}
          className={`memo-canvas ${drawing ? 'drawing' : ''} ${tool === 'eraser' ? 'erase' : ''}`}
          style={{ width: size.w, height: size.h }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onPointerLeave={up}
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
