/**
 * 대국 보기: 지난 내 온라인 대국을 모두 모아 보고, 한 판씩 다시보기합니다 (사용자 요청 2026-12-19, 머리글 바 메뉴).
 * 숨겨진 정보 게임(포커)도 다시보기에는 그때 내 화면에 보였던 것만 나옵니다.
 */
import { useEffect, useState } from 'react';
import type { Seat } from '../../core/game.js';
import { BOT_LABEL, type TimeControl } from '../../server/service.js';
import { GAMES } from '../registry.js';
import { ReplayViewer } from '../Replay.js';
import { api, supabase, type Profile } from './client.js';
import { Crumbs, mineFilter, mySeat, timeLabel, type SeatRow } from './screens.js';

const PAGE = 20;

type Row = SeatRow & {
  id: string;
  game: string;
  result: { winner: number | null; reason: string; places?: number[] } | null;
  ranked: boolean;
  rating_change: number[] | null;
  bots: (keyof typeof BOT_LABEL | null)[] | null;
  time_control: TimeControl;
  move_count: number;
  updated_at: string;
};

const REASON: Record<string, string> = { resign: '기권', timeout: '시간 초과', disconnect: '연결 끊김' };

export function outcomeOf(r: Pick<Row, 'result'> & SeatRow, me: number): { label: string; cls: string } {
  if (r.result?.places) {
    const p = r.result.places[me];
    if (p === 1) return r.result.places.filter((x) => x === 1).length > 1 ? { label: '공동 1위', cls: '' } : { label: '승', cls: 'win' };
    return { label: `${p}위`, cls: 'loss' };
  }
  if (!r.result || r.result.winner === null) return { label: '무승부', cls: '' };
  return r.result.winner === me ? { label: '승', cls: 'win' } : { label: '패', cls: 'loss' };
}

