import { createClient, type Session } from '@supabase/supabase-js';
import { useEffect, useState, useCallback } from 'react';
import { SUPABASE_KEY, SUPABASE_URL } from './config.js';
import type { MatchView } from '../../server/service.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

export interface Profile {
  id: string;
  nickname: string;
  /** 동의한 약관 버전 (없으면 아직 동의 전) */
  terms_version: string | null;
}

/** 로그인 상태와 프로필. profile이 null이면 닉네임·나이 확인을 아직 안 한 사람입니다 */
export function useAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);
  /** 비밀번호 찾기 메일의 링크로 들어온 상태: 새 비밀번호를 정해야 합니다 */
  const [recovery, setRecovery] = useState(false);

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) {
      setProfile(null);
      return;
    }
    const { data } = await supabase.from('profiles').select('id, nickname, terms_version').eq('id', s.user.id).maybeSingle();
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
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      // 토큰 갱신 때마다 다시 읽을 필요는 없습니다
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(() => loadProfile(s), 0);
    });
    return () => data.subscription.unsubscribe();
  }, [loadProfile]);

  return { session, profile, ready, recovery, endRecovery: () => setRecovery(false), reloadProfile: () => loadProfile(session) };
}

export class ApiError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

/** 서버 함수 match 호출 */
export async function api<T = MatchView>(body: Record<string, unknown>): Promise<T> {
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
  return data as T;
}

/** 닉네임을 쓸 수 있는지 (2~16자, 다른 사람과 겹치지 않음. 대소문자는 같은 것으로 봅니다) */
export async function nicknameAvailable(name: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('nickname_available', { name });
  if (error) throw error;
  return data === true;
}
