import { createClient, type Session } from '@supabase/supabase-js';
import { useEffect, useState, useCallback } from 'react';
import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import type { MatchView } from '../../server/service.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

export interface Profile {
  id: string;
  nickname: string;
}

/** 로그인 상태와 프로필. profile이 null이면 닉네임·나이 확인을 아직 안 한 사람입니다 */
export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from('profiles').select('id, nickname').eq('id', s.user.id).maybeSingle();
    setProfile(data);
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session);
      await loadProfile(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      // 토큰 갱신 때마다 다시 읽을 필요는 없습니다
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(() => loadProfile(s), 0);
    });
    return () => data.subscription.unsubscribe();
  }, [loadProfile]);

  return { session, profile, ready, reloadProfile: () => loadProfile(session) };
}

export class ApiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

/** 서버 함수 match 호출 */
export async function api(body: Record<string, unknown>): Promise<MatchView> {
  const { data, error } = await supabase.functions.invoke('match', { body });
  if (error) {
    let info: { error?: string; message?: string } | null = null;
    try {
      info = await (error as { context?: Response }).context?.json();
    } catch {
      /* 본문이 JSON이 아님 */
    }
    throw new ApiError(info?.error ?? 'network', info?.message ?? '서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }
  return data as MatchView;
}