const when = (t: string) => new Date(t).toLocaleString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function MatchHistory({ profile, onHome, onOpen }: { profile: Profile; onHome: () => void; onOpen: (id: string) => void }) {
  const [game, setGame] = useState('');
  const [kind, setKind] = useState<'all' | 'ranked' | 'friendly'>('all');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [replay, setReplay] = useState<{ game: string; seat: Seat; names: (string | null)[]; frames: unknown[] } | null>(null);

  const load = async (from: number) => {
    let q = supabase
      .from('matches')
      .select('id, game, seats, seat0, seat1, seat2, seat3, result, ranked, rating_change, bots, time_control, move_count, updated_at', { count: from === 0 ? 'exact' : undefined })
      .eq('status', 'over')
      .or(mineFilter(profile.id))
      .order('updated_at', { ascending: false })
      .range(from, from + PAGE - 1);
    if (game) q = q.eq('game', game);
    if (kind !== 'all') q = q.eq('ranked', kind === 'ranked');
    const { data, count, error } = await q;
    if (error) {
      setMsg('대국 기록을 불러오지 못했습니다.');
      return;
    }
    const got = (data as Row[]) ?? [];
    if (from === 0) setTotal(count ?? null);
    setRows((old) => (from === 0 ? got : [...(old ?? []), ...got]));
    setMore(got.length === PAGE);
    // 함께 둔 사람 닉네임
    const ids = [...new Set(got.flatMap((r) => [r.seat0, r.seat1, r.seat2, r.seat3]).filter((x): x is string => !!x && x !== profile.id))];
    if (ids.length) {
      const { data: ps } = await supabase.from('profiles').select('id, nickname').in('id', ids);
      setNames((n) => ({ ...n, ...Object.fromEntries(((ps as { id: string; nickname: string }[]) ?? []).map((p) => [p.id, p.nickname])) }));
    }
  };

  useEffect(() => {
    setRows(null);
    setMsg('');
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id, game, kind]);

  const gameOf = (id: string) => GAMES.find((g) => g.id === id);

  if (replay) {
    const g = gameOf(replay.game);
    if (g) return <ReplayViewer game={g} frames={replay.frames} seat={replay.seat} name={(s) => (s === replay.seat ? '나' : replay.names[s] ?? '상대')} onClose={() => setReplay(null)} />;
  }

  const openReplay = async (id: string) => {
    setBusy(id);
    setMsg('');
    try {
      setReplay(await api({ action: 'replay', id }));
    } catch {
      setMsg('다시보기를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy('');
    }
  };

  const others = (r: Row) => {
    const me = mySeat(r, profile.id);
    const seats = [r.seat0, r.seat1, r.seat2, r.seat3].slice(0, r.seats ?? 2);
    return seats
      .map((u, p) => (p === me ? null : r.bots?.[p] ? `AI · ${BOT_LABEL[r.bots[p]!]}` : u ? names[u] ?? '…' : '나간 사람'))
      .filter(Boolean)
      .join(', ');
  };

  return (
    <section className="history">
      <Crumbs items={[{ label: '메인 홀', onClick: onHome }, { label: '대국 보기' }]} />
      <header className="history-head">
        <p className="place">대국 보기</p>
        <h1>지난 대국</h1>
        <p className="sub">끝난 온라인 대국을 모두 모았습니다. 다시보기로 처음부터 한 수씩 볼 수 있습니다.{total !== null ? ` 모두 ${total}판.` : ''}</p>
      </header>
      <div className="history-filter">
        <div className="ladder-tabs" role="tablist" aria-label="게임">
          <button className={game === '' ? 'on' : ''} onClick={() => setGame('')}>모든 게임</button>
          {GAMES.map((g) => <button key={g.id} className={game === g.id ? 'on' : ''} onClick={() => setGame(g.id)}>{g.name}</button>)}
        </div>
        <div className="ladder-tabs" role="tablist" aria-label="대국 종류">
          <button className={kind === 'all' ? 'on' : ''} onClick={() => setKind('all')}>전부</button>
          <button className={kind === 'ranked' ? 'on' : ''} onClick={() => setKind('ranked')}>랭크전</button>
          <button className={kind === 'friendly' ? 'on' : ''} onClick={() => setKind('friendly')}>친선</button>
        </div>
      </div>
      {msg && <p className="msg">{msg}</p>}
      {rows === null ? (
        <p className="sub">불러오는 중입니다…</p>
      ) : rows.length === 0 ? (
        <p className="sub">아직 끝난 대국이 없습니다. 로비에서 한 판 두어 보세요.</p>
      ) : (
        <ul className="history-list">
          {rows.map((r) => {
            const me = mySeat(r, profile.id);
            const o = outcomeOf(r, me);
            const d = r.ranked && r.rating_change ? r.rating_change[me] : null;
            return (
              <li key={r.id} data-game={r.game}>
                <b className={`res ${o.cls}`}>{o.label}</b>
                <div className="h-main">
                  <strong>{gameOf(r.game)?.name ?? r.game}</strong>
                  <span>{others(r) || '상대 없음'}</span>
                  <small>
                    {[r.ranked ? '랭크전' : '친선', timeLabel(r.time_control, r.game), `${r.move_count}수`, r.result && REASON[r.result.reason], when(r.updated_at)].filter(Boolean).join(' · ')}
                  </small>
                </div>
                <span className={d === null ? 'delta' : `delta ${d >= 0 ? 'up' : 'down'}`}>{d === null ? '' : `${d >= 0 ? '+' : ''}${d}`}</span>
                <div className="h-acts">
                  <button className="pri" disabled={busy === r.id} onClick={() => openReplay(r.id)}>{busy === r.id ? '불러오는 중…' : '다시보기'}</button>
                  <button onClick={() => onOpen(r.id)}>결과 화면</button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {more && <button className="more big-more" onClick={() => load(rows?.length ?? 0)}>더 보기</button>}
    </section>
  );
}
