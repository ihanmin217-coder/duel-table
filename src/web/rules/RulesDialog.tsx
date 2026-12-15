/**
 * 규칙 창: 그림 카드(옆으로 넘기기), 요약, 전체 규칙 세 가지 보기.
 * 홈의 "규칙 보기"와 게임 중의 "규칙" 버튼이 함께 씁니다.
 */
import { useEffect, useRef, useState } from 'react';

export interface RuleCard {
  title: string;
  text: string;
  /** 그림 (직접 만든 고정 SVG 문자열) */
  svg: string;
}
export interface RuleSection {
  h: string;
  p?: string[];
  list?: string[];
  table?: string[][];
}
export interface RuleBook {
  cards: RuleCard[];
  summary: string[];
  full: RuleSection[];
  sourceUrl: string;
}

type Tab = 'cards' | 'summary' | 'full';
const TABS: { id: Tab; label: string }[] = [
  { id: 'cards', label: '그림 카드' },
  { id: 'summary', label: '요약' },
  { id: 'full', label: '전체 규칙' },
];

export function RulesDialog({ name, book, initial = 'cards', onClose }: { name: string; book: RuleBook; initial?: Tab; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>(initial);
  const [cur, setCur] = useState(0);
  const car = useRef<HTMLDivElement>(null);

  const go = (j: number) => {
    const el = car.current;
    if (!el) return;
    const k = Math.max(0, Math.min(book.cards.length - 1, j));
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: k * el.clientWidth, behavior: reduce ? 'auto' : 'smooth' });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (tab !== 'cards') return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="cover" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dl rules" role="dialog" aria-label={`${name} 규칙`}>
        <div className="rules-head">
          <h2>{name} 규칙</h2>
          <button className="x" aria-label="닫기" onClick={onClose}>닫기</button>
        </div>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'cards' && (
          <>
            <div className="car" ref={car} onScroll={(e) => setCur(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}>
              {book.cards.map((c, j) => (
                <div className="slide" key={j}>
                  <div className="pic" dangerouslySetInnerHTML={{ __html: c.svg }} />
                  <h3>{j + 1}. {c.title}</h3>
                  <p>{c.text}</p>
                </div>
              ))}
            </div>
            <div className="dots">
              {book.cards.map((_, j) => (
                <button key={j} className={j === cur ? 'on' : ''} aria-label={`${j + 1}번째 카드`} onClick={() => go(j)} />
              ))}
            </div>
            <div className="acts">
              <button disabled={cur === 0} onClick={() => go(cur - 1)}>이전</button>
              <button className="pri" onClick={() => (cur === book.cards.length - 1 ? go(0) : go(cur + 1))}>
                {cur === book.cards.length - 1 ? '처음으로' : '다음'}
              </button>
            </div>
          </>
        )}

        {tab === 'summary' && (
          <ol className="summary">
            {book.summary.map((s, j) => <li key={j}>{s}</li>)}
          </ol>
        )}

        {tab === 'full' && (
          <div className="full">
            {book.full.map((sec, j) => (
              <section key={j}>
                <h3>{sec.h}</h3>
                {sec.p?.map((t, k) => <p key={k}>{t}</p>)}
                {sec.list && <ul>{sec.list.map((t, k) => <li key={k}>{t}</li>)}</ul>}
                {sec.table && (
                  <div className="scroll">
                    <table>
                      <thead><tr>{sec.table[0].map((c, k) => <th key={k}>{c}</th>)}</tr></thead>
                      <tbody>{sec.table.slice(1).map((r, k) => <tr key={k}>{r.map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                )}
              </section>
            ))}
            <p className="src">원본 규칙서: <a href={book.sourceUrl} target="_blank" rel="noreferrer">문서로 열기</a></p>
          </div>
        )}
      </div>
    </div>
  );
}
