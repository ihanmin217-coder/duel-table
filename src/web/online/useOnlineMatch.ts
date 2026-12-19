import { useCallback, useEffect, useRef, useState } from 'react';
import type { Seat } from '../../core/game.js';
import type { MatchView } from '../../server/service.js';
import type { Match } from '../match.js';
import { api, ApiError, supabase } from './client.js';

/** 온라인 대국: 서버에서 내 시점만 받아 오고, 상대가 두면 실시간 알림으로 다시 불러옵니다 */
export function useOnlineMatch(id: string) {
  const [mv, setMv] = useState<MatchView | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const last = useRef(-1);
  const mvRef = useRef<MatchView | null>(null);
  mvRef.current = mv;
  const lastSlow = useRef(Date.now());

  const refresh = useCallback(async () => {
    try {
      const v = await api({ action: 'state', id });
      // 늦게 도착한 옛 응답이 새 상태를 덮지 않도록 합니다
      if (v.moveCount >= last.current) {
        last.current = v.moveCount;
        setMv(v);
      }
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    }
  }, [id]);

  useEffect(() => {
    last.current = -1;
    refresh();
    const ch = supabase
      .channel(`match:${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'matches', filter: `id=eq.${id}` }, () => refresh())
      .subscribe();
    // 실시간 연결이 끊겨도 따라가도록 가끔 다시 확인합니다.
    // 랭크전은 이 확인이 "아직 접속해 있음" 신호이기도 해서 8초마다 합니다 (45초 넘게 없으면 연결 끊김 패배)
    const t = setInterval(() => {
      const v = mvRef.current;
      if (!v || v.status !== 'playing' || !v.ranked) {
        if (Date.now() - lastSlow.current < 15000) return;
      }
      lastSlow.current = Date.now();
      refresh();
    }, 8000);
    const onVisible = () => document.visibilityState === 'visible' && refresh();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      supabase.removeChannel(ch);
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [id, refresh]);

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      try {
        const v = await api({ ...body, id });
        last.current = v.moveCount;
        setMv(v);
        setError('');
      } catch (e) {
        setError(e instanceof ApiError ? e.message : String(e));
        refresh();
      } finally {
        setBusy(false);
      }
    },
    [id, refresh],
  );

  const match: Match | null = mv && {
    view: () => mv.view,
    legal: (seat: Seat) => (seat === mv.seat && !busy ? mv.legal : []),
    act: (_seat: Seat, move: unknown) => void send({ action: 'play', move }),
    humans: [mv.seat],
    humanToAct: mv.toAct.includes(mv.seat) && !busy ? [mv.seat] : [],
    waiting: busy ? '보내는 중입니다…' : `${mv.names[mv.toAct.find((p) => p !== mv.seat) ?? (mv.seat === 0 ? 1 : 0)] ?? '상대'} 님을 기다리는 중입니다…`,
    name: (seat: Seat) => (seat === mv.seat ? '나' : mv.names[seat] ?? '빈 자리'),
    busy,
    online: true,
  };

  return {
    mv, match, error, busy, refresh,
    resign: () => send({ action: 'resign' }),
    start: () => send({ action: 'start' }),
    leave: async () => {
      try { await api({ action: 'leave', id }); } catch { /* 이미 닫힌 방이면 그냥 나갑니다 */ }
    },
  };
}
